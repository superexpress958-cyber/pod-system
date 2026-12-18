import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsBoolean, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';
import { createProduceItems, recomputeOrderStatus, STATUS_LABEL, yymmdd } from './order-helpers.js';

class OrderItemDto {
  @IsInt() myProductId: number;
  @IsString() colorName: string;
  @IsString() sizeName: string;
  @IsInt() @Min(1) quantity: number;
}
class CreateOrderDto {
  @IsOptional() @IsInt() shopId?: number;
  @IsOptional() @IsString() platform?: string;
  @IsOptional() @IsString() externalNo?: string;
  @IsOptional() @IsString() orderType?: string;
  @IsString() recipient: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() country: string;
  @IsOptional() @IsString() state?: string;
  @IsString() city: string;
  @IsString() address1: string;
  @IsOptional() @IsString() address2?: string;
  @IsOptional() @IsString() postcode?: string;
  @IsOptional() @IsString() logisticsChannel?: string;
  @IsOptional() @IsString() remark?: string;
  @IsArray() @ArrayNotEmpty() @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
}
class IdsDto { @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) ids: number[]; }
class AssignDto extends IdsDto { @IsInt() factoryId: number; }
class HoldDto extends IdsDto { @IsBoolean() hold: boolean; }
class TrackingDto {
  @IsOptional() @IsString() logisticsChannel?: string;
  @IsOptional() @IsString() trackingNo?: string;
}

export const ORDER_LIST_INCLUDE = {
  items: { orderBy: { id: 'asc' } },
  merchant: { select: { id: true, name: true } },
  factory: { select: { id: true, name: true } },
  shop: { select: { id: true, name: true } },
} satisfies Prisma.OrderInclude;

@Injectable()
export class OrdersService {
  constructor(private prisma: PrismaService) {}

  /** 数据范围：商户看自己的；工厂只看分给自己且已付款的；平台看全部 */
  scope(u: AuthUser): Prisma.OrderWhereInput {
    if (u.accountType === 'MERCHANT') return { merchantId: u.merchantId! };
    if (u.accountType === 'FACTORY') return { factoryId: u.factoryId!, status: { notIn: ['PENDING_PAYMENT', 'PENDING_ASSIGN'] } };
    return {};
  }

  async list(u: AuthUser, q: any) {
    const base = this.scope(u);
    const kw = (q.keyword as string | undefined)?.trim();
    const codes = kw ? kw.split(/[\s,，]+/).filter(Boolean) : [];
    const filters: Prisma.OrderWhereInput = {
      platform: q.platform || undefined,
      orderType: q.orderType || undefined,
      factoryId: q.factoryId ? +q.factoryId : undefined,
      merchantId: u.accountType === 'PLATFORM' && q.merchantId ? +q.merchantId : undefined,
      shopId: q.shopId ? +q.shopId : undefined,
      ...(q.from || q.to ? { createdAt: { gte: q.from ? new Date(q.from) : undefined, lte: q.to ? new Date(q.to + 'T23:59:59') : undefined } } : {}),
      ...(q.overdue === 'true' ? { dueAt: { lt: new Date() }, status: { in: ['PENDING_CONFIRM', 'IN_PRODUCTION'] } } : {}),
      ...(q.overdue === 'soon' ? { dueAt: { gte: new Date(), lt: new Date(Date.now() + 24 * 3600e3) }, status: { in: ['PENDING_CONFIRM', 'IN_PRODUCTION'] } } : {}),
      ...(codes.length
        ? {
            OR: [
              { orderNo: { in: codes } }, { externalNo: { in: codes } }, { trackingNo: { in: codes } },
              { produceItems: { some: { barcode: { in: codes } } } },
              ...(codes.length === 1 ? [{ recipient: { contains: codes[0], mode: 'insensitive' as const } }] : []),
            ],
          }
        : {}),
    };
    const where: Prisma.OrderWhereInput = { AND: [base, filters, q.status ? { status: q.status as OrderStatus } : {}] };
    const page = Math.max(1, +q.page || 1);
    const pageSize = Math.min(100, +q.pageSize || 20);
    const [total, items, groups] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({ where, include: ORDER_LIST_INCLUDE, orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.order.groupBy({ by: ['status'], where: { AND: [base, filters] }, _count: true }),
    ]);
    const counts = Object.fromEntries(groups.map((g) => [g.status, g._count]));
    return { total, items, counts, statusLabels: STATUS_LABEL };
  }

