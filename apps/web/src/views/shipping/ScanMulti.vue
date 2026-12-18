<script setup lang="ts">
/** 多品扫码发货（播种墙）：每扫一件放进分配的格口，集齐后自动发货并打印面单 */
import { nextTick, onMounted, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { beep, printShippingLabel } from '../../utils/print'

const code = ref('')
const autoPrint = ref(true)
const busy = ref(false)
const grid = ref<any[]>([])
const msg = ref<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)
const active = ref('')
const input = ref<any>()
const focus = () => nextTick(() => input.value?.focus())
const loadGrid = async () => (grid.value = await api.get('/production/ship/grid'))
onMounted(() => { loadGrid(); focus() })

const cols = () => Math.max(...grid.value.map((s) => +s.code.split('-')[1]), 1)

async function scan() {
  const c = code.value.trim()
  if (!c || busy.value) return
  busy.value = true
  try {
    const r: any = await api.post('/production/ship/multi-scan', { code: c })
    active.value = r.slot
    if (r.shipped) {
      msg.value = { type: 'success', text: `格口 ${r.slot}：${r.order.orderNo} 已集齐 ${r.total} 件，已发货，请取出打包` }
      if (autoPrint.value) printShippingLabel(r.order)
    } else {
      msg.value = { type: 'info', text: `放入格口 ${r.slot}（${r.order.orderNo}，已扫 ${r.scanned}/${r.total}）` }
    }
    beep(true)
  } catch (e: any) {
    const m = e.response?.data?.message
    msg.value = { type: 'error', text: Array.isArray(m) ? m.join('；') : m || '扫描失败' }
    beep(false)
  } finally {
    code.value = ''
    busy.value = false
    loadGrid()
    focus()
  }
}
async function clear(s: any) {
  if (!s.orderId) return
  await ElMessageBox.confirm(`清空格口 ${s.code}（${s.orderNo}）？已扫的件需要重新扫。`, '清空格口', { type: 'warning' })
  await api.post(`/production/ship/grid/${s.code}/clear`)
  loadGrid()
  focus()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input ref="input" v-model="code" size="large" placeholder="扫生产条码后回车" style="width: 420px" @keyup.enter="scan" />
        <el-checkbox v-model="autoPrint">集齐后自动打印面单</el-checkbox>
      </div>
      <el-alert v-if="msg" :type="msg.type" :title="msg.text" show-icon :closable="false" style="margin-bottom: 12px" />
      <div class="grid" :style="{ gridTemplateColumns: `repeat(${cols()}, minmax(70px, 1fr))` }">
        <div v-for="s in grid" :key="s.code" class="slot" :class="{ used: s.orderId, active: s.code === active }" @dblclick="clear(s)">
          <div class="code">{{ s.code }}</div>
          <template v-if="s.orderId">
            <div class="cnt">{{ s.scanned }}/{{ s.total }}</div>
            <div class="no">{{ s.orderNo }}</div>
          </template>
        </div>
      </div>
      <div class="muted" style="margin-top: 8px">双击有订单的格口可以清空。格口数量在「仓储管理 → 发货网格」设置。</div>
    </div>
  </div>
</template>

<style scoped>
.grid { display: grid; gap: 6px; }
.slot { border: 1px solid #dcdfe6; border-radius: 4px; padding: 6px; min-height: 62px; background: #fafafa; cursor: default; }
.slot.used { background: #ecf5ff; border-color: #a0cfff; }
.slot.active { background: #f0f9eb; border-color: #67c23a; box-shadow: 0 0 0 2px #67c23a; }
.code { font-size: 12px; color: #909399; }
.cnt { font-size: 18px; font-weight: 600; }
.no { font-size: 11px; color: #606266; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.muted { color: #909399; font-size: 12px; }
</style>
