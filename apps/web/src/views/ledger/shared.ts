import { computed, ref } from 'vue'
import { api } from '../../api'

export interface Client { id: number; name: string }
export interface Sku { id: number; style: string; color: string; size: string; price: number; archived: boolean }
export const ENTRY_TYPE: Record<string, { label: string; tag: 'primary' | 'success' | 'warning' | 'danger' | 'info' }> = {
  TRANSFER: { label: '调货', tag: 'primary' },
  IN: { label: '入库', tag: 'success' },
  OUT: { label: '出库', tag: 'danger' },
  ADJUST: { label: '盘点', tag: 'info' },
  PAY: { label: '付款', tag: 'warning' },
}
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL']
const rank = (s: string) => { const i = SIZES.indexOf(s.toUpperCase()); return i < 0 ? 99 : i }
export const bySize = (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b)
const SWATCH: [string, string][] = [['深灰', '#4B5563'], ['浅灰', '#D1D5DB'], ['麻灰', '#B8B4AD'], ['藏青', '#1E2A4A'], ['海军', '#1E2A4A'], ['黑', '#16171A'], ['白', '#FFFFFF'], ['灰', '#9CA3AF'], ['红', '#B91C1C'], ['米', '#E8DCC4'], ['卡其', '#B59A6A'], ['绿', '#2F6B3A'], ['蓝', '#2D5FA8'], ['粉', '#F0B6C4']]
export const swatch = (c: string) => SWATCH.find(([k]) => c.includes(k))?.[1] ?? 'transparent'

/** 客户、SKU、每个客户的库存 */
export function useLedger() {
  const clients = ref<Client[]>([])
  const skus = ref<Sku[]>([])
  const stock = ref(new Map<string, number>())
  const loaded = ref(false)
  async function load() {
    const r: any = await api.get('/ledger/base')
    clients.value = r.clients
    skus.value = r.skus
    stock.value = new Map(r.stock.map((s: any) => [`${s.clientId}-${s.skuId}`, s.qty]))
    loaded.value = true
  }
  const active = computed(() => skus.value.filter((s) => !s.archived))
  const styles = computed(() => [...new Set(active.value.map((s) => s.style))].sort((a, b) => a.localeCompare(b, 'zh')))
  const colorsOf = (st: string) => [...new Set(active.value.filter((s) => s.style === st).map((s) => s.color))]
  const sizesOf = (st: string) => [...new Set(active.value.filter((s) => s.style === st).map((s) => s.size))].sort(bySize)
  const find = (st: string, co: string, sz: string) => active.value.find((s) => s.style === st && s.color === co && s.size === sz)
  const qty = (clientId: number | undefined, skuId: number) => stock.value.get(`${clientId}-${skuId}`) ?? 0
  return { clients, skus, active, loaded, load, styles, colorsOf, sizesOf, find, qty }
}

/** 一条流水的明细文字：T恤 黑 · S×5 M×3 */
export function linesText(e: any): string[] {
  const g = new Map<string, any[]>()
  for (const l of e.lines) {
    const k = `${l.sku.style} ${l.sku.color}`
    g.set(k, [...(g.get(k) ?? []), l])
  }
  return [...g].map(([k, ls]) => `${k} · ` + ls.sort((a, b) => bySize(a.sku.size, b.sku.size)).map((l) => `${l.sku.size}×${e.type === 'ADJUST' && l.qty > 0 ? '+' : ''}${l.qty}`).join('  '))
}
export const partyText = (e: any) => (e.from ? `${e.from.name} → ${e.to.name}` : e.client?.name ?? '')
