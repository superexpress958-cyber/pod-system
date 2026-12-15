import { defineStore } from 'pinia'
import { api, TOKEN_KEY, type Profile } from '../api'

export const useAuth = defineStore('auth', {
  state: () => ({ token: localStorage.getItem(TOKEN_KEY) || '', profile: null as Profile | null }),
  getters: {
    /** 页面按钮权限判断，例如 can('users:manage') */
    can: (s) => (perm: string) => !!s.profile?.permissions.includes(perm),
  },
  actions: {
    async login(username: string, password: string) {
      const r: any = await api.post('/auth/login', { username, password })
      this.token = r.token
      localStorage.setItem(TOKEN_KEY, r.token)
      await this.loadProfile()
    },
    async loadProfile() {
      this.profile = await api.get('/auth/me')
    },
    logout() {
      this.token = ''
      this.profile = null
      localStorage.removeItem(TOKEN_KEY)
    },
  },
})

/** 把菜单树展开成 path -> 标题 的表，用于路由守卫和面包屑 */
export function flattenMenus(menus: Profile['menus'], out: Record<string, string> = {}) {
  for (const m of menus) {
    if (m.path) out[m.path] = m.title
    if (m.children) flattenMenus(m.children, out)
  }
  return out
}
