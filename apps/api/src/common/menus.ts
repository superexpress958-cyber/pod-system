import { AccountType } from '@prisma/client';

/**
 * 全站唯一的菜单定义。一个网站按账户类型显示不同菜单：
 * - accountTypes：哪些账户类型能看到这个菜单
 * - 每个页面有两个权限码：<key>:view（能看到页面）和 <key>:manage（能增删改），在角色里勾选
 * 前端拿到过滤后的菜单动态生成侧边栏。
 */
export interface MenuItem {
  key: string;
  title: string;
  path?: string;
  accountTypes?: AccountType[];
  children?: MenuItem[];
}

const viewPerm = (it: MenuItem) => `${it.key}:view`;
const managePerm = (it: MenuItem) => `${it.key}:manage`;

const P = AccountType.PLATFORM;
const F = AccountType.FACTORY;
const M = AccountType.MERCHANT;

export const MENUS: MenuItem[] = [
  { key: 'dashboard', title: '控制台', path: '/dashboard', accountTypes: [P, F, M] },

  // ---- 商户：选品与设计 ----
  {
    key: 'design', title: '选品/设计', accountTypes: [M],
    children: [
      { key: 'choose-product', title: '选品', path: '/design/choose-product' },
      { key: 'designer', title: '设计器', path: '/design/editor' },
      { key: 'batch-design', title: '批量设计', path: '/design/batch' },
      { key: 'cost-calc', title: '成本计算器', path: '/design/cost-calc' },
    ],
  },
  {
    key: 'art', title: '素材管理', accountTypes: [M],
    children: [
      { key: 'my-art', title: '我的素材', path: '/art/mine' },
      { key: 'shared-art', title: '共享素材库', path: '/art/shared' },
    ],
  },
  {
    key: 'my-products', title: '成品管理', accountTypes: [M],
    children: [
      { key: 'my-product', title: '我的产品', path: '/my-products/list' },
      { key: 'sku-link', title: '产品关联', path: '/my-products/sku-link' },
      { key: 'design-record', title: '设计记录', path: '/my-products/design-records' },
    ],
  },
  {
    key: 'listing', title: '刊登管理', accountTypes: [M],
    children: [
      { key: 'price', title: '产品售价管理', path: '/listing/prices' },
      { key: 'sku-rule', title: '产品SKU模板', path: '/listing/sku-rules' },
      { key: 'title-rule', title: '产品标题模板', path: '/listing/title-rules' },
      { key: 'export-tpl', title: '成品导出模板', path: '/listing/export-templates' },
      { key: 'export-record', title: '产品汇出记录', path: '/listing/export-records' },
      { key: 'barcode', title: 'UPC/EAN管理', path: '/listing/barcodes' },
      { key: 'keywords', title: '自定义关键词', path: '/listing/keywords' },
    ],
  },

  // ---- 订单（平台 + 商户） ----
  {
    key: 'orders', title: '订单管理', accountTypes: [P, M],
    children: [
      { key: 'fbm', title: '普通订单', path: '/orders/fbm' },
      { key: 'fba', title: 'FBA订单', path: '/orders/fba' },
      { key: 'after-sale', title: '售后工单', path: '/orders/after-sale' },
    ],
  },

  // ---- 工厂：生产 ----
  {
    key: 'production', title: '生产管理', accountTypes: [F],
    children: [
      { key: 'need-plan', title: '待生产排程', path: '/production/need-plan' },
      { key: 'processing', title: '生产中计划', path: '/production/processing' },
      { key: 'completed', title: '已完成计划', path: '/production/completed' },
      { key: 'produce-items', title: '生产订单', path: '/production/items' },
      { key: 'customer-orders', title: '客户订单', path: '/production/customer-orders' },
    ],
  },
  {
    key: 'piecework', title: '员工计件', accountTypes: [F],
    children: [
      { key: 'work-claim', title: '认领干活', path: '/piecework/claim' },
      { key: 'work-stats', title: '计件统计', path: '/piecework/stats' },
      { key: 'work-process', title: '工种和工价', path: '/piecework/processes' },
    ],
  },
  {
    key: 'shipping', title: '扫码发货', accountTypes: [F],
    children: [
      { key: 'scan-ship', title: '单品扫码发货', path: '/shipping/scan' },
      { key: 'scan-multi', title: '多品扫码发货', path: '/shipping/scan-multi' },
      { key: 'scan-whole', title: '整单扫码发货', path: '/shipping/scan-whole' },
      { key: 'scan-replenish', title: '扫码补货', path: '/shipping/replenish' },
    ],
  },
  {
    key: 'ledger', title: '库存台账', accountTypes: [F],
    children: [
      { key: 'ledger-entry', title: '录入', path: '/ledger/entry' },
      { key: 'ledger-stock', title: '库存', path: '/ledger/stock' },
      { key: 'ledger-settle', title: '结算', path: '/ledger/settle' },
      { key: 'ledger-log', title: '流水', path: '/ledger/log' },
      { key: 'ledger-setup', title: '客户和 SKU', path: '/ledger/setup' },
    ],
  },
  {
    key: 'warehouse', title: '仓储管理', accountTypes: [F],
    children: [
      { key: 'stock-products', title: '仓库产品', path: '/warehouse/products' },
      { key: 'shelves', title: '货架管理', path: '/warehouse/shelves' },
      { key: 'grids', title: '发货网格', path: '/warehouse/grids' },
      { key: 'in-stock', title: '备货管理', path: '/warehouse/in-stock' },
      { key: 'out-stock', title: '出库管理', path: '/warehouse/out-stock' },
    ],
  },

  // ---- 产品（平台 + 工厂） ----
  {
    key: 'products', title: '产品管理', accountTypes: [P, F],
    children: [
      { key: 'templates', title: '产品模板', path: '/products/templates' },
      { key: 'product-design', title: '产品设计', path: '/products/designs', accountTypes: [P] },
      { key: 'product-link', title: '产品关联', path: '/products/sku-link', accountTypes: [P] },
    ],
  },

  // ---- 平台：商户与工厂 ----
  {
    key: 'merchants', title: '商户管理', accountTypes: [P],
    children: [
      { key: 'merchants', title: '商户管理', path: '/merchants' },
      { key: 'merchant-shops', title: '商户店铺', path: '/merchants/shops' },
      { key: 'merchant-tx', title: '商户交易单', path: '/merchants/transactions' },
    ],
  },
  { key: 'factories', title: '工厂管理', path: '/factories', accountTypes: [P] },

  // ---- 报表 ----
  {
    key: 'reports', title: '报表管理', accountTypes: [P, F, M],
    children: [
      { key: 'r-ship', title: '发货统计报表', path: '/reports/shipping', accountTypes: [P, F] },
      { key: 'r-order', title: '订单统计报表', path: '/reports/orders', accountTypes: [P, M] },
      { key: 'r-sales', title: '产品销量统计报表', path: '/reports/product-sales', accountTypes: [P, M] },
      { key: 'r-perf', title: '业绩统计报表', path: '/reports/performance', accountTypes: [P, M] },
      { key: 'r-tx', title: '交易记录报表', path: '/reports/transactions', accountTypes: [P, M] },
      { key: 'r-stock', title: '实时库存报表', path: '/reports/stock', accountTypes: [F] },
      { key: 'r-stock-alert', title: '警戒库存报表', path: '/reports/stock-alert', accountTypes: [F] },
    ],
  },

  // ---- 账户与系统（三端都有，数据按账户隔离） ----
  {
    key: 'system', title: '系统设置', accountTypes: [P, F, M],
    children: [
      { key: 'users', title: '用户管理', path: '/system/users' },
      { key: 'roles', title: '角色管理', path: '/system/roles' },
      { key: 'shops', title: '店铺管理', path: '/system/shops', accountTypes: [M] },
      { key: 'bills', title: '我的账单', path: '/system/bills', accountTypes: [M] },
      { key: 'customers', title: '客户管理', path: '/system/customers', accountTypes: [F] },
      { key: 'devices', title: '机器设备', path: '/system/devices', accountTypes: [F] },
      { key: 'payment', title: '支付设置', path: '/system/payment', accountTypes: [P] },
      { key: 'quota', title: '额度套餐', path: '/system/quota-packages', accountTypes: [P] },
      { key: 'notices', title: '通告', path: '/system/notices', accountTypes: [P] },
      { key: 'params', title: '参数配置', path: '/system/params', accountTypes: [P] },
    ],
  },
];

