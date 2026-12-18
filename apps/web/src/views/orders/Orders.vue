<script setup lang="ts">
/**
 * 订单列表（三端共用）
 * 商户：/orders/fbm  新建、付款、取消、搁置
 * 平台：/orders/fbm  查看全部、分配工厂、搁置、取消
 * 工厂：/production/customer-orders  查看分给自己的订单、搁置
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { ORDER_STATUS, dueInfo, fmtTime, money } from '../../utils/format'
import OrderCreate from './OrderCreate.vue'
import OrderDetail from './OrderDetail.vue'

const auth = useAuth()
const type = auth.profile!.accountType
const isM = type === 'MERCHANT', isP = type === 'PLATFORM', isF = type === 'FACTORY'
const canManage = computed(() => auth.can('fbm:manage'))
const canHold = computed(() => auth.can('fbm:manage') || auth.can('customer-orders:manage'))

const tabs = computed(() => {
  const all = ['PENDING_PAYMENT', 'PENDING_ASSIGN', 'PENDING_CONFIRM', 'IN_PRODUCTION', 'ON_HOLD', 'SHIPPED', 'CANCELLED']
  return isF ? all.filter((s) => !['PENDING_PAYMENT', 'PENDING_ASSIGN'].includes(s)) : all
})
const q = reactive({ status: '', keyword: '', platform: '', merchantId: undefined as any, factoryId: undefined as any, overdue: '', from: '', to: '', page: 1, pageSize: 20 })
const dates = ref<[string, string] | null>(null)
const rows = ref<any[]>([])
const total = ref(0)
const counts = ref<Record<string, number>>({})
const loading = ref(false)
const selected = ref<any[]>([])
const platforms = ref<string[]>([])
const merchants = ref<any[]>([])
const factories = ref<any[]>([])

async function load() {
  loading.value = true
  try {
    q.from = dates.value?.[0] ?? ''
    q.to = dates.value?.[1] ?? ''
    const params: any = Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v != null))
    const r: any = await api.get('/orders', { params })
    rows.value = r.items
    total.value = r.total
    counts.value = r.counts
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  load()
  if (!isF) platforms.value = await api.get('/shops/platforms')
  if (isP) [merchants.value, factories.value] = (await Promise.all([api.get('/merchants'), api.get('/factories')])) as any
})
const allCount = computed(() => Object.values(counts.value).reduce((a, b) => a + b, 0))
function setTab(s: string) { q.status = s; q.page = 1; load() }

const ids = () => selected.value.map((r) => r.id)
function needSel() { if (!selected.value.length) { ElMessage.warning('请先勾选订单'); return false } return true }

async function pay(list = ids()) {
  const os = rows.value.filter((r) => list.includes(r.id) && r.status === 'PENDING_PAYMENT')
  if (!os.length) return ElMessage.warning('勾选的订单里没有待付款的')
  const sum = os.reduce((s, o) => s + Number(o.amount), 0)
  await ElMessageBox.confirm(`用账户余额支付 ${os.length} 个订单，共 ${money(sum)}？`, '付款', { type: 'warning' })
  const r: any = await api.post('/orders/pay', { ids: os.map((o) => o.id) })
  ElMessage.success(`已付款 ${r.count} 单，扣款 ${money(r.total)}`)
  load()
}
async function cancel(list = ids()) {
  await ElMessageBox.confirm(`取消 ${list.length} 个订单？已付款的会退回余额，已在生产的不能取消。`, '取消订单', { type: 'warning' })
  const r: any = await api.post('/orders/cancel', { ids: list })
  ElMessage.success(`已取消 ${r.count} 单` + (r.skipped?.length ? `，${r.skipped.length} 单已在生产，没有取消` : ''))
  load()
}
async function hold(hold: boolean, list = ids()) {
  const r: any = await api.post('/orders/hold', { ids: list, hold })
  ElMessage.success(`${hold ? '已搁置' : '已恢复'} ${r.count} 单`)
  load()
}

const assignVisible = ref(false)
const assignFactory = ref<number>()
async function doAssign() {
  if (!assignFactory.value) return ElMessage.warning('请选择工厂')
  const r: any = await api.post('/orders/assign', { ids: ids(), factoryId: assignFactory.value })
  ElMessage.success(`已分配 ${r.count} 单` + (r.skipped?.length ? `，${r.skipped.length} 单已在生产，没改` : ''))
  assignVisible.value = false
  load()
}

const createVisible = ref(false)
const detailId = ref<number | null>(null)
const done = (s: string) => ['SHIPPED', 'CANCELLED'].includes(s)
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="tabs">
        <el-check-tag :checked="q.status === ''" @change="setTab('')">全部 {{ allCount }}</el-check-tag>
        <el-check-tag v-for="s in tabs" :key="s" :checked="q.status === s" @change="setTab(s)">{{ ORDER_STATUS[s].label }} {{ counts[s] ?? 0 }}</el-check-tag>
      </div>
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="订单号 / 平台单号 / 运单号 / 条码 / 收件人，多个用空格" clearable style="width: 340px" @keyup.enter="q.page = 1; load()" />
        <el-select v-if="!isF" v-model="q.platform" placeholder="平台" clearable style="width: 110px"><el-option v-for="p in platforms" :key="p" :label="p" :value="p" /></el-select>
        <el-select v-if="isP" v-model="q.merchantId" placeholder="商户" clearable filterable style="width: 140px"><el-option v-for="m in merchants" :key="m.id" :label="m.name" :value="m.id" /></el-select>
        <el-select v-if="isP" v-model="q.factoryId" placeholder="工厂" clearable style="width: 130px"><el-option v-for="f in factories" :key="f.id" :label="f.name" :value="f.id" /></el-select>
        <el-select v-model="q.overdue" placeholder="截止时间" clearable style="width: 120px"><el-option label="已逾期" value="true" /><el-option label="24小时内到期" value="soon" /></el-select>
        <el-date-picker v-model="dates" type="daterange" value-format="YYYY-MM-DD" start-placeholder="下单开始" end-placeholder="结束" style="width: 240px" />
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
      </div>
      <div class="toolbar">
        <template v-if="isM && canManage">
          <el-button type="success" @click="createVisible = true">新建订单</el-button>
          <el-button type="primary" @click="needSel() && pay()">批量付款</el-button>
        </template>
        <el-button v-if="isP && canManage" type="primary" @click="needSel() && (assignVisible = true)">分配工厂</el-button>
        <template v-if="canHold">
          <el-button @click="needSel() && hold(true)">搁置</el-button>
          <el-button @click="needSel() && hold(false)">恢复</el-button>
        </template>
        <el-button v-if="!isF && canManage" type="danger" plain @click="needSel() && cancel()">取消订单</el-button>
      </div>

      <el-table :data="rows" v-loading="loading" border @selection-change="(s: any[]) => (selected = s)">
        <el-table-column type="selection" width="44" />
        <el-table-column label="订单" min-width="200">
          <template #default="{ row }">
            <el-link type="primary" @click="detailId = row.id">{{ row.orderNo }}</el-link>
            <div class="muted">{{ row.platform }}<span v-if="row.shop"> · {{ row.shop.name }}</span></div>
            <div v-if="row.externalNo" class="muted">平台单号 {{ row.externalNo }}</div>
            <div v-if="isP" class="muted">商户：{{ row.merchant?.name }}</div>
          </template>
        </el-table-column>
        <el-table-column label="商品" min-width="260">
          <template #default="{ row }">
            <div v-for="it in row.items" :key="it.id" class="item">
              <el-image v-if="it.previewUrl" :src="it.previewUrl" style="width: 44px; height: 44px" fit="contain" />
              <div><div>{{ it.productName }} × {{ it.quantity }}</div><div class="muted">{{ it.colorName }} / {{ it.sizeName }} · {{ it.sku }}</div></div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="收件人" width="150"><template #default="{ row }">{{ row.recipient }}<div class="muted">{{ row.city }}, {{ row.country }}</div></template></el-table-column>
        <el-table-column v-if="!isF" label="金额" width="90"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
        <el-table-column v-if="!isM" label="工厂" width="110"><template #default="{ row }">{{ row.factory?.name || '—' }}</template></el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag :type="ORDER_STATUS[row.status]?.type">{{ ORDER_STATUS[row.status]?.label }}</el-tag>
            <div v-if="row.trackingNo" class="muted">{{ row.trackingNo }}</div>
          </template>
        </el-table-column>
        <el-table-column label="时间 / 截止" width="210">
          <template #default="{ row }">
            <div class="muted">下单 {{ fmtTime(row.createdAt) }}</div>
            <div v-if="row.paidAt" class="muted">付款 {{ fmtTime(row.paidAt) }}</div>
            <div v-if="row.shippedAt" class="muted">发货 {{ fmtTime(row.shippedAt) }}</div>
            <el-tag v-if="row.dueAt && !done(row.status)" size="small" :type="dueInfo(row.dueAt).type">{{ dueInfo(row.dueAt).text }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="detailId = row.id">详情</el-button>
            <el-button v-if="isM && canManage && row.status === 'PENDING_PAYMENT'" link type="success" @click="pay([row.id])">付款</el-button>
            <el-button v-if="!isF && canManage && ['PENDING_PAYMENT','PENDING_ASSIGN','PENDING_CONFIRM','ON_HOLD'].includes(row.status)" link type="danger" @click="cancel([row.id])">取消</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination style="margin-top: 12px" layout="total, sizes, prev, pager, next" :total="total" v-model:current-page="q.page" v-model:page-size="q.pageSize" :page-sizes="[20, 50, 100]" @current-change="load" @size-change="load" />
    </div>

    <OrderCreate :visible="createVisible" @close="createVisible = false" @saved="createVisible = false; load()" />
    <OrderDetail :id="detailId" @close="detailId = null" />

    <el-dialog v-model="assignVisible" title="分配工厂" width="400px">
      <p>给勾选的 {{ selected.length }} 个订单分配工厂（已在生产的不会改）：</p>
      <el-select v-model="assignFactory" placeholder="选择工厂" style="width: 100%"><el-option v-for="f in factories.filter((x) => x.enabled)" :key="f.id" :label="f.name" :value="f.id" /></el-select>
      <template #footer><el-button @click="assignVisible = false">取消</el-button><el-button type="primary" @click="doAssign">确定</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.toolbar { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.item { display: flex; gap: 8px; align-items: center; margin: 2px 0; }
.muted { color: #909399; font-size: 12px; }
</style>
