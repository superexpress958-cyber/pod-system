import { AccountType, Prisma } from '@prisma/client';

const perms = (...keys: string[]) => keys.flatMap((k) => [`${k}:view`, `${k}:manage`]);
/** 每个工厂自带的角色，之后可在「角色管理」里改名、改权限。能看「工种和工价」的人才看得到别人的工钱 */
export const FACTORY_ROLES = [
  // 排产、发货、计件、工价、库存都能管，但不能管账号和角色
  { name: '生产主管', permissions: [...perms('need-plan', 'processing', 'completed', 'produce-items', 'customer-orders', 'work-claim', 'work-stats', 'work-process', 'scan-ship', 'scan-multi', 'scan-replenish', 'grids', 'ledger-entry', 'ledger-stock', 'ledger-settle', 'ledger-log', 'ledger-setup')] },
  // 自己也能认领；能录库存；看所有员工件数，释放认领、撤销点错的完成；看不到工钱，不能改工价
  { name: '小组长', permissions: [...perms('work-claim', 'work-stats'), 'processing:view', 'produce-items:view', ...perms('ledger-entry'), 'ledger-stock:view', 'ledger-log:view'] },
  // 看件数和工钱、定工价，不能动生产和认领
  { name: '财务', permissions: ['work-stats:view', ...perms('work-process', 'ledger-settle'), 'ledger-stock:view', 'ledger-log:view'] },
  // 录库存、盘点、作废录错的流水、维护客户和 SKU；看不到客户欠款
  { name: '仓管员', permissions: perms('ledger-entry', 'ledger-stock', 'ledger-log', 'ledger-setup') },
  // 只有自己的认领、历史和工钱
  { name: '计件员工', permissions: perms('work-claim') },
].map((r) => ({ ...r, accountType: AccountType.FACTORY }));

/**
 * 件被撤出计划或作废时，把它从“未完成”的认领里拿掉；认领空了就删除。
 * 已经确认完成的计件不受影响。
 */
export async function dropPendingClaims(tx: Prisma.TransactionClient, produceItemIds: number[]) {
  const rows = await tx.workClaimItem.findMany({ where: { produceItemId: { in: produceItemIds }, claim: { status: 'PENDING' } } });
  if (!rows.length) return;
  await tx.workClaimItem.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await syncPending(tx, [...new Set(rows.map((r) => r.claimId))]);
}

/** 按实际剩余的件重算未完成认领的数量，空的删除 */
export async function syncPending(tx: Prisma.TransactionClient, claimIds: number[]) {
  for (const id of claimIds) {
    const quantity = await tx.workClaimItem.count({ where: { claimId: id } });
    if (quantity) await tx.workClaim.updateMany({ where: { id, status: 'PENDING' }, data: { quantity } });
    else await tx.workClaim.deleteMany({ where: { id, status: 'PENDING' } });
  }
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 服务器时区的日期 YYYY-MM-DD */
export const dayOf = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
