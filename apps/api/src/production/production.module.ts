import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Res } from '@nestjs/common';
import { Prisma, ProduceStatus } from '@prisma/client';
import { ZipArchive } from 'archiver';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ArrayNotEmpty, IsArray, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerms } from '../common/current-user.js';
import { PrismaService } from '../common/prisma.service.js';
import { UPLOAD_DIR } from '../files/files.module.js';
import { ORDER_LIST_INCLUDE } from '../orders/orders.module.js';
import { dropPendingClaims } from '../piecework/claim-helpers.js';
import { recomputeOrderStatus, recomputePlan, yymmdd } from '../orders/order-helpers.js';

class CreatePlanDto { @IsString() name: string; @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) itemIds: number[]; }
class AddToPlanDto { @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) itemIds: number[]; }
class RenameDto { @IsString() name: string; }
class ScanDto { @IsString() code: string; @IsOptional() @IsString() trackingNo?: string; }
class GridDto { @IsInt() @Min(1) @Max(20) rows: number; @IsInt() @Min(1) @Max(30) cols: number; }
class IdsDto { @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) ids: number[]; }

function factoryOf(u: AuthUser) {
  if (u.accountType !== 'FACTORY' || !u.factoryId) throw new ForbiddenException('只有工厂账号可以操作生产');
  return u.factoryId;
}

const ITEM_INCLUDE = {
  orderItem: { select: { productName: true, productCode: true, colorName: true, sizeName: true, sku: true, previewUrl: true, designs: true, templateId: true } },
  order: { select: { id: true, orderNo: true, externalNo: true, platform: true, orderType: true, status: true, dueAt: true, paidAt: true, recipient: true, country: true, logisticsChannel: true, merchant: { select: { name: true } } } },
  plan: { select: { id: true, name: true, batchNo: true } },
} satisfies Prisma.ProduceItemInclude;

@Injectable()
export class ProductionService {
  constructor(private prisma: PrismaService) {}

