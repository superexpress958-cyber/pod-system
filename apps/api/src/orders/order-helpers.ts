import { OrderStatus, Prisma, PrismaClient } from '@prisma/client';

type Tx = Prisma.TransactionClient | PrismaClient;

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: '待付款',
  PENDING_ASSIGN: '待分派工厂',
  PENDING_CONFIRM: '待排产',
  IN_PRODUCTION: '生产中',
  ON_HOLD: '搁置中',
  SHIPPED: '已发货',
  CANCELLED: '已取消',
};

const pad = (n: number, w: number) => String(n).padStart(w, '0');
export const yymmdd = (d = new Date()) => `${pad(d.getFullYear() % 100, 2)}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}`;

/** 为订单在指定工厂生成生产单（每件一条，带条码） */
export async function createProduceItems(tx: Tx, orderId: number, factoryId: number) {
  const items = await tx.orderItem.findMany({ where: { orderId }, orderBy: { id: 'asc' } });
  let n = 0;
  const data: Prisma.ProduceItemCreateManyInput[] = [];
  for (const it of items) {
    for (let q = 0; q < it.quantity; q++) {
      n++;
      data.push({ barcode: `${yymmdd()}${pad(orderId, 6)}${pad(n, 2)}`, orderId, orderItemId: it.id, factoryId });
    }
  }
  await tx.produceItem.createMany({ data });
}

/**
 * 根据生产单状态重新计算订单状态（搁置、取消、待付款、待分派的订单不动）。
 * 全部（未取消的）生产单已发货 → 已发货；有进入计划的 → 生产中；否则 → 待排产。
 */
export async function recomputeOrderStatus(tx: Tx, orderId: number) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  if (!['PENDING_CONFIRM', 'IN_PRODUCTION', 'SHIPPED'].includes(order.status)) return order.status;
  const items = await tx.produceItem.findMany({ where: { orderId, status: { not: 'CANCELLED' } } });
  let status: OrderStatus = 'PENDING_CONFIRM';
  if (items.length && items.every((i) => i.status === 'SHIPPED')) status = 'SHIPPED';
  else if (items.some((i) => i.status === 'IN_PLAN' || i.status === 'SHIPPED')) status = 'IN_PRODUCTION';
  if (status !== order.status) {
    await tx.order.update({ where: { id: orderId }, data: { status, shippedAt: status === 'SHIPPED' ? new Date() : null } });
  }
  return status;
}

/** 计划里没有“生产中”的件了 → 自动移到已完成计划 */
export async function recomputePlan(tx: Tx, planId: number | null | undefined) {
  if (!planId) return;
  const pending = await tx.produceItem.count({ where: { planId, status: 'IN_PLAN' } });
  const total = await tx.produceItem.count({ where: { planId } });
  await tx.productionPlan.update({
    where: { id: planId },
    data: pending === 0 && total > 0 ? { completed: true, completedAt: new Date() } : { completed: false, completedAt: null },
  });
}
