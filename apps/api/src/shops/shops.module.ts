import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';

export const PLATFORMS = ['Amazon', 'Shein', 'Temu', 'TikTok', 'Etsy', 'Shopify', 'Walmart', '自营'];

class ShopDto {
  @IsString() name: string;
  @IsIn(PLATFORMS) platform: string;
  @IsOptional() @IsString() sellerId?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@Injectable()
export class ShopsService {
  constructor(private prisma: PrismaService) {}

  list(u: AuthUser, q: any) {
    if (u.accountType === 'FACTORY') throw new ForbiddenException();
    return this.prisma.shop.findMany({
      where: {
        merchantId: u.accountType === 'MERCHANT' ? u.merchantId! : q.merchantId ? +q.merchantId : undefined,
        platform: q.platform || undefined,
        ...(q.keyword ? { name: { contains: q.keyword, mode: 'insensitive' } } : {}),
      },
      include: { merchant: { select: { name: true } }, _count: { select: { orders: true } } },
      orderBy: { id: 'asc' },
    });
  }
  private mid(u: AuthUser) {
    if (u.accountType !== 'MERCHANT') throw new ForbiddenException('只有商户可以管理自己的店铺');
    return u.merchantId!;
  }
  create(u: AuthUser, dto: ShopDto) {
    return this.prisma.shop.create({ data: { ...dto, merchantId: this.mid(u) } });
  }
  async update(u: AuthUser, id: number, dto: ShopDto) {
    const s = await this.prisma.shop.findFirst({ where: { id, merchantId: this.mid(u) } });
    if (!s) throw new NotFoundException('店铺不存在');
    return this.prisma.shop.update({ where: { id }, data: dto });
  }
  async remove(u: AuthUser, id: number) {
    const s = await this.prisma.shop.findFirst({ where: { id, merchantId: this.mid(u) }, include: { _count: { select: { orders: true } } } });
    if (!s) throw new NotFoundException('店铺不存在');
    if (s._count.orders) throw new BadRequestException('店铺下已有订单，不能删除，可以停用');
    await this.prisma.shop.delete({ where: { id } });
    return { ok: true };
  }
}

@Controller('shops')
export class ShopsController {
  constructor(private svc: ShopsService) {}
  @Get('platforms') platforms() { return PLATFORMS; }
  @Get() @RequirePerms('shops:view', 'merchant-shops:view', 'fbm:view')
  list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.list(u, q); }
  @Post() @RequirePerms('shops:manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: ShopDto) { return this.svc.create(u, dto); }
  @Put(':id') @RequirePerms('shops:manage')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ShopDto) { return this.svc.update(u, id, dto); }
  @Delete(':id') @RequirePerms('shops:manage')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.remove(u, id); }
}

@Module({ controllers: [ShopsController], providers: [ShopsService] })
export class ShopsModule {}
