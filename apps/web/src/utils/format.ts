/** 订单、生产相关的公用显示工具 */
export const ORDER_STATUS: Record<string, { label: string; type: '' | 'success' | 'warning' | 'danger' | 'info' | 'primary' }> = {
  PENDING_PAYMENT: { label: '待付款', type: 'warning' },
  PENDING_ASSIGN: { label: '待分配工厂', type: 'warning' },
  PENDING_CONFIRM: { label: '待确认', type: 'primary' },
  IN_PRODUCTION: { label: '生产中', type: 'primary' },
  ON_HOLD: { label: '搁置中', type: 'danger' },
  SHIPPED: { label: '已发货', type: 'success' },
  CANCELLED: { label: '已取消', type: 'info' },
}
export const PRODUCE_STATUS: Record<string, { label: string; type: '' | 'success' | 'warning' | 'danger' | 'info' | 'primary' }> = {
  NEED_PLAN: { label: '待排产', type: 'warning' },
  IN_PLAN: { label: '生产中', type: 'primary' },
  SHIPPED: { label: '已发货', type: 'success' },
  CANCELLED: { label: '已取消', type: 'info' },
}
export const TX_TYPE: Record<string, string> = { RECHARGE: '充值', PAYMENT: '订单付款', REFUND: '取消退款', ADJUST: '人工调整' }

export const fmtTime = (t?: string | null) => (t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : '—')
export const money = (v: any) => (v == null ? '—' : '¥' + Number(v).toFixed(2))

/** 距离截止时间：返回文字和颜色 */
export function dueInfo(due?: string | null, done = false) {
  if (!due || done) return { text: due ? fmtTime(due) : '—', type: 'info' as const }
  const h = (new Date(due).getTime() - Date.now()) / 3600e3
  if (h < 0) return { text: `已逾期 ${Math.ceil(-h)} 小时`, type: 'danger' as const }
  if (h < 24) return { text: `剩 ${Math.floor(h)} 小时`, type: 'warning' as const }
  return { text: `剩 ${Math.floor(h / 24)} 天 ${Math.floor(h % 24)} 小时`, type: 'success' as const }
}
