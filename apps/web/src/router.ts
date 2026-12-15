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
  // 只能进入自己菜单里有的页面
  const allowed = flattenMenus(auth.profile!.menus)
  if (to.path !== '/forbidden' && !allowed[to.path]) return '/forbidden'
  return true
})
