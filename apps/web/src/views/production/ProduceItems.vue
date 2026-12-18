<script setup lang="ts">
/**
 * 生产件列表（工厂）
 * mode=need-plan：待生产排程，勾选后新建计划或加入已有计划
 * mode=all：生产订单，全部状态，可移出计划、补打标签
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { PRODUCE_STATUS, dueInfo, fmtTime } from '../../utils/format'
import { printLabels } from '../../utils/print'
import OrderDetail from '../orders/OrderDetail.vue'

const props = defineProps<{ mode: 'need-plan' | 'all' }>()
const auth = useAuth()
const canPlan = computed(() => auth.can('need-plan:manage'))
const canUnplan = computed(() => auth.can('produce-items:manage'))
const q = reactive({ status: props.mode === 'need-plan' ? 'NEED_PLAN' : '', keyword: '', overdue: '', onHold: props.mode === 'need-plan' ? 'false' : '', replenish: '', page: 1, pageSize: 100 })
const rows = ref<any[]>([])
const total = ref(0)
const counts = ref<Record<string, number>>({})
const selected = ref<any[]>([])
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const params = Object.fromEntries(Object.entries(q).filter(([, v]) => v !== ''))
    const r: any = await api.get('/production/items', { params })
    rows.value = r.items
    total.value = r.total
    counts.value = r.counts
  } finally {
    loading.value = false
  }
}
onMounted(load)
function setTab(s: string) { q.status = s; q.page = 1; load() }
const allCount = computed(() => Object.values(counts.value).reduce((a, b) => a + b, 0))
const needSel = () => { if (!selected.value.length) { ElMessage.warning('请先勾选'); return false } return true }

// 排产
const planDlg = ref({ visible: false, mode: 'new', name: '', planId: undefined as number | undefined })
const openPlans = ref<any[]>([])
async function openPlanDlg() {
  if (!needSel()) return
  const r: any = await api.get('/production/plans', { params: { completed: 'false' } })
  openPlans.value = r.items
  const d = new Date()
  planDlg.value = { visible: true, mode: 'new', name: `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}点`, planId: undefined }
}
async function doPlan() {
  const itemIds = selected.value.map((r) => r.id)
  const p = planDlg.value
  if (p.mode === 'new') {
    if (!p.name) return ElMessage.warning('请填写计划名称')
    const plan: any = await api.post('/production/plans', { name: p.name, itemIds })
    ElMessage.success(`已创建生产计划 ${plan.batchNo}，共 ${itemIds.length} 件`)
  } else {
    if (!p.planId) return ElMessage.warning('请选择计划')
    await api.post(`/production/plans/${p.planId}/add`, { itemIds })
    ElMessage.success(`已加入计划，共 ${itemIds.length} 件`)
  }
  planDlg.value.visible = false
  load()
}
async function unplan() {
  if (!needSel()) return
  const ids = selected.value.filter((r) => r.status === 'IN_PLAN').map((r) => r.id)
  if (!ids.length) return ElMessage.warning('勾选的件里没有在计划中的')
  await ElMessageBox.confirm(`把 ${ids.length} 件移出生产计划，回到待排产？`, '移出计划', { type: 'warning' })
  await api.post('/production/items/unplan', { ids })
  ElMessage.success('已移出')
  load()
}
const detailId = ref<number | null>(null)
</script>

<template>
  <div class="page">
    <div class="card">
      <div v-if="mode === 'all'" class="tabs">
        <el-check-tag :checked="q.status === ''" @change="setTab('')">全部 {{ allCount }}</el-check-tag>
        <el-check-tag v-for="(v, k) in PRODUCE_STATUS" :key="k" :checked="q.status === k" @change="setTab(k)">{{ v.label }} {{ counts[k] ?? 0 }}</el-check-tag>
      </div>
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="条码 / 订单号 / 平台单号，多个用空格" clearable style="width: 300px" @keyup.enter="q.page = 1; load()" />
        <el-select v-model="q.overdue" placeholder="截止时间" clearable style="width: 120px"><el-option label="已逾期" value="true" /><el-option label="未逾期" value="false" /></el-select>
        <el-select v-model="q.onHold" placeholder="搁置" clearable style="width: 110px"><el-option label="正常" value="false" /><el-option label="搁置中" value="true" /></el-select>
        <el-checkbox v-model="q.replenish" true-value="true" false-value="">只看补货</el-checkbox>
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
      </div>
      <div class="toolbar">
        <el-button v-if="mode === 'need-plan' && canPlan" type="success" @click="openPlanDlg">排产（{{ selected.length }} 件）</el-button>
        <el-button v-if="mode === 'all' && canUnplan" @click="unplan">移出计划</el-button>
        <el-button v-if="mode === 'all'" @click="needSel() && printLabels(selected)">打印标签</el-button>
        <span class="muted">按截止时间排序，越急越靠前</span>
      </div>
      <el-table :data="rows" v-loading="loading" border @selection-change="(s: any[]) => (selected = s)">
        <el-table-column type="selection" width="44" />
        <el-table-column label="图" width="70"><template #default="{ row }"><el-image v-if="row.orderItem.previewUrl" :src="row.orderItem.previewUrl" style="width: 50px; height: 50px" fit="contain" /></template></el-table-column>
        <el-table-column label="条码" width="180">
          <template #default="{ row }">{{ row.barcode }} <el-tag v-if="row.isReplenish" size="small" type="danger">补</el-tag><el-tag v-if="row.onHold" size="small" type="warning">搁置</el-tag></template>
        </el-table-column>
        <el-table-column label="产品" min-width="200"><template #default="{ row }">{{ row.orderItem.productName }}<div class="muted">{{ row.orderItem.colorName }} / {{ row.orderItem.sizeName }} · {{ row.orderItem.sku }}</div></template></el-table-column>
        <el-table-column label="订单" width="180"><template #default="{ row }"><el-link type="primary" @click="detailId = row.order.id">{{ row.order.orderNo }}</el-link><div class="muted">{{ row.order.merchant?.name }} · {{ row.order.country }}</div></template></el-table-column>
        <el-table-column v-if="mode === 'all'" label="状态" width="90"><template #default="{ row }"><el-tag size="small" :type="PRODUCE_STATUS[row.status]?.type">{{ PRODUCE_STATUS[row.status]?.label }}</el-tag></template></el-table-column>
        <el-table-column v-if="mode === 'all'" label="生产计划" width="160"><template #default="{ row }">{{ row.plan ? row.plan.name : '—' }}<div v-if="row.plan" class="muted">{{ row.plan.batchNo }}</div></template></el-table-column>
        <el-table-column label="付款 / 截止" width="180">
          <template #default="{ row }"><div class="muted">{{ fmtTime(row.order.paidAt) }}</div><el-tag size="small" :type="dueInfo(row.order.dueAt, ['SHIPPED','CANCELLED'].includes(row.status)).type">{{ dueInfo(row.order.dueAt, ['SHIPPED','CANCELLED'].includes(row.status)).text }}</el-tag></template>
        </el-table-column>
      </el-table>
      <el-pagination style="margin-top: 12px" layout="total, sizes, prev, pager, next" :total="total" v-model:current-page="q.page" v-model:page-size="q.pageSize" :page-sizes="[50, 100, 200, 500]" @current-change="load" @size-change="load" />
    </div>

    <el-dialog v-model="planDlg.visible" title="排产" width="440px">
      <p>把勾选的 {{ selected.length }} 件放进生产计划：</p>
      <el-radio-group v-model="planDlg.mode" style="margin-bottom: 12px">
        <el-radio value="new">新建计划</el-radio>
        <el-radio value="add" :disabled="!openPlans.length">加入生产中的计划</el-radio>
      </el-radio-group>
      <el-input v-if="planDlg.mode === 'new'" v-model="planDlg.name" placeholder="计划名称" />
      <el-select v-else v-model="planDlg.planId" placeholder="选择计划" style="width: 100%"><el-option v-for="p in openPlans" :key="p.id" :label="`${p.name}（${p.batchNo}，${p.pending} 件待发）`" :value="p.id" /></el-select>
      <template #footer><el-button @click="planDlg.visible = false">取消</el-button><el-button type="primary" @click="doPlan">确定</el-button></template>
    </el-dialog>
    <OrderDetail :id="detailId" @close="detailId = null" />
  </div>
</template>

<style scoped>
.tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.muted { color: #909399; font-size: 12px; }
</style>
