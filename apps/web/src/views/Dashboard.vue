<script setup lang="ts">
/** 控制台：按账户类型显示不同指标，点卡片跳到对应列表 */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { useAuth } from '../stores/auth'
import { money } from '../utils/format'

const auth = useAuth()
const router = useRouter()
const type = auth.profile!.accountType
const d = ref<any>(null)
onMounted(async () => (d.value = await api.get('/dashboard')))

const orderPath = type === 'FACTORY' ? '/production/customer-orders' : '/orders/fbm'
const cards = computed(() => {
  if (!d.value) return []
  const x = d.value
  const common = [
    { label: '待确认（已付款未排产）', value: x.pendingConfirm, to: orderPath },
    { label: '生产中', value: x.inProduction, to: orderPath },
    { label: '24 小时内到期', value: x.dueSoon, to: orderPath, warn: x.dueSoon > 0 },
    { label: '已逾期', value: x.overdue, to: orderPath, danger: x.overdue > 0 },
    { label: '搁置中', value: x.onHold, to: orderPath },
  ]
  if (type === 'MERCHANT')
    return [{ label: '账户余额', value: money(x.balance), to: '/system/bills' }, { label: '待付款', value: x.pendingPayment, to: orderPath, warn: x.pendingPayment > 0 }, ...common, { label: '店铺数量', value: x.shops, to: '/system/shops' }]
  if (type === 'FACTORY')
    return [{ label: '待排产件数', value: x.needPlan, to: '/production/need-plan', warn: x.needPlan > 0 }, ...common]
  return [{ label: '待付款', value: x.pendingPayment, to: orderPath }, { label: '待分配工厂', value: x.pendingAssign, to: orderPath, warn: x.pendingAssign > 0 }, ...common, { label: '商户 / 店铺', value: `${x.merchants} / ${x.shops}`, to: '/merchants' }]
})
const periods = computed(() => d.value ? [
  { label: '今日', ...d.value.todayPaid, shipped: d.value.shippedToday },
  { label: '昨日', ...d.value.yesterdayPaid, shipped: d.value.shippedYesterday },
  { label: '近 7 天', ...d.value.weekPaid, shipped: d.value.trend.reduce((s: number, t: any) => s + t.shipped, 0) },
] : [])
</script>

<template>
  <div class="page" v-loading="!d">
    <el-row :gutter="12">
      <el-col v-for="c in cards" :key="c.label" :xs="12" :sm="8" :md="6">
        <div class="card stat" @click="router.push(c.to)">
          <div class="label">{{ c.label }}</div>
          <div class="value" :class="{ warn: c.warn, danger: c.danger }">{{ c.value }}</div>
        </div>
      </el-col>
    </el-row>
    <el-row :gutter="12">
      <el-col v-for="p in periods" :key="p.label" :xs="24" :sm="8">
        <div class="card stat">
          <div class="label">{{ p.label }}{{ type === 'FACTORY' ? '接单' : '营业额' }}</div>
          <div class="value">{{ type === 'FACTORY' ? p.pieces + ' 件' : money(p.amount) }}</div>
          <div class="sub">{{ p.orders }} 单 · {{ p.pieces }} 件 · 发货 {{ p.shipped }} 件</div>
        </div>
      </el-col>
    </el-row>
    <div v-if="d" class="card">
      <h4 style="margin: 0 0 8px">近 7 天</h4>
      <el-table :data="d.trend" border size="small">
        <el-table-column prop="date" label="日期" />
        <el-table-column prop="orders" label="付款订单" />
        <el-table-column prop="pieces" label="件数" />
        <el-table-column v-if="type !== 'FACTORY'" label="金额"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
        <el-table-column prop="shipped" label="发货件数" />
      </el-table>
    </div>
  </div>
</template>

<style scoped>
.stat { margin-bottom: 12px; cursor: pointer; }
.label { color: #909399; font-size: 13px; }
.value { font-size: 26px; font-weight: 600; margin-top: 6px; }
.value.warn { color: #e6a23c; }
.value.danger { color: #f56c6c; }
.sub { color: #909399; font-size: 12px; margin-top: 4px; }
</style>