  // ---------------- 生产单 ----------------
  async items(fid: number, q: any) {
    const codes = ((q.keyword as string) ?? '').split(/[\s,，]+/).filter(Boolean);
    const filters: Prisma.ProduceItemWhereInput = {
      factoryId: fid,
      planId: q.planId ? +q.planId : undefined,
      onHold: q.onHold === 'true' ? true : q.onHold === 'false' ? false : undefined,
      isReplenish: q.replenish === 'true' ? true : undefined,
      ...(codes.length ? { OR: [{ barcode: { in: codes } }, { order: { orderNo: { in: codes } } }, { order: { externalNo: { in: codes } } }] } : {}),
      order: {
        platform: q.platform || undefined,
        orderType: q.orderType || undefined,
        ...(q.overdue === 'true' ? { dueAt: { lt: new Date() } } : q.overdue === 'false' ? { dueAt: { gte: new Date() } } : {}),
        ...(q.customer ? { recipient: { contains: q.customer, mode: 'insensitive' } } : {}),
      },
    };
    const where: Prisma.ProduceItemWhereInput = { ...filters, status: q.status ? (q.status as ProduceStatus) : undefined };
    const page = Math.max(1, +q.page || 1);
    const pageSize = Math.min(500, +q.pageSize || 50);
    const [total, items, groups] = await Promise.all([
      this.prisma.produceItem.count({ where }),
      this.prisma.produceItem.findMany({ where, include: ITEM_INCLUDE, orderBy: [{ order: { dueAt: 'asc' } }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.produceItem.groupBy({ by: ['status'], where: filters, _count: true }),
    ]);
    return { total, items, counts: Object.fromEntries(groups.map((g) => [g.status, g._count])) };
  }

  /** 选中的件必须是本工厂、待排程、未搁置 */
  private async plannable(fid: number, ids: number[]) {
    const items = await this.prisma.produceItem.findMany({ where: { id: { in: ids }, factoryId: fid } });
    const bad = items.filter((i) => i.status !== 'NEED_PLAN' || i.onHold);
    if (bad.length || items.length !== new Set(ids).size) throw new BadRequestException(`有 ${bad.length || ids.length - items.length} 件不是“待排程”状态（或已搁置），请刷新后重选`);
    return items;
  }

  private async attach(planId: number, items: { id: number; orderId: number }[]) {
    await this.prisma.$transaction(async (tx) => {
      await tx.produceItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { planId, status: 'IN_PLAN' } });
      for (const oid of new Set(items.map((i) => i.orderId))) await recomputeOrderStatus(tx, oid);
      await recomputePlan(tx, planId);
    });
  }

  async createPlan(u: AuthUser, dto: CreatePlanDto) {
    const fid = factoryOf(u);
    const items = await this.plannable(fid, dto.itemIds);
    const today = yymmdd();
    const n = await this.prisma.productionPlan.count({ where: { factoryId: fid, batchNo: { startsWith: `20${today}` } } });
    const plan = await this.prisma.productionPlan.create({
      data: { factoryId: fid, name: dto.name, batchNo: `20${today}${String(fid).padStart(2, '0')}${String(n + 1).padStart(3, '0')}`, createdById: u.id },
    });
    await this.attach(plan.id, items);
    return plan;
  }

  async addToPlan(u: AuthUser, planId: number, ids: number[]) {
    const fid = factoryOf(u);
    await this.ownPlan(fid, planId);
    await this.attach(planId, await this.plannable(fid, ids));
    return { count: ids.length };
  }

  private async ownPlan(fid: number, id: number) {
    const p = await this.prisma.productionPlan.findFirst({ where: { id, factoryId: fid } });
    if (!p) throw new NotFoundException('计划不存在');
    return p;
  }

  async plans(fid: number, q: any) {
    const where: Prisma.ProductionPlanWhereInput = {
      factoryId: fid,
      completed: q.completed === 'true',
      ...(q.keyword ? { OR: [{ name: { contains: q.keyword, mode: 'insensitive' } }, { batchNo: q.keyword.trim() }] } : {}),
      ...(q.code ? { items: { some: { OR: [{ barcode: q.code }, { order: { orderNo: q.code } }] } } } : {}),
    };
    const page = Math.max(1, +q.page || 1);
    const pageSize = Math.min(100, +q.pageSize || 20);
    const [total, plans] = await Promise.all([
      this.prisma.productionPlan.count({ where }),
      this.prisma.productionPlan.findMany({ where, orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const ids = plans.map((p) => p.id);
    const groups = await this.prisma.produceItem.groupBy({ by: ['planId', 'status'], where: { planId: { in: ids } }, _count: true });
    const due = await this.prisma.produceItem.findMany({
      where: { planId: { in: ids }, status: 'IN_PLAN' }, select: { planId: true, order: { select: { dueAt: true } } },
    });
    return {
      total,
      items: plans.map((p) => {
        const c = Object.fromEntries(groups.filter((g) => g.planId === p.id).map((g) => [g.status, g._count]));
        const dues = due.filter((d) => d.planId === p.id && d.order.dueAt).map((d) => d.order.dueAt!.getTime());
        return { ...p, total: (c.IN_PLAN ?? 0) + (c.SHIPPED ?? 0) + (c.CANCELLED ?? 0), pending: c.IN_PLAN ?? 0, shipped: c.SHIPPED ?? 0, cancelled: c.CANCELLED ?? 0, earliestDue: dues.length ? new Date(Math.min(...dues)) : null };
      }),
    };
  }

  async renamePlan(u: AuthUser, id: number, name: string) {
    await this.ownPlan(factoryOf(u), id);
    return this.prisma.productionPlan.update({ where: { id }, data: { name } });
  }

  /** 删除计划：里面还没发货的件退回“待排程” */
  async deletePlan(u: AuthUser, id: number) {
    await this.ownPlan(factoryOf(u), id);
    if (await this.prisma.produceItem.count({ where: { planId: id, status: 'SHIPPED' } })) throw new BadRequestException('计划里已有发货的件，不能删除');
    await this.prisma.$transaction(async (tx) => {
      const items = await tx.produceItem.findMany({ where: { planId: id } });
      await dropPendingClaims(tx, items.map((i) => i.id));
      await tx.produceItem.updateMany({ where: { planId: id, status: 'IN_PLAN' }, data: { status: 'NEED_PLAN', planId: null } });
      await tx.produceItem.updateMany({ where: { planId: id }, data: { planId: null } });
      await tx.productionPlan.delete({ where: { id } });
      for (const oid of new Set(items.map((i) => i.orderId))) await recomputeOrderStatus(tx, oid);
    });
    return { ok: true };
  }

  /** 把件从生产中退回待排程（取消排程） */
  async unplan(u: AuthUser, ids: number[]) {
    const fid = factoryOf(u);
    const items = await this.prisma.produceItem.findMany({ where: { id: { in: ids }, factoryId: fid, status: 'IN_PLAN' } });
    await this.prisma.$transaction(async (tx) => {
      await dropPendingClaims(tx, items.map((i) => i.id));
      await tx.produceItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { status: 'NEED_PLAN', planId: null, scannedAt: null } });
      for (const oid of new Set(items.map((i) => i.orderId))) await recomputeOrderStatus(tx, oid);
      for (const pid of new Set(items.map((i) => i.planId))) await recomputePlan(tx, pid);
    });
    return { count: items.length };
  }

  async planItems(u: AuthUser, id: number) {
    const fid = factoryOf(u);
    const plan = await this.ownPlan(fid, id);
    const items = await this.prisma.produceItem.findMany({ where: { planId: id }, include: ITEM_INCLUDE, orderBy: [{ orderItem: { sku: 'asc' } }, { id: 'asc' }] });
    return { plan, items };
  }

  /** 稿件打包下载：每件每个印刷面一张，文件名 = 条码_印刷面.png */
  async planZip(u: AuthUser, id: number, res: Response) {
    const { plan, items } = await this.planItems(u, id);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${plan.batchNo}_${plan.name}.zip`)}`);
    const zip = new ZipArchive({ zlib: { level: 1 } });
    zip.pipe(res);
    for (const it of items) {
      if (it.status === 'CANCELLED') continue;
      for (const d of (it.orderItem.designs as any[]) ?? []) {
        const m = /^\/api\/files\/(\w+)\/([\w-]+\.\w+)$/.exec(d.printFileUrl ?? '');
        if (!m) continue;
        const p = join(UPLOAD_DIR, m[1], m[2]);
        if (existsSync(p)) zip.file(p, { name: `${it.orderItem.sku}/${it.barcode}_${(d.surfaceName || '面').replace(/[\\/:*?"<>|（）()\s]/g, '')}.png` });
      }
    }
    await zip.finalize();
  }

  // ---------------- 扫码发货 ----------------
  private async findByCode(fid: number, code: string) {
    code = code.trim();
    const item = await this.prisma.produceItem.findFirst({ where: { barcode: code, factoryId: fid } });
    if (item) return { orderId: item.orderId, item };
    const order = await this.prisma.order.findFirst({ where: { factoryId: fid, OR: [{ orderNo: code }, { externalNo: code }] } });
    if (order) return { orderId: order.id, item: null };
    throw new NotFoundException(`没有找到条码或订单号：${code}`);
  }

  private async checkShippable(orderId: number) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { ...ORDER_LIST_INCLUDE, produceItems: { orderBy: { id: 'asc' } } } });
    if (order.status === 'ON_HOLD') throw new BadRequestException(`订单 ${order.orderNo} 已搁置，不能发货`);
    if (order.status === 'CANCELLED') throw new BadRequestException(`订单 ${order.orderNo} 已取消`);
    if (order.status === 'SHIPPED') throw new BadRequestException(`订单 ${order.orderNo} 已经发过货了`);
    return order;
  }

  private async shipOrder(orderId: number, trackingNo?: string) {
    await this.prisma.$transaction(async (tx) => {
      const items = await tx.produceItem.findMany({ where: { orderId, status: { in: ['IN_PLAN', 'NEED_PLAN'] } } });
      await tx.produceItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { status: 'SHIPPED', shippedAt: new Date() } });
      if (trackingNo) await tx.order.update({ where: { id: orderId }, data: { trackingNo } });
      await recomputeOrderStatus(tx, orderId);
      for (const pid of new Set(items.map((i) => i.planId))) await recomputePlan(tx, pid);
      await tx.shipGridSlot.updateMany({ where: { orderId }, data: { orderId: null } });
    });
    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { ...ORDER_LIST_INCLUDE, produceItems: { orderBy: { id: 'asc' } } } });
  }

  /** 单品扫码发货：只处理一件的订单；多件订单请用多品发货 */
  async scanShip(u: AuthUser, dto: ScanDto) {
    const fid = factoryOf(u);
    const { orderId } = await this.findByCode(fid, dto.code);
    const order = await this.checkShippable(orderId);
    const active = order.produceItems.filter((i) => i.status !== 'CANCELLED');
    if (active.length > 1) throw new BadRequestException(`订单 ${order.orderNo} 有 ${active.length} 件，请到「多品扫码发货」集齐后发货`);
    if (active.some((i) => i.status === 'NEED_PLAN')) throw new BadRequestException('这件还没排产，请先加入生产计划');
    return this.shipOrder(orderId, dto.trackingNo);
  }

  // ---------------- 多品播种墙 ----------------
  async grid(fid: number) {
    let slots = await this.prisma.shipGridSlot.findMany({ where: { factoryId: fid } });
    if (!slots.length) {
      await this.initGrid(fid, 4, 12);
      slots = await this.prisma.shipGridSlot.findMany({ where: { factoryId: fid } });
    }
    const orderIds = slots.map((s) => s.orderId).filter((x): x is number => !!x);
    const items = await this.prisma.produceItem.findMany({ where: { orderId: { in: orderIds }, status: { not: 'CANCELLED' } }, select: { orderId: true, scannedAt: true } });
    const orders = await this.prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNo: true } });
    const key = (c: string) => c.split('-').map(Number);
    return slots
      .sort((a, b) => { const [a1, a2] = key(a.code); const [b1, b2] = key(b.code); return a1 - b1 || a2 - b2; })
      .map((s) => {
        const its = items.filter((i) => i.orderId === s.orderId);
        return { code: s.code, orderId: s.orderId, orderNo: orders.find((o) => o.id === s.orderId)?.orderNo, scanned: its.filter((i) => i.scannedAt).length, total: its.length };
      });
  }

  async initGrid(fid: number, rows: number, cols: number) {
    if (await this.prisma.shipGridSlot.count({ where: { factoryId: fid, orderId: { not: null } } })) throw new BadRequestException('还有格口在播种中，清空后才能重新生成');
    await this.prisma.shipGridSlot.deleteMany({ where: { factoryId: fid } });
    const data = [];
    for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) data.push({ factoryId: fid, code: `${r}-${c}` });
    await this.prisma.shipGridSlot.createMany({ data });
    return { count: data.length };
  }

  /** 扫一件：分配/找到格口，记为已扫；集齐自动发货 */
  async scanMulti(u: AuthUser, dto: ScanDto) {
    const fid = factoryOf(u);
    const { item } = await this.findByCode(fid, dto.code);
    if (!item) throw new BadRequestException('多品发货请扫生产条码（每件一个）');
    const order = await this.checkShippable(item.orderId);
    if (item.status === 'NEED_PLAN') throw new BadRequestException('这件还没排产，请先加入生产计划');
    if (item.status !== 'IN_PLAN') throw new BadRequestException('这件不是待发货状态');
    if (item.scannedAt) {
      const slot = await this.prisma.shipGridSlot.findFirst({ where: { factoryId: fid, orderId: item.orderId } });
      throw new BadRequestException(`这件已经扫过了，在格口 ${slot?.code ?? '-'}`);
    }
    let slot = await this.prisma.shipGridSlot.findFirst({ where: { factoryId: fid, orderId: item.orderId } });
    if (!slot) {
      await this.grid(fid); // 确保有格口
      const free = await this.prisma.shipGridSlot.findMany({ where: { factoryId: fid, orderId: null } });
      if (!free.length) throw new BadRequestException('播种墙格口已满，请先处理已集齐的订单');
      const key = (c: string) => c.split('-').map(Number);
      free.sort((a, b) => { const [a1, a2] = key(a.code); const [b1, b2] = key(b.code); return a1 - b1 || a2 - b2; });
      slot = await this.prisma.shipGridSlot.update({ where: { id: free[0].id }, data: { orderId: item.orderId } });
    }
    await this.prisma.produceItem.update({ where: { id: item.id }, data: { scannedAt: new Date() } });
    const active = order.produceItems.filter((i) => i.status !== 'CANCELLED');
    const scanned = active.filter((i) => i.scannedAt || i.id === item.id).length;
    const complete = scanned >= active.length && active.every((i) => i.status !== 'NEED_PLAN');
    if (complete) {
      const shipped = await this.shipOrder(item.orderId, dto.trackingNo);
      return { slot: slot.code, scanned, total: active.length, shipped: true, order: shipped };
    }
    return { slot: slot.code, scanned, total: active.length, shipped: false, order };
  }

  async clearSlot(u: AuthUser, code: string) {
    const fid = factoryOf(u);
    const slot = await this.prisma.shipGridSlot.findFirst({ where: { factoryId: fid, code } });
    if (!slot?.orderId) return { ok: true };
    await this.prisma.$transaction([
      this.prisma.produceItem.updateMany({ where: { orderId: slot.orderId, status: 'IN_PLAN' }, data: { scannedAt: null } }),
      this.prisma.shipGridSlot.update({ where: { id: slot.id }, data: { orderId: null } }),
    ]);
    return { ok: true };
  }

  // ---------------- 补货 ----------------
  /** 补货：原件作废，生成一件新的待排程生产单（条码加 R 后缀） */
  async replenish(u: AuthUser, codes: string[]) {
    const fid = factoryOf(u);
    const items = await this.prisma.produceItem.findMany({ where: { factoryId: fid, barcode: { in: codes.map((c) => c.trim()) } } });
    if (!items.length) throw new NotFoundException('没有找到这些生产条码');
    const created: string[] = [];
    for (const it of items) {
      if (it.status === 'CANCELLED') continue;
      const order = await this.prisma.order.findUniqueOrThrow({ where: { id: it.orderId } });
      if (['CANCELLED', 'ON_HOLD'].includes(order.status)) continue;
      const base = it.barcode.replace(/R\d+$/, '');
      const n = await this.prisma.produceItem.count({ where: { barcode: { startsWith: base + 'R' } } });
      const barcode = `${base}R${n + 1}`;
      await this.prisma.$transaction(async (tx) => {
        await dropPendingClaims(tx, [it.id]);
        await tx.produceItem.update({ where: { id: it.id }, data: { status: 'CANCELLED' } });
        await tx.produceItem.create({ data: { barcode, orderId: it.orderId, orderItemId: it.orderItemId, factoryId: fid, isReplenish: true } });
        if (order.status === 'SHIPPED') await tx.order.update({ where: { id: order.id }, data: { status: 'IN_PRODUCTION', shippedAt: null } });
        await recomputeOrderStatus(tx, it.orderId);
        await recomputePlan(tx, it.planId);
      });
      created.push(barcode);
    }
    return { created };
  }
}

