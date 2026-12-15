import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from "@nestjs/common";
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsInt, IsObject, IsOptional, IsString, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';

class SurfaceDesignDto {
  @IsInt() surfaceId: number;
  /** Fabric.js 画布 JSON（可印区域内的图层） */
  @IsObject() canvas: Record<string, unknown>;
  /** 效果图（带产品底图），可选：该面没有设计时为空 */
  @IsOptional() @IsString() previewUrl?: string;
  /** 生产稿：可印区域按实际印刷尺寸和 DPI 导出的透明 PNG */
  @IsOptional() @IsString() printFileUrl?: string;
}
class MyProductDto {
  @IsInt() templateId: number;
  @IsString() name: string;
  @IsArray() @ArrayNotEmpty() @IsString({ each: true }) colors: string[];
  @IsArray() @ArrayNotEmpty() @IsString({ each: true }) sizes: string[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => SurfaceDesignDto) designs: SurfaceDesignDto[];
}

function merchantOf(u: AuthUser) {
  if (u.accountType !== 'MERCHANT' || !u.merchantId) throw new ForbiddenException('只有商户账号可以设计产品');
  return u.merchantId;
}

@Injectable()
export class MyProductsService {
  constructor(private prisma: PrismaService) {}

  private async check(dto: MyProductDto) {
    const t = await this.prisma.productTemplate.findUnique({ where: { id: dto.templateId }, include: { colors: true, sizes: true, surfaces: true } });
    if (!t || !t.published) throw new BadRequestException('产品不存在或已下架');
    const colors = new Set(t.colors.map((c) => c.name));
    const sizes = new Set(t.sizes.map((s) => s.name));
    const surfaces = new Set(t.surfaces.map((s) => s.id));
    if (dto.colors.some((c) => !colors.has(c))) throw new BadRequestException('选择的颜色不属于这个产品');
    if (dto.sizes.some((s) => !sizes.has(s))) throw new BadRequestException('选择的尺码不属于这个产品');
    if (dto.designs.some((d) => !surfaces.has(d.surfaceId))) throw new BadRequestException('印刷面不属于这个产品');
    if (!dto.designs.some((d) => d.printFileUrl)) throw new BadRequestException('至少要在一个印刷面上放设计');
  }

  private mainPreview(dto: MyProductDto) {
    return dto.designs.find((d) => d.previewUrl)?.previewUrl ?? null;
  }

  async list(mid: number, q: { keyword?: string; page: number; pageSize: number }) {
    const where: Prisma.MyProductWhereInput = {
      merchantId: mid,
      ...(q.keyword ? { OR: [{ name: { contains: q.keyword, mode: 'insensitive' } }, { code: { contains: q.keyword, mode: 'insensitive' } }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.myProduct.count({ where }),
      this.prisma.myProduct.findMany({
        where, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { template: { select: { id: true, name: true, code: true } } },
      }),
    ]);
    return { total, items };
  }

  async get(mid: number, id: number) {
    const p = await this.prisma.myProduct.findFirst({ where: { id, merchantId: mid }, include: { template: { select: { id: true, name: true, code: true } } } });
    if (!p) throw new NotFoundException('产品不存在');
    return p;
  }

  async create(u: AuthUser, dto: MyProductDto) {
    const mid = merchantOf(u);
    await this.check(dto);
    const code = `P${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    return this.prisma.myProduct.create({
      data: {
        merchantId: mid, createdById: u.id, templateId: dto.templateId, code, name: dto.name,
        colors: dto.colors, sizes: dto.sizes, designs: dto.designs as unknown as Prisma.InputJsonValue, mainPreview: this.mainPreview(dto),
      },
    });
  }

  async update(u: AuthUser, id: number, dto: MyProductDto) {
    const mid = merchantOf(u);
    const p = await this.get(mid, id);
    if (p.templateId !== dto.templateId) throw new BadRequestException('不能更换产品模板');
    await this.check(dto);
    return this.prisma.myProduct.update({
      where: { id },
      data: { name: dto.name, colors: dto.colors, sizes: dto.sizes, designs: dto.designs as unknown as Prisma.InputJsonValue, mainPreview: this.mainPreview(dto) },
    });
  }

  async remove(mid: number, ids: number[]) {
    const r = await this.prisma.myProduct.deleteMany({ where: { id: { in: ids }, merchantId: mid } });
    return { count: r.count };
  }
}

@Controller('my-products')
export class MyProductsController {
  constructor(private svc: MyProductsService) {}

  @Get() @RequirePerms('my-product:view')
  list(@CurrentUser() u: AuthUser, @Query() q: any) {
    return this.svc.list(merchantOf(u), { keyword: q.keyword || undefined, page: Math.max(1, +q.page || 1), pageSize: Math.min(100, +q.pageSize || 20) });
  }
  @Get(':id') @RequirePerms('my-product:view', 'designer:view')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.get(merchantOf(u), id); }
  @Post() @RequirePerms('designer:manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: MyProductDto) { return this.svc.create(u, dto); }
  @Put(':id') @RequirePerms('designer:manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: MyProductDto) { return this.svc.update(u, id, dto); }
  @Post('delete') @RequirePerms('my-product:manage')
  remove(@CurrentUser() u: AuthUser, @Body('ids') ids: number[]) { return this.svc.remove(merchantOf(u), Array.isArray(ids) ? ids.map(Number) : []); }
}

@Module({ controllers: [MyProductsController], providers: [MyProductsService] })
export class MyProductsModule {}
