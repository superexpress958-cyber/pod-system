<script setup lang="ts">
/** 结算：客户之间因调货产生的欠款，付款抵扣 */
import { onMounted, reactive, ref } from 'vue'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { dollar } from '../../utils/format'
import EntryList from './EntryList.vue'

const auth = useAuth()
const pairs = ref<any[]>([])
const loaded = ref(false)
onMounted(async () => {
  pairs.value = ((await api.get('/ledger/settle')) as any).pairs
  loaded.value = true
})
const debtor = (p: any) => (p.net > 0 ? p.a : p.b)
const creditor = (p: any) => (p.net > 0 ? p.b : p.a)
const canPay = auth.can('ledger-settle:manage')
const pay = reactive({ visible: false, p: null as any, amount: undefined as number | undefined, note: '', saving: false })
function openPay(p: any) { Object.assign(pay, { visible: true, p, amount: Math.abs(p.net), note: '', saving: false }) }
async function savePay() {
  if (!pay.amount) return
  pay.saving = true
  try {
    await api.post('/ledger/entries', { type: 'PAY', fromId: debtor(pay.p).id, toId: creditor(pay.p).id, amount: pay.amount, note: pay.note })
    pay.visible = false
    pairs.value = ((await api.get('/ledger/settle')) as any).pairs
  } finally {
    pay.saving = false
  }
}
const hist = reactive({ visible: false, title: '', rows: [] as any[] })
async function openHist(p: any) {
  const r: any = await api.get('/ledger/entries', { params: { pair: `${p.a.id}-${p.b.id}`, pageSize: 100 } })
  Object.assign(hist, { visible: true, title: `${p.a.name} 和 ${p.b.name} 的往来`, rows: r.items })
}
</script>

<template>
  <div class="page">
    <div class="card" v-loading="!loaded">
      <p class="muted">调货按录入时的 SKU 单价折算，收货方欠出货方。付款会抵扣。</p>
      <el-empty v-if="loaded && !pairs.length" description="至少要有两个客户才会产生结算" />
      <div v-for="p in pairs" :key="`${p.a.id}-${p.b.id}`" class="pair">
        <div v-if="p.net"><b>{{ debtor(p).name }}</b> 欠 <b>{{ creditor(p).name }}</b> <span class="big">{{ dollar(Math.abs(p.net)) }}</span></div>
        <div v-else><b>{{ p.a.name }}</b> 和 <b>{{ p.b.name }}</b> <span class="muted">已结清</span></div>
        <div>
          <el-button v-if="p.count" @click="openHist(p)">{{ p.count }} 条往来</el-button>
          <el-button v-if="p.net && canPay" type="primary" @click="openPay(p)">记付款</el-button>
        </div>
      </div>
    </div>
    <el-dialog v-model="pay.visible" title="记付款" width="min(420px, 94vw)">
      <template v-if="pay.p">
        <p>{{ debtor(pay.p).name }} 付给 {{ creditor(pay.p).name }}</p>
        <el-form label-width="60px">
          <el-form-item label="金额 $"><el-input-number v-model="pay.amount" :min="0.01" :precision="2" :controls="false" /></el-form-item>
          <el-form-item label="备注"><el-input v-model="pay.note" maxlength="200" placeholder="例如 11月对账" /></el-form-item>
        </el-form>
      </template>
      <template #footer><el-button @click="pay.visible = false">取消</el-button><el-button type="primary" :loading="pay.saving" @click="savePay">记录付款</el-button></template>
    </el-dialog>
    <el-dialog v-model="hist.visible" :title="hist.title" width="min(640px, 94vw)"><EntryList :rows="hist.rows" /></el-dialog>
  </div>
</template>

<style scoped>
.pair { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px 0; border-bottom: 1px solid #ebeef5; }
.big { font-size: 20px; font-weight: 600; margin-left: 6px; }
.muted { color: #909399; font-size: 13px; }
</style>