/** 某账户类型下全部可分配的权限码（用于角色编辑和管理员角色） */
export function permissionsFor(type: AccountType, items: MenuItem[] = MENUS, inherited?: AccountType[]): string[] {
  const out = new Set<string>();
  for (const it of items) {
    const types = it.accountTypes ?? inherited;
    if (types && !types.includes(type)) continue;
    if (it.children) permissionsFor(type, it.children, types).forEach((p) => out.add(p));
    else if (it.path && it.key !== 'dashboard') {
      out.add(viewPerm(it));
      out.add(managePerm(it));
    }
  }
  return [...out].sort();
}

/** 按账户类型和权限过滤菜单 */
export function menusFor(type: AccountType, perms: Set<string>, items: MenuItem[] = MENUS, inherited?: AccountType[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const it of items) {
    const types = it.accountTypes ?? inherited;
    if (types && !types.includes(type)) continue;
    if (it.children) {
      const children = menusFor(type, perms, it.children, types);
      if (children.length) out.push({ key: it.key, title: it.title, children });
    } else if (it.key === 'dashboard' || perms.has(viewPerm(it))) {
      out.push({ key: it.key, title: it.title, path: it.path });
    }
  }
  return out;
}

export interface PermNode {
  title: string;
  perm?: string;
  children?: PermNode[];
}

/** 角色编辑用的权限树：只含该账户类型能用的页面，每页有“查看”和（如有）“管理” */
export function permTreeFor(type: AccountType, items: MenuItem[] = MENUS, inherited?: AccountType[]): PermNode[] {
  const out: PermNode[] = [];
  for (const it of items) {
    const types = it.accountTypes ?? inherited;
    if (types && !types.includes(type)) continue;
    if (it.children) {
      const children = permTreeFor(type, it.children, types);
      if (children.length) out.push({ title: it.title, children });
    } else if (it.path && it.key !== 'dashboard') {
      out.push({ title: it.title, children: [{ title: '查看', perm: viewPerm(it) }, { title: '管理', perm: managePerm(it) }] });
    }
  }
  return out;
}
