import axios from 'axios'
import { ElMessage } from 'element-plus'

export const TOKEN_KEY = 'pod_token'

export const api = axios.create({ baseURL: '/api' })

api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem(TOKEN_KEY)
  if (t) cfg.headers.Authorization = `Bearer ${t}`
  return cfg
})

api.interceptors.response.use(
  (r) => r.data,
  (err) => {
    const status = err.response?.status
    const msg = err.response?.data?.message
    ElMessage.error(Array.isArray(msg) ? msg.join('；') : msg || '请求失败')
    if (status === 401 && location.pathname !== '/login') {
      localStorage.removeItem(TOKEN_KEY)
      location.href = '/login'
    }
    return Promise.reject(err)
  },
)

export type AccountType = 'PLATFORM' | 'FACTORY' | 'MERCHANT'
export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = { PLATFORM: '平台', FACTORY: '工厂', MERCHANT: '商户' }

export interface MenuItem { key: string; title: string; path?: string; children?: MenuItem[] }
export interface Profile {
  id: number
  username: string
  nickname?: string
  accountType: AccountType
  orgName: string
  roles: string[]
  permissions: string[]
  menus: MenuItem[]
}
