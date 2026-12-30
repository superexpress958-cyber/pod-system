<script setup lang="ts">
/** 客户和 SKU：客户改名、批量生成 SKU、改单价、停用颜色 */
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { swatch, useLedger, type Client } from './shared'

const auth = useAuth()
const canManage = computed(() => auth.can('ledger-setup:manage'))
const { clients, active, loaded, load, styles, colorsOf, sizesOf, find } = useLedger()
onMounted(load)

const newClient = ref('')
async function addClient() {
  if (!newClient.value.trim()) return ElMessage.warning('请填客户名称')
  await api.post('/ledger/clients', { name: newClient.value })
  newClient.value = ''
  load()
}
async function rename(c: Client) {
  const { value } = await ElMessageBox.prompt('客户名称', '改名', { inputValue: c.name })
  if (!value?.trim() || value.trim() === c.name) return
  await api.put(`/ledger/clients/${c.id}`, { name: value })
  load()
}

const split = (s: string) => s.split(/[,，、\s]+/).filter(Boolean)
const g = reactive({ style: '', price: 0, colors: '黑, 白, 灰', sizes: 'S, M, L, XL, 2XL, 3XL', saving: false })
async function generate() {
  if (!g.style.trim() || !split(g.colors).length || !split(g.sizes).length) return ElMessage.warning('款式、颜色、尺码都要填')
  g.saving = true
  try {
    const r: any = await api.post('/ledger/skus/generate', { style: g.style, price: g.price ?? 0, colors: split(g.colors), sizes: split(g.sizes) })
    ElMessage.success(`新增 ${r.created} 个 SKU${r.restored ? `，恢复 ${r.restored} 个` : ''}`)
    g.style = ''
    load()
  } finally {
    g.saving = false
  }
}
async function setPrice(ids: number[], price: number | null | undefined) {
  if (price == null) return load()
  try {
    await api.put('/ledger/skus/price', { ids, price })
    ElMessage.success('单价已保存')
  } finally {
    load()
  }
}
async function stylePrice(st: string) {
  const { value } = await ElMessageBox.prompt(`${st} 所有颜色和尺码统一单价 $`, '整款统一价', { inputType: 'number', inputValidator: (v) => (v !== '' && v != null && +v >= 0) || '请填单价' })
  await setPrice(active.value.filter((s) => s.style === st).map((s) => s.id), Math.round(+value * 100) / 100)
}
async function archive(st: string, co: string) {
  await ElMessageBox.confirm(`停用 ${st} ${co}？以后录入和库存里不再显示，历史流水保留。重新生成同样的 SKU 可以恢复。`, '停用', { type: 'warning' })
  await api.post('/ledger/skus/archive', { ids: active.value.filter((s) => s.style === st && s.color === co).map((s) => s.id) })
  load()
}
</script>

<template>
  <div class="page" v-loading="!loaded">
    <div class="card">
      <h4>客户</h4>
      <div class="chips"><el-button v-for="c in clients" :key="c.id" :disabled="!canManage" @click="rename(c)">{{ c.name }}</el-button></div>
      <div v-if="canManage" class="toolbar" style="margin-top: 12px"><el-input v-model="newClient" maxlength="40" placeholder="新客户名称" style="width: 200px" @keyup.enter="addClient" /><el-button type="success" @click="addClient">添加</el-button><span class="muted">点客户名字可以改名</span></div>
    </div>
    <div v-if="canManage" class="card">
      <h4>批量生成 SKU</h4>
      <p class="muted">款式 × 颜色 × 尺码一次生成，已有的会跳过。颜色和尺码用逗号或空格分开。</p>
      <div class="grid">
        <label>款式<el-input v-model="g.style" maxlength="40" placeholder="例如 T恤 5000" /></label>
        <label>单价 $<el-input-number v-model="g.price" :min="0" :precision="2" :controls="false" style="width: 100%" /></label>
        <label>颜色<el-input v-model="g.colors" /></label>
        <label>尺码<el-input v-model="g.sizes" /></label>
      </div>
      <el-button type="primary" :loading="g.saving" @click="generate">生成</el-button>
    </div>
    <div v-for="st in styles" :key="st" class="card">
      <h4>{{ st }} 单价 <el-button v-if="canManage" size="small" @click="stylePrice(st)">整款统一价</el-button></h4>
      <div class="scroll">
        <table>
          <thead><tr><th>颜色</th><th v-for="s in sizesOf(st)" :key="s">{{ s }}</th><th></th></tr></thead>
          <tbody>
            <tr v-for="c in colorsOf(st)" :key="c">
              <td><span class="sw" :style="{ background: swatch(c) }" />{{ c }}</td>
              <td v-for="s in sizesOf(st)" :key="s"><el-input-number v-if="find(st, c, s)" :model-value="find(st, c, s)!.price" :min="0" :precision="2" :controls="false" :disabled="!canManage" size="small" style="width: 74px" @change="(v: number | undefined) => setPrice([find(st, c, s)!.id], v)" /></td>
              <td><el-button v-if="canManage" link type="danger" @click="archive(st, c)">停用</el-button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p class="muted">调货结算按这里的单价折算。改价只影响以后的流水。</p>
  </div>
</template>

<style scoped>
.card { margin-bottom: 12px; }
h4 { margin: 0 0 10px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chips .el-button { margin: 0; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 12px; }
.grid label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: #606266; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; font-size: 14px; }
th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid #ebeef5; white-space: nowrap; }
th { color: #909399; font-weight: 500; }
.sw { display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 1px solid #dcdfe6; margin-right: 6px; }
.muted { color: #909399; font-size: 12px; }
</style>
