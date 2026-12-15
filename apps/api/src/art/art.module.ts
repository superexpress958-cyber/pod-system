import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';
import { saveImage } from '../files/files.module.js';

class FolderDto { @IsString() name: string; }
class ImageUpdateDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() folderId?: number | null;
  @IsOptional() @IsBoolean() shared?: boolean;
}
class BatchDto {
  @IsArray() @IsInt({ each: true }) ids: number[];
  @IsOptional() @IsInt() folderId?: number | null;
  @IsOptional() @IsBoolean() shared?: boolean;
}

function merchantOf(u: AuthUser) {
  if (u.accountType !== 'MERCHANT' || !u.merchantId) throw new ForbiddenException('只有商户账号有素材库');
  return u.merchantId;
}

@Injectable()
export class ArtService {
  constructor(private prisma: PrismaService) {}

  folders(mid: number) {
    return this.prisma.artFolder.findMany({ where: { merchantId: mid }, orderBy: { id: 'asc' }, include: { _count: { select: { images: true } } } });
  }
  createFolder(mid: number, name: string) {
    return this.prisma.artFolder.create({ data: { merchantId: mid, name } });
  }
  async renameFolder(mid: number, id: number, name: string) {
    await this.ownFolder(mid, id);
    return this.prisma.artFolder.update({ where: { id }, data: { name } });
  }
  async deleteFolder(mid: number, id: number) {
    await this.ownFolder(mid, id);
    await this.prisma.artFolder.delete({ where: { id } }); // 素材会移到“未分类”
    return { ok: true };
  }
  private async ownFolder(mid: number, id: number) {
    const f = await this.prisma.artFolder.findFirst({ where: { id, merchantId: mid } });
    if (!f) throw new NotFoundException('文件夹不存在');
    return f;
  }

  async images(q: { merchantId?: number; shared?: boolean; folderId?: number | null; keyword?: string; page: number; pageSize: number }) {
    const where: Prisma.ArtImageWhereInput = {
      merchantId: q.merchantId,
      shared: q.shared,
      ...(q.folderId !== undefined ? { folderId: q.folderId } : {}),
      ...(q.keyword ? { name: { contains: q.keyword, mode: 'insensitive' } } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.artImage.count({ where }),
      this.prisma.artImage.findMany({ where, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { folder: { select: { name: true } } } }),
    ]);
    return { total, items };
  }

  async upload(mid: number, file: Express.Multer.File, folderId?: number) {
    if (!file) throw new BadRequestException('没有收到文件');
    if (folderId) await this.ownFolder(mid, folderId);
    const saved = saveImage(file.buffer, file.originalname);
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/\.[^.]+$/, '');
    return this.prisma.artImage.create({ data: { merchantId: mid, folderId: folderId ?? null, name, ...saved } });
  }

  async update(mid: number, id: number, dto: ImageUpdateDto) {
    const img = await this.prisma.artImage.findFirst({ where: { id, merchantId: mid } });
    if (!img) throw new NotFoundException('素材不存在');
    if (dto.folderId) await this.ownFolder(mid, dto.folderId);
    return this.prisma.artImage.update({ where: { id }, data: dto });
  }

  async batch(mid: number, dto: BatchDto) {
    if (dto.folderId) await this.ownFolder(mid, dto.folderId);
    const data: Prisma.ArtImageUpdateManyMutationInput & { folderId?: number | null } = {};
    if (dto.folderId !== undefined) data.folderId = dto.folderId;
    if (dto.shared !== undefined) data.shared = dto.shared;
    const r = await this.prisma.artImage.updateMany({ where: { id: { in: dto.ids }, merchantId: mid }, data });
    return { count: r.count };
  }

  async remove(mid: number, ids: number[]) {
    const r = await this.prisma.artImage.deleteMany({ where: { id: { in: ids }, merchantId: mid } });
    return { count: r.count };
  }
}

const page = (q: any) => ({ page: Math.max(1, +q.page || 1), pageSize: Math.min(100, +q.pageSize || 40), keyword: q.keyword || undefined });

@Controller('art')
export class ArtController {
  constructor(private svc: ArtService) {}

  @Get('folders') @RequirePerms('my-art:view', 'designer:view')
  folders(@CurrentUser() u: AuthUser) { return this.svc.folders(merchantOf(u)); }
  @Post('folders') @RequirePerms('my-art:manage')
  createFolder(@CurrentUser() u: AuthUser, @Body() dto: FolderDto) { return this.svc.createFolder(merchantOf(u), dto.name); }
  @Put('folders/:id') @RequirePerms('my-art:manage')
  renameFolder(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: FolderDto) { return this.svc.renameFolder(merchantOf(u), id, dto.name); }
  @Delete('folders/:id') @RequirePerms('my-art:manage')
  deleteFolder(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.deleteFolder(merchantOf(u), id); }

  /** 我的素材。folderId=0 表示未分类 */
  @Get('images') @RequirePerms('my-art:view', 'designer:view')
  images(@CurrentUser() u: AuthUser, @Query() q: any) {
    const folderId = q.folderId === undefined || q.folderId === '' ? undefined : +q.folderId === 0 ? null : +q.folderId;
    return this.svc.images({ merchantId: merchantOf(u), folderId, ...page(q) });
  }
  /** 共享素材库：所有商户共享出来的素材 */
  @Get('shared') @RequirePerms('shared-art:view', 'designer:view')
  shared(@CurrentUser() u: AuthUser, @Query() q: any) {
    merchantOf(u);
    return this.svc.images({ shared: true, ...page(q) });
  }
  @Post('images') @RequirePerms('my-art:manage', 'designer:manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 60 * 1024 * 1024 } }))
  upload(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File, @Body('folderId') folderId?: string) {
    return this.svc.upload(merchantOf(u), file, folderId ? +folderId : undefined);
  }
  @Patch('images/:id') @RequirePerms('my-art:manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ImageUpdateDto) { return this.svc.update(merchantOf(u), id, dto); }
  @Post('images/batch') @RequirePerms('my-art:manage')
  batch(@CurrentUser() u: AuthUser, @Body() dto: BatchDto) { return this.svc.batch(merchantOf(u), dto); }
  @Post('images/delete') @RequirePerms('my-art:manage')
  remove(@CurrentUser() u: AuthUser, @Body() dto: BatchDto) { return this.svc.remove(merchantOf(u), dto.ids); }
}

@Module({ controllers: [ArtController], providers: [ArtService] })
export class ArtModule {}