  async detail(u: AuthUser, id: number) {
    const o = await this.prisma.order.findFirst({
      where: { AND: [{ id }, this.scope(u)] },
      include: { ...ORDER_LIST_INCLUDE, produceItems: { orderBy: { id: 'asc' }, include: { plan: { select: { name: true, batchNo: true } } } } },
    });
    if (!o) throw new NotFoundException('订单不存在');
    return o;
  }

  async create(u: AuthUser, dto: CreateOrderDto) {
    if (u.accountType !== 'MERCHANT') throw new ForbiddenException('只有商户可以下单');
    const mid = u.merchantId!;
    if (dto.shopId && !(await this.prisma.shop.findFirst({ where: { id: dto.shopId, merchantId: mid } }))) throw new BadRequestException('店铺不存在');
    const products = await this.prisma.myProduct.findMany({
      where: { id: { in: dto.items.map((i) => i.myProductId) }, merchantId: mid },
      include: { template: { include: { variants: true, surfaces: true } } },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    let amount = 0;
    const items = dto.items.map((it) => {
      const p = byId.get(it.myProductId);
      if (!p) throw new BadRequestException('产品不存在');
      if (!p.colors.includes(it.colorName) || !p.sizes.includes(it.sizeName)) throw new BadRequestException(`「${p.name}」没有 ${it.colorName} / ${it.sizeName}`);
      const v = p.template.variants.find((x) => x.colorName === it.colorName && x.sizeName === it.sizeName && x.enabled);
      if (!v) throw new BadRequestException(`「${p.name}」的 ${it.colorName} / ${it.sizeName} 已停售`);
      const surfaceName = new Map(p.template.surfaces.map((s) => [s.id, s.name]));
      const designs = (p.designs as any[]).filter((d) => d.printFileUrl).map((d) => ({ surfaceName: surfaceName.get(d.surfaceId) ?? '', previewUrl: d.previewUrl, printFileUrl: d.printFileUrl }));
      amount += Number(v.price) * it.quantity;
      return {
        myProductId: p.id, templateId: p.templateId, productName: p.name, productCode: p.code, colorName: it.colorName, sizeName: it.sizeName,
        sku: `${p.code}-${it.colorName.replace(/\s/g, '').toUpperCase()}-${it.sizeName}`, quantity: it.quantity, unitPrice: v.price,
        designs, previewUrl: p.mainPreview,
      };
    });
    const { items: _i, ...rest } = dto;
    const shop = dto.shopId ? await this.prisma.shop.findUnique({ where: { id: dto.shopId } }) : null;
    return this.prisma.$transaction(async (tx) => {
      const o = await tx.order.create({
        data: { ...rest, platform: shop?.platform ?? dto.platform ?? '自营', orderNo: 'TMP' + Date.now() + Math.random(), merchantId: mid, amount, items: { create: items } },
      });
      return tx.order.update({ where: { id: o.id }, data: { orderNo: `SO${yymmdd()}${String(o.id).padStart(6, '0')}` } });
    });
  }

  /** 付款：从商户余额扣款；只有一个启用的工厂时自动分派 */
  async pay(u: AuthUser, ids: number[]) {
    if (u.accountType !== 'MERCHANT') throw new ForbiddenException('只有商户可以付款');
    const mid = u.merchantId!;
    const orders = await this.prisma.order.findMany({ where: { id: { in: ids }, merchantId: mid, status: 'PENDING_PAYMENT' }, include: { items: true } });
    if (!orders.length) throw new BadRequestException('没有待付款的订单');
    const total = orders.reduce((s, o) => s + Number(o.amount), 0);
    const factories = await this.prisma.factory.findMany({ where: { enabled: true } });
    const autoFactory = factories.length === 1 ? factories[0].id : null;
    const leadTimes = new Map(
      (await this.prisma.productTemplate.findMany({ where: { id: { in: orders.flatMap((o) => o.items.map((i) => i.templateId)) } }, select: { id: true, leadTimeHours: true } }))
        .map((t) => [t.id, t.leadTimeHours]),
    );
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.merchant.updateMany({ where: { id: mid, balance: { gte: total } }, data: { balance: { decrement: total } } });
      if (!r.count) {
        const m = await tx.merchant.findUniqueOrThrow({ where: { id: mid } });
        throw new BadRequestException(`余额不足：需要 ¥${total.toFixed(2)}，当前余额 ¥${Number(m.balance).toFixed(2)}，请先充值`);
      }
      let balance = Number((await tx.merchant.findUniqueOrThrow({ where: { id: mid } })).balance) + total;
      const now = new Date();
      for (const o of orders) {
        balance -= Number(o.amount);
        const hours = Math.max(...o.items.map((i) => leadTimes.get(i.templateId) ?? 48));
        await tx.order.update({
          where: { id: o.id },
          data: { status: autoFactory ? 'PENDING_CONFIRM' : 'PENDING_ASSIGN', paidAt: now, dueAt: new Date(now.getTime() + hours * 3600e3), factoryId: autoFactory },
        });
        if (autoFactory) await createProduceItems(tx, o.id, autoFactory);
        await tx.merchantTransaction.create({
          data: { merchantId: mid, type: 'PAYMENT', amount: -Number(o.amount), balanceAfter: balance, orderId: o.id, remark: `订单 ${o.orderNo} 付款`, operatorId: u.id },
        });
      }
    });
    return { count: orders.length, total };
  }

