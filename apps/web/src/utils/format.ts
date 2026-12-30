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

/** 工价说明，例如 “$0.5/件；满 1000 件后，超出部分 $0.6/件” */
export function priceText(rule?: { basePrice: number; tiers: { over: number; add: number }[] } | null) {
  if (!rule) return '还没设工价'
  const n = (x: number) => '$' + Number(x.toFixed(4))
  return [`${n(rule.basePrice)}/件`, ...rule.tiers.map((t) => `满 ${t.over} 件后，超出部分 ${n(rule.basePrice + t.add)}/件`)].join('；')
}
/** 本地日期 YYYY-MM-DD */
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** 工钱和库存台账用的金额（$，和原来的库存台账一致） */
export const dollar = (v: any) => (v == null ? '—' : (v < 0 ? '-' : '') + '$' + Math.abs(Number(v)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
