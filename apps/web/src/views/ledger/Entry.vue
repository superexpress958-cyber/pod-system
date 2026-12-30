<script setup lang="ts">
/** 库存录入：调货 / 入库 / 出库 / 盘点 / 付款 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { dollar } from '../../utils/format'
import { ENTRY_TYPE, swatch, useLedger } from './shared'

const auth = useAuth()
const canStock = computed(() => auth.can('ledger-entry:manage'))
const canPay = computed(() => auth.can('ledger-settle:manage'))
const types = computed(() => Object.keys(ENTRY_TYPE).filter((t) => (t === 'PAY' ? canPay.value : canStock.value)))
const { clients, active, loaded, load, styles, colorsOf, sizesOf, find, qty } = useLedger()

const f = reactive({ type: 'TRANSFER', clientId: undefined as number | undefined, fromId: undefined as number | undefined, toId: undefined as number | undefined, style: '', color: '', note: '', amount: undefined as number | undefined })
const counts = ref<Record<number, number | undefined>>({})
const two = computed(() => f.type === 'TRANSFER' || f.type === 'PAY')
const sizes = computed(() => (f.style && f.color ? sizesOf(f.style).map((s) => find(f.style, f.color, s)).filter((s) => !!s) : []))
const holder = computed(() => (f.type === 'TRANSFER' ? f.fromId : f.clientId))
const nameOf = (id?: number) => clients.value.find((c) => c.id === id)?.name ?? ''
function pickStyle(s: string) { f.style = s; f.color = colorsOf(s)[0] ?? '' }
watch(() => f.type, () => { counts.value = {}; if (f.type === 'PAY') loadPairs() })
watch(() => [f.style, f.clientId, f.fromId], () => { if (f.type === 'ADJUST') counts.value = {} })

// 每个颜色填的数量都保留，可以一次提交多个颜色
const filled = computed(() => Object.entries(counts.value).filter(([, v]) => v != null && (f.type === 'ADJUST' || v > 0)).map(([id, v]) => ({ sku: active.value.find((s) => s.id === +id)!, qty: v! })).filter((l) => l.sku))
const totalQty = computed(() => filled.value.reduce((n, l) => n + (f.type === 'ADJUST' ? l.qty - qty(f.clientId, l.sku.id) : l.qty), 0))
const totalAmt = computed(() => filled.value.reduce((n, l) => n + l.qty * l.sku.price, 0))
const colorCount = (c: string) => filled.value.filter((l) => l.sku.style === f.style && l.sku.color === c).length
const summary = computed(() => {
  const m = new Map<string, string[]>()
  for (const l of filled.value) m.set(`${l.sku.style} ${l.sku.color}`, [...(m.get(`${l.sku.style} ${l.sku.color}`) ?? []), `${l.sku.size}×${l.qty}`])
  return [...m].map(([k, v]) => `${k}：${v.join('  ')}`)
})

const pairs = ref<any[]>([])
async function loadPairs() { pairs.value = ((await api.get('/ledger/settle')) as any).pairs }
const debt = computed(() => {
  const p = pairs.value.find((x) => (x.a.id === f.fromId && x.b.id === f.toId) || (x.a.id === f.toId && x.b.id === f.fromId))
  if (!p || f.fromId === f.toId) return ''
  const n = p.a.id === f.fromId ? p.net : -p.net
  return n > 0 ? `当前 ${nameOf(f.fromId)} 欠 ${nameOf(f.toId)} ${dollar(n)}` : n < 0 ? `当前是 ${nameOf(f.toId)} 欠 ${nameOf(f.fromId)} ${dollar(-n)}` : '两边目前已结清'
})

const saving = ref(false)
async function submit() {
  if (two.value && f.fromId === f.toId) return ElMessage.warning('要选两个不同的客户')
  if (f.type === 'PAY' ? !f.amount : !filled.value.length) return ElMessage.warning(f.type === 'PAY' ? '请填写付款金额' : '请至少填一个尺码的数量')
  saving.value = true
  try {
    await api.post('/ledger/entries', {
      type: f.type, note: f.note,
      ...(two.value ? { fromId: f.fromId, toId: f.toId } : { clientId: f.clientId }),
      ...(f.type === 'PAY' ? { amount: f.amount } : { lines: filled.value.map((l) => ({ skuId: l.sku.id, qty: l.qty })) }),
    })
    ElMessage.success(`已录入：${ENTRY_TYPE[f.type].label}`)
    counts.value = {}
    f.note = ''
    f.amount = undefined
    if (f.type === 'PAY') loadPairs()
  } finally {
    saving.value = false
    load()
  }
}

onMounted(async () => {
  await load()
  const [a, b] = clients.value
  f.clientId = f.fromId = a?.id
  f.toId = b?.id
  if (styles.value[0]) pickStyle(styles.value[0])
  if (!types.value.includes(f.type)) f.type = types.value[0] ?? 'IN'
})
</script>

<template>
  <div class="page ledger">
    <div class="card" v-loading="!loaded">
      <el-empty v-if="loaded && (!clients.length || !active.length)" description="还没有客户或 SKU，先到「客户和 SKU」里添加" />
      <p v-else-if="loaded && !types.length" class="muted">你目前只能查看，不能录入。</p>
      <template v-else-if="loaded">
        <el-radio-group v-model="f.type" size="large"><el-radio-button v-for="t in types" :key="t" :value="t">{{ ENTRY_TYPE[t].label }}</el-radio-button></el-radio-group>

        <div class="row">
          <template v-if="two">
            <label>{{ f.type === 'PAY' ? '付款方' : '从（出货客户）' }}<el-select v-model="f.fromId" size="large"><el-option v-for="c in clients" :key="c.id" :label="c.name" :value="c.id" /></el-select></label>
            <label>{{ f.type === 'PAY' ? '收款方' : '到（收货客户）' }}<el-select v-model="f.toId" size="large"><el-option v-for="c in clients" :key="c.id" :label="c.name" :value="c.id" /></el-select></label>
          </template>
          <label v-else>客户库存<el-select v-model="f.clientId" size="large"><el-option v-for="c in clients" :key="c.id" :label="c.name" :value="c.id" /></el-select></label>
        </div>

        <template v-if="f.type === 'PAY'">
          <p class="muted">{{ debt }}</p>
          <div class="row"><label>金额 $<el-input-number v-model="f.amount" size="large" :min="0.01" :precision="2" :controls="false" style="width: 100%" /></label></div>
        </template>
        <template v-else>
          <div class="label">款式</div>
          <div class="chips"><el-button v-for="s in styles" :key="s" size="large" :type="s === f.style ? 'primary' : 'default'" @click="pickStyle(s)">{{ s }}</el-button></div>
          <div class="label">颜色</div>
          <div class="chips"><el-button v-for="c in colorsOf(f.style)" :key="c" size="large" :type="c === f.color ? 'primary' : 'default'" @click="f.color = c"><span class="sw" :style="{ background: swatch(c) }" />{{ c }}{{ colorCount(c) ? '（已填）' : '' }}</el-button></div>
          <div class="label">{{ f.type === 'ADJUST' ? '实盘数量（只填盘过的尺码）' : '数量' }}</div>
          <div class="sizes">
            <div v-for="s in sizes" :key="s.id" class="bin">
              <b>{{ s.size }}</b>
              <el-input-number v-model="counts[s.id]" :min="0" :precision="0" :controls="false" :aria-label="`${s.color} ${s.size} 数量`" />
              <span class="muted">{{ f.type === 'ADJUST' ? '账面' : f.type === 'TRANSFER' ? nameOf(f.fromId) + ' 有' : '现有' }} <span :class="{ neg: qty(holder, s.id) < 0 }">{{ qty(holder, s.id) }}</span></span>
            </div>
          </div>
        </template>

        <div class="row"><label>备注<el-input v-model="f.note" size="large" maxlength="200" placeholder="可选，例如订单号" /></label></div>
        <div class="foot">
          <div>
            <template v-if="f.type !== 'PAY' && filled.length">
              {{ f.type === 'ADJUST' ? '盘点差异' : '合计' }} <b>{{ f.type === 'ADJUST' && totalQty > 0 ? '+' : '' }}{{ totalQty }}</b> 件<template v-if="f.type === 'TRANSFER'"> · 应结 <b>{{ dollar(totalAmt) }}</b></template>
              <div v-for="s in summary" :key="s" class="muted">{{ s }}</div>
            </template>
            <span v-else-if="f.type !== 'PAY'" class="muted">还没填数量</span>
          </div>
          <el-button type="primary" size="large" :loading="saving" @click="submit">提交{{ ENTRY_TYPE[f.type].label }}</el-button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ledger { max-width: 960px; margin: 0 auto; }
.row { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 14px; }
.row label { flex: 1 1 200px; display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: #606266; }
.label { margin: 16px 0 6px; font-weight: 600; font-size: 14px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chips .el-button { margin: 0; }
.sw { display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 1px solid #dcdfe6; margin-right: 6px; }
.sizes { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
.bin { border: 1px solid #ebeef5; border-radius: 8px; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.bin .el-input-number { width: 100%; }
.foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-top: 1px dashed #dcdfe6; margin-top: 16px; padding-top: 14px; }
.foot b { font-size: 20px; }
.muted { color: #909399; font-size: 12px; }
.neg { color: #f56c6c; }
</style>