  /** 分派 / 变更工厂（平台）。已经进入生产计划的订单不能换工厂。 */
  async assign(u: AuthUser, dto: AssignDto) {
    if (u.accountType !== 'PLATFORM') throw new ForbiddenException('只有平台可以分派工厂');
    const factory = await this.prisma.factory.findFirst({ where: { id: dto.factoryId, enabled: true } });
    if (!factory) throw new BadRequestException('工厂不存在或已停用');
    const orders = await this.prisma.order.findMany({ where: { id: { in: dto.ids }, status: { in: ['PENDING_ASSIGN', 'PENDING_CONFIRM'] } } });
    const skipped: string[] = [];
    for (const o of orders) {
      const started = await this.prisma.produceItem.count({ where: { orderId: o.id, status: { in: ['IN_PLAN', 'SHIPPED'] } } });
      if (started) {
        skipped.push(o.orderNo);
        continue;
      }
      await this.prisma.$transaction(async (tx) => {
        await tx.produceItem.deleteMany({ where: { orderId: o.id } });
        await tx.order.update({ where: { id: o.id }, data: { factoryId: factory.id, status: 'PENDING_CONFIRM' } });
        await createProduceItems(tx, o.id, factory.id);
      });
    }
    return { count: orders.length - skipped.length, skipped };
  }

  /** 搁置 / 恢复生产 */
  async hold(u: AuthUser, dto: HoldDto) {
    const orders = await this.prisma.order.findMany({ where: { AND: [{ id: { in: dto.ids } }, this.scope(u)] } });
    let count = 0;
    for (const o of orders) {
      if (dto.hold && ['PENDING_PAYMENT', 'SHIPPED', 'CANCELLED', 'ON_HOLD'].includes(o.status)) continue;
      if (!dto.hold && o.status !== 'ON_HOLD') continue;
      await this.prisma.$transaction(async (tx) => {
        await tx.order.update({ where: { id: o.id }, data: dto.hold ? { status: 'ON_HOLD', holdFrom: o.status } : { status: o.holdFrom ?? 'PENDING_CONFIRM', holdFrom: null } });
        await tx.produceItem.updateMany({ where: { orderId: o.id }, data: { onHold: dto.hold } });
        if (!dto.hold) await recomputeOrderStatus(tx, o.id);
      });
      count++;
    }
    return { count };
  }

