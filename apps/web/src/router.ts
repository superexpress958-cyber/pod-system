import { createRouter, createWebHistory } from 'vue-router'
import { flattenMenus, useAuth } from './stores/auth'

/**
 * 已经做好的页面。其余菜单页面暂时显示“建设中”，按分期逐个补上。
 * 能不能进某个页面由后端返回的菜单决定（按账户类型 + 角色权限）。
 */
const pages: Record<string, () => Promise<any>> = {
  '/dashboard': () => import('./views/Dashboard.vue'),
  '/system/users': () => import('./views/system/Users.vue'),
  '/system/roles': () => import('./views/system/Roles.vue'),
  '/factories': () => import('./views/orgs/Factories.vue'),
  '/merchants': () => import('./views/orgs/Merchants.vue'),
  '/products/templates': () => import('./views/products/Templates.vue'),
  '/products/templates/edit/:id': () => import('./views/products/TemplateEdit.vue'),
  '/design/choose-product': () => import('./views/design/ChooseProduct.vue'),
  '/design/choose-product/:id': () => import('./views/design/ProductDetail.vue'),
  '/design/editor': () => import('./views/design/Designer.vue'),
  '/art/mine': () => import('./views/art/MyArt.vue'),
  '/art/shared': () => import('./views/art/SharedArt.vue'),
  '/my-products/list': () => import('./views/design/MyProducts.vue'),
  // 第三期：订单、生产、发货
  '/orders/fbm': () => import('./views/orders/Orders.vue'),
  '/system/shops': () => import('./views/orders/Shops.vue'),
  '/merchants/shops': () => import('./views/orders/Shops.vue'),
  '/system/bills': () => import('./views/finance/Transactions.vue'),
  '/merchants/transactions': () => import('./views/finance/Transactions.vue'),
  '/production/customer-orders': () => import('./views/orders/CustomerOrders.vue'),
  '/production/need-plan': () => import('./views/production/NeedPlan.vue'),
  '/production/items': () => import('./views/production/AllItems.vue'),
  '/production/processing': () => import('./views/production/Processing.vue'),
  '/production/completed': () => import('./views/production/Completed.vue'),
  '/shipping/scan': () => import('./views/shipping/ScanShip.vue'),
  '/shipping/scan-multi': () => import('./views/shipping/ScanMulti.vue'),
  '/shipping/replenish': () => import('./views/shipping/Replenish.vue'),
  // 库存台账
  '/ledger/entry': () => import('./views/ledger/Entry.vue'),
  '/ledger/stock': () => import('./views/ledger/Stock.vue'),
  '/ledger/settle': () => import('./views/ledger/Settle.vue'),
  '/ledger/log': () => import('./views/ledger/Log.vue'),
  '/ledger/setup': () => import('./views/ledger/Setup.vue'),
  // 员工计件
  '/piecework/claim': () => import('./views/piecework/Claim.vue'),
  '/piecework/stats': () => import('./views/piecework/Stats.vue'),
  '/piecework/processes': () => import('./views/piecework/Processes.vue'),
  '/warehouse/grids': () => import('./views/shipping/Grids.vue'),
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: () => import('./views/Login.vue'), meta: { public: true } },
    {
      path: '/',
      component: () => import('./layout/MainLayout.vue'),
      redirect: '/dashboard',
      children: [
        ...Object.entries(pages).map(([path, component]) => ({ path: path.slice(1), component })),
        { path: 'forbidden', component: () => import('./views/Forbidden.vue') },
        { path: ':pathMatch(.*)*', component: () => import('./views/ComingSoon.vue') },
      ],
    },
  ],
})

router.beforeEach(async (to) => {
  if (to.meta.public) return true
  const auth = useAuth()
  if (!auth.token) return { path: '/login', query: { redirect: to.fullPath } }
  if (!auth.profile) {
    try {
      await auth.loadProfile()
    } catch {
      return '/login'
    }
  }
  // 只能进入自己菜单里有的页面（及其子页面，例如 /products/templates/edit/1）
  const allowed = Object.keys(flattenMenus(auth.profile!.menus))
  const ok = allowed.some((p) => to.path === p || to.path.startsWith(p + '/'))
  if (to.path !== '/forbidden' && !ok) return '/forbidden'
  return true
})
