<script setup lang="ts">
/** 计件统计（管理）：每个员工每个工种的件数和工钱；可释放没人做的认领、撤销点错的完成 */
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { fmtTime, dollar, ymd } from '../../utils/format'

const auth = useAuth()
const canManage = computed(() => auth.can('work-stats:manage'))
const range = ref<[string, string]>([ymd(), ymd()])
const d = ref<any>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    d.value = await api.get('/piecework/stats', { params: { from: range.value[0], to: range.value[1] } })
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(range, load)
const sumOf = (pid: number) => d.value.workers.reduce((n: number, w: any) => n + (w.byProcess[pid] ?? 0), 0)
const name = (c: any) => c.user.nickname || c.user.username

async function release(c: any) {
  await ElMessageBox.confirm(`把 ${name(c)} 认领的 ${c.colorName} ${c.sizeName} ${c.process.name} ${c.quantity} 件放回去，让别人认领？`, '释放认领', { type: 'warning' })
  await api.post(`/piecework/stats/claims/${c.id}/release`)
  ElMessage.success('已释放')
  load()
}
async function reopen(c: any) {
  await ElMessageBox.confirm(`把 ${name(c)} 的这 ${c.quantity} 件改回“未完成”？会从当天件数和工钱里扣掉。`, '撤销完成', { type: 'warning' })
  await api.post(`/piecework/stats/claims/${c.id}/reopen`)
  ElMessage.success('已改回未完成')
  load()
}
</script>

<template>
  <div class="page">
    <div class="card" v-loading="loading">
      <div class="toolbar">
        <el-date-picker v-model="range" type="daterange" value-format="YYYY-MM-DD" :clearable="false" unlink-panels style="max-width: 280px" />
        <el-button @click="range = [ymd(), ymd()]">今天</el-button>
        <el-button @click="load">刷新</el-button>
      </div>
      <template v-if="d">
        <el-table :data="d.workers" border empty-text="这段时间没有计件">
          <el-table-column prop="name" label="员工" min-width="110" />
          <el-table-column v-for="p in d.processes" :key="p.id" :label="p.name" min-width="90">
            <template #default="{ row }">{{ row.byProcess[p.id] ?? 0 }}</template>
          </el-table-column>
          <el-table-column prop="total" label="合计件数" min-width="90" />
          <el-table-column v-if="d.showWage" label="工钱" min-width="120">
            <template #default="{ row }"><b>{{ dollar(row.wage) }}</b><div v-if="row.unpriced" class="warn">有工种没设工价</div></template>
          </el-table-column>
          <el-table-column prop="pending" label="现在未完成" min-width="100" />
        </el-table>
        <p v-if="d.workers.length" class="muted">
          全部合计：<span v-for="p in d.processes" :key="p.id">{{ p.name }} {{ sumOf(p.id) }} 件　</span><template v-if="d.showWage">工钱 {{ dollar(d.workers.reduce((n: number, w: any) => n + w.wage, 0)) }}</template>
        </p>

        <h4>未完成的认领（{{ d.pending.length }}）</h4>
        <el-table :data="d.pending" border size="small" empty-text="没有未完成的认领">
          <el-table-column label="员工" min-width="90"><template #default="{ row }">{{ name(row) }}</template></el-table-column>
          <el-table-column label="活" min-width="200"><template #default="{ row }">{{ row.colorName }} {{ row.sizeName }} · {{ row.process.name }}<div class="muted">{{ row.productName }} · {{ row.planName }}</div></template></el-table-column>
          <el-table-column prop="quantity" label="件数" width="70" />
          <el-table-column label="认领时间" width="160"><template #default="{ row }">{{ fmtTime(row.claimedAt) }}</template></el-table-column>
          <el-table-column v-if="canManage" label="操作" width="80"><template #default="{ row }"><el-button link type="danger" @click="release(row)">释放</el-button></template></el-table-column>
        </el-table>

        <h4>完成明细（{{ d.done.length }}）</h4>
        <el-table :data="d.done" border size="small" max-height="480" empty-text="没有完成记录">
          <el-table-column label="员工" min-width="90"><template #default="{ row }">{{ name(row) }}</template></el-table-column>
          <el-table-column label="活" min-width="200"><template #default="{ row }">{{ row.colorName }} {{ row.sizeName }} · {{ row.process.name }}<div class="muted">{{ row.productName }} · {{ row.planName }}</div></template></el-table-column>
          <el-table-column prop="quantity" label="件数" width="70" />
          <el-table-column label="完成时间" width="160"><template #default="{ row }">{{ fmtTime(row.doneAt) }}</template></el-table-column>
          <el-table-column v-if="canManage" label="操作" width="80"><template #default="{ row }"><el-button link @click="reopen(row)">撤销</el-button></template></el-table-column>
        </el-table>
      </template>
    </div>
  </div>
</template>

<style scoped>
.muted { color: #909399; font-size: 12px; }
.warn { color: #e6a23c; font-size: 12px; }
h4 { margin: 20px 0 8px; }
</style>