  /** 取消订单：已付款的退回余额。已有件进入生产计划或发货的不能取消。 */
  async cancel(u: AuthUser, ids: number[]) {
    if (u.accountType === 'FACTORY') throw new ForbiddenException('工厂不能取消订单，请用搁置');
    const orders = await this.prisma.order.findMany({ where: { AND: [{ id: { in: ids } }, this.scope(u), { status: { notIn: ['SHIPPED', 'CANCELLED'] } }] } });
    const skipped: string[] = [];
    let count = 0;
    for (const o of orders) {
      const started = await this.prisma.produceItem.count({ where: { orderId: o.id, status: { in: ['IN_PLAN', 'SHIPPED'] } } });
      if (started) {
        skipped.push(o.orderNo);
        continue;
      }
      await this.prisma.$transaction(async (tx) => {
        await tx.order.update({ where: { id: o.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), holdFrom: null } });
        await tx.produceItem.updateMany({ where: { orderId: o.id }, data: { status: 'CANCELLED' } });
        await tx.shipGridSlot.updateMany({ where: { orderId: o.id }, data: { orderId: null } });
        if (o.paidAt) {
          const m = await tx.merchant.update({ where: { id: o.merchantId }, data: { balance: { increment: o.amount } } });
          await tx.merchantTransaction.create({
            data: { merchantId: o.merchantId, type: 'REFUND', amount: o.amount, balanceAfter: m.balance, orderId: o.id, remark: `订单 ${o.orderNo} 取消退款`, operatorId: u.id },
          });
        }
      });
      count++;
    }
    return { count, skipped };
  }

  async tracking(u: AuthUser, id: number, dto: TrackingDto) {
    if (u.accountType === 'MERCHANT') throw new ForbiddenException('无权修改物流');
    await this.detail(u, id);
    return this.prisma.order.update({ where: { id }, data: dto });
  }
}

/** 订单接口：平台和商户用 fbm 菜单权限，工厂用 customer-orders 菜单权限 */
@Controller('orders')
export class OrdersController {
  constructor(private svc: OrdersService) {}

  @Get() @RequirePerms('fbm:view', 'customer-orders:view', 'need-plan:view')
  list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerms('fbm:view', 'customer-orders:view', 'produce-items:view', 'scan-ship:view', 'scan-multi:view')
  detail(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.detail(u, id); }
  @Post() @RequirePerms('fbm:manage')
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateOrderDto) { return this.svc.create(u, dto); }
  @Post('pay') @RequirePerms('fbm:manage')
  pay(@CurrentUser() u: AuthUser, @Body() dto: IdsDto) { return this.svc.pay(u, dto.ids); }
  @Post('assign') @RequirePerms('fbm:manage')
  assign(@CurrentUser() u: AuthUser, @Body() dto: AssignDto) { return this.svc.assign(u, dto); }
  @Post('hold') @RequirePerms('fbm:manage', 'customer-orders:manage')
  hold(@CurrentUser() u: AuthUser, @Body() dto: HoldDto) { return this.svc.hold(u, dto); }
  @Post('cancel') @RequirePerms('fbm:manage')
  cancel(@CurrentUser() u: AuthUser, @Body() dto: IdsDto) { return this.svc.cancel(u, dto.ids); }
  @Put(':id/tracking') @RequirePerms('fbm:manage', 'customer-orders:manage', 'scan-ship:manage')
  tracking(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: TrackingDto) { return this.svc.tracking(u, id, dto); }
}

@Module({ controllers: [OrdersController], providers: [OrdersService], exports: [OrdersService] })
export class OrdersModule {}