@Controller('production')
export class ProductionController {
  constructor(private svc: ProductionService) {}

  @Get('items') @RequirePerms('need-plan:view', 'produce-items:view', 'processing:view')
  items(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.items(factoryOf(u), q); }
  @Post('items/unplan') @RequirePerms('produce-items:manage', 'processing:manage')
  unplan(@CurrentUser() u: AuthUser, @Body() dto: IdsDto) { return this.svc.unplan(u, dto.ids); }

  @Get('plans') @RequirePerms('processing:view', 'completed:view', 'need-plan:view')
  plans(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.plans(factoryOf(u), q); }
  @Post('plans') @RequirePerms('need-plan:manage')
  createPlan(@CurrentUser() u: AuthUser, @Body() dto: CreatePlanDto) { return this.svc.createPlan(u, dto); }
  @Post('plans/:id/add') @RequirePerms('need-plan:manage')
  addToPlan(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: AddToPlanDto) { return this.svc.addToPlan(u, id, dto.itemIds); }
  @Put('plans/:id') @RequirePerms('processing:manage', 'completed:manage')
  rename(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RenameDto) { return this.svc.renamePlan(u, id, dto.name); }
  @Delete('plans/:id') @RequirePerms('processing:manage')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.deletePlan(u, id); }
  @Get('plans/:id/items') @RequirePerms('processing:view', 'completed:view')
  planItems(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.svc.planItems(u, id); }
  @Get('plans/:id/zip') @RequirePerms('processing:view', 'completed:view')
  zip(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Res() res: Response) { return this.svc.planZip(u, id, res); }

  @Post('ship/scan') @RequirePerms('scan-ship:manage')
  scanShip(@CurrentUser() u: AuthUser, @Body() dto: ScanDto) { return this.svc.scanShip(u, dto); }
  @Get('ship/grid') @RequirePerms('scan-multi:view', 'grids:view')
  grid(@CurrentUser() u: AuthUser) { return this.svc.grid(factoryOf(u)); }
  @Post('ship/grid') @RequirePerms('grids:manage', 'scan-multi:manage')
  initGrid(@CurrentUser() u: AuthUser, @Body() dto: GridDto) { return this.svc.initGrid(factoryOf(u), dto.rows, dto.cols); }
  @Post('ship/multi-scan') @RequirePerms('scan-multi:manage')
  scanMulti(@CurrentUser() u: AuthUser, @Body() dto: ScanDto) { return this.svc.scanMulti(u, dto); }
  @Post('ship/grid/:code/clear') @RequirePerms('scan-multi:manage')
  clearSlot(@CurrentUser() u: AuthUser, @Param('code') code: string) { return this.svc.clearSlot(u, code); }
  @Post('replenish') @RequirePerms('scan-replenish:manage')
  replenish(@CurrentUser() u: AuthUser, @Body('codes') codes: string[]) { return this.svc.replenish(u, Array.isArray(codes) ? codes.map(String) : []); }
}

@Module({ controllers: [ProductionController], providers: [ProductionService] })
export class ProductionModule {}
