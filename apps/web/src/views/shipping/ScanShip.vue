<script setup lang="ts">
/** 单品扫码发货：扫生产条码（或订单号）→ 发货 → 自动打印面单 */
import { nextTick, onMounted, ref } from 'vue'
import { api } from '../../api'
import { fmtTime } from '../../utils/format'
import { beep, printShippingLabel } from '../../utils/print'

const code = ref('')
const trackingNo = ref('')
const autoPrint = ref(true)
const busy = ref(false)
const last = ref<any>(null)
const error = ref('')
const history = ref<any[]>([])
const input = ref<any>()
const focus = () => nextTick(() => input.value?.focus())
onMounted(focus)

async function scan() {
  const c = code.value.trim()
  if (!c || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const o: any = await api.post('/production/ship/scan', { code: c, trackingNo: trackingNo.value.trim() || undefined })
    last.value = o
    history.value.unshift({ code: c, orderNo: o.orderNo, time: new Date().toISOString(), ok: true })
    beep(true)
    if (autoPrint.value) printShippingLabel(o)
    trackingNo.value = ''
  } catch (e: any) {
    const m = e.response?.data?.message
    error.value = Array.isArray(m) ? m.join('；') : m || '发货失败'
    history.value.unshift({ code: c, msg: error.value, time: new Date().toISOString(), ok: false })
    beep(false)
  } finally {
    code.value = ''
    busy.value = false
    focus()
  }
}
</script>

<template>
  <div class="page">
    <div class="card">
      <el-form label-width="90px" @submit.prevent>
        <el-form-item label="生产条码"><el-input ref="input" v-model="code" size="large" placeholder="用扫码枪扫标签上的条码，或输入订单号后回车" @keyup.enter="scan" style="max-width: 460px" /></el-form-item>
        <el-form-item label="运单号"><el-input v-model="trackingNo" placeholder="可选：先扫运单号再扫条码" style="max-width: 460px" /></el-form-item>
        <el-form-item><el-checkbox v-model="autoPrint">发货后自动打印面单</el-checkbox></el-form-item>
      </el-form>
      <el-alert v-if="error" type="error" :title="error" show-icon :closable="false" />
      <el-result v-else-if="last" icon="success" :title="`已发货：${last.orderNo}`" :sub-title="`${last.recipient} · ${last.city}, ${last.country}`">
        <template #extra><el-button @click="printShippingLabel(last)">重打面单</el-button></template>
      </el-result>
      <div class="muted" style="margin-top: 8px">只处理一单一件的订单；一单多件请到「多品扫码发货」。</div>
    </div>
    <div class="card" style="margin-top: 12px">
      <h4 style="margin: 0 0 8px">本次扫描记录</h4>
      <el-table :data="history" border size="small" max-height="360">
        <el-table-column label="时间" width="170"><template #default="{ row }">{{ fmtTime(row.time) }}</template></el-table-column>
        <el-table-column prop="code" label="条码" width="200" />
        <el-table-column label="结果"><template #default="{ row }"><span :style="{ color: row.ok ? '#67c23a' : '#f56c6c' }">{{ row.ok ? '已发货 ' + row.orderNo : row.msg }}</span></template></el-table-column>
      </el-table>
    </div>
  </div>
</template>

<style scoped>.muted { color: #909399; font-size: 12px; }</style>
