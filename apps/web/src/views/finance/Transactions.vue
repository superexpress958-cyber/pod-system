<script setup lang="ts">
/** 交易流水：商户在 /system/bills 看自己的账单；平台在 /merchants/transactions 看全部商户 */
import { onMounted, reactive, ref } from 'vue'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { TX_TYPE, fmtTime, money } from '../../utils/format'

const auth = useAuth()
const isP = auth.profile!.accountType === 'PLATFORM'
const q = reactive({ type: '', merchantId: undefined as any, page: 1, pageSize: 20 })
const dates = ref<[string, string] | null>(null)
const rows = ref<any[]>([])
const total = ref(0)
const balance = ref<any>(null)
const merchants = ref<any[]>([])
async function load() {
  const params: any = { ...q, from: dates.value?.[0], to: dates.value?.[1] }
  for (const k of Object.keys(params)) if (params[k] === '' || params[k] == null) delete params[k]
  const r: any = await api.get('/transactions', { params })
  rows.value = r.items
  total.value = r.total
  balance.value = r.balance
}
onMounted(async () => {
  load()
  if (isP) merchants.value = await api.get('/merchants')
})
</script>

<template>
  <div class="page">
    <div v-if="!isP" class="card balance">
      <div class="muted">账户余额</div>
      <div class="num">{{ money(balance) }}</div>
      <div class="muted">充值请联系平台。订单付款会从余额里扣，取消订单会退回。</div>
    </div>
    <div class="card">
      <div class="toolbar">
        <el-select v-model="q.type" placeholder="类型" clearable style="width: 120px"><el-option v-for="(l, k) in TX_TYPE" :key="k" :label="l" :value="k" /></el-select>
        <el-select v-if="isP" v-model="q.merchantId" placeholder="商户" clearable filterable style="width: 150px"><el-option v-for="m in merchants" :key="m.id" :label="m.name" :value="m.id" /></el-select>
        <el-date-picker v-model="dates" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始" end-placeholder="结束" style="width: 240px" />
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
      </div>
      <el-table :data="rows" border>
        <el-table-column label="时间" width="170"><template #default="{ row }">{{ fmtTime(row.createdAt) }}</template></el-table-column>
        <el-table-column v-if="isP" label="商户"><template #default="{ row }">{{ row.merchant?.name }}</template></el-table-column>
        <el-table-column label="类型" width="100"><template #default="{ row }">{{ TX_TYPE[row.type] }}</template></el-table-column>
        <el-table-column label="金额" width="110"><template #default="{ row }"><span :style="{ color: Number(row.amount) >= 0 ? '#67c23a' : '#f56c6c' }">{{ Number(row.amount) >= 0 ? '+' : '' }}{{ Number(row.amount).toFixed(2) }}</span></template></el-table-column>
        <el-table-column label="余额" width="110"><template #default="{ row }">{{ money(row.balanceAfter) }}</template></el-table-column>
        <el-table-column prop="remark" label="备注" />
      </el-table>
      <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>
  </div>
</template>

<style scoped>
.balance { margin-bottom: 12px; }
.num { font-size: 28px; font-weight: 600; margin: 4px 0; }
.muted { color: #909399; font-size: 12px; }
</style>
