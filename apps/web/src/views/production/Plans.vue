<script setup lang="ts">
/** 生产计划（工厂）：生产中 / 已完成。打印标签、拣货单、下载生产稿 */
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { PRODUCE_STATUS, dueInfo, fmtTime } from '../../utils/format'
import { printLabels, printPickList } from '../../utils/print'

const props = defineProps<{ completed: boolean }>()
const auth = useAuth()
const canManage = computed(() => auth.can(props.completed ? 'completed:manage' : 'processing:manage'))
const q = reactive({ keyword: '', page: 1, pageSize: 20 })
const rows = ref<any[]>([])
const total = ref(0)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/production/plans', { params: { ...q, completed: String(props.completed) } })
    rows.value = r.items
    total.value = r.total
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function fetchItems(p: any) {
  const r: any = await api.get(`/production/plans/${p.id}/items`)
  return r.items as any[]
}
async function labels(p: any) {
  const items = (await fetchItems(p)).filter((i) => i.status === 'IN_PLAN')
  if (!items.length) return ElMessage.info('这个计划没有待生产的件')
  printLabels(items, p.name)
}
async function pick(p: any) { printPickList(p, await fetchItems(p)) }
const downloading = ref(0)
async function zip(p: any) {
  downloading.value = p.id
  try {
    const blob: any = await api.get(`/production/plans/${p.id}/zip`, { responseType: 'blob', timeout: 600000 })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${p.batchNo}.zip`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  } finally {
    downloading.value = 0
  }
}
async function rename(p: any) {
  const { value } = await ElMessageBox.prompt('新的计划名称', '重命名', { inputValue: p.name })
  if (!value) return
  await api.put(`/production/plans/${p.id}`, { name: value })
  load()
}
async function remove(p: any) {
  await ElMessageBox.confirm(`删除计划「${p.name}」？里面的件会回到待排产。`, '删除计划', { type: 'warning' })
  await api.delete(`/production/plans/${p.id}`)
  ElMessage.success('已删除')
  load()
}

const detail = ref<{ visible: boolean; plan: any; items: any[] }>({ visible: false, plan: null, items: [] })
async function view(p: any) { detail.value = { visible: true, plan: p, items: await fetchItems(p) } }
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="计划名称 / 批次号" clearable style="width: 220px" @keyup.enter="q.page = 1; load()" />
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
      </div>
      <el-empty v-if="!loading && !rows.length" :description="completed ? '还没有完成的计划' : '没有生产中的计划，到「待生产排程」勾选后排产'" />
      <el-row :gutter="12" v-loading="loading">
        <el-col v-for="p in rows" :key="p.id" :xs="24" :sm="12" :lg="8">
          <div class="plan">
            <div class="head"><b>{{ p.name }}</b><span class="muted">{{ p.batchNo }}</span></div>
            <el-progress :percentage="p.total ? Math.round(((p.shipped + p.cancelled) / p.total) * 100) : 0" :status="p.completed ? 'success' : undefined" />
            <div class="nums">
              <span>共 <b>{{ p.total }}</b> 件</span><span>待发 <b>{{ p.pending }}</b></span><span>已发 <b>{{ p.shipped }}</b></span><span v-if="p.cancelled">取消 {{ p.cancelled }}</span>
            </div>
            <div class="muted">创建 {{ fmtTime(p.createdAt) }}<span v-if="p.completedAt">　完成 {{ fmtTime(p.completedAt) }}</span></div>
            <div v-if="!completed && p.earliestDue" style="margin-top: 4px"><el-tag size="small" :type="dueInfo(p.earliestDue).type">最急：{{ dueInfo(p.earliestDue).text }}</el-tag></div>
            <div class="ops">
              <el-button size="small" @click="view(p)">明细</el-button>
              <el-button v-if="!completed" size="small" type="primary" @click="labels(p)">打印标签</el-button>
              <el-button v-if="!completed" size="small" @click="pick(p)">拣货单</el-button>
              <el-button size="small" :loading="downloading === p.id" @click="zip(p)">下载生产稿</el-button>
              <el-button v-if="canManage" size="small" link @click="rename(p)">重命名</el-button>
              <el-button v-if="canManage && !completed && !p.shipped" size="small" link type="danger" @click="remove(p)">删除</el-button>
            </div>
          </div>
        </el-col>
      </el-row>
      <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>

    <el-dialog v-model="detail.visible" :title="detail.plan ? `${detail.plan.name}（${detail.plan.batchNo}）` : ''" width="900px">
      <el-table :data="detail.items" border size="small" max-height="560">
        <el-table-column label="图" width="64"><template #default="{ row }"><el-image v-if="row.orderItem.previewUrl" :src="row.orderItem.previewUrl" style="width: 44px; height: 44px" fit="contain" /></template></el-table-column>
        <el-table-column prop="barcode" label="条码" width="170" />
        <el-table-column label="SKU / 产品" min-width="200"><template #default="{ row }">{{ row.orderItem.sku }}<div class="muted">{{ row.orderItem.productName }} {{ row.orderItem.colorName }}/{{ row.orderItem.sizeName }}</div></template></el-table-column>
        <el-table-column label="订单" width="150"><template #default="{ row }">{{ row.order.orderNo }}</template></el-table-column>
        <el-table-column label="状态" width="90"><template #default="{ row }"><el-tag size="small" :type="PRODUCE_STATUS[row.status]?.type">{{ PRODUCE_STATUS[row.status]?.label }}</el-tag></template></el-table-column>
        <el-table-column label="生产稿" width="110"><template #default="{ row }"><div v-for="d in (row.orderItem.designs || [])" :key="d.surfaceName"><a v-if="d.printFileUrl" :href="d.printFileUrl" target="_blank">{{ d.surfaceName }}</a></div></template></el-table-column>
      </el-table>
      <template #footer>
        <el-button v-if="!completed" @click="printLabels(detail.items.filter((i) => i.status === 'IN_PLAN'), detail.plan.name)">打印待生产标签</el-button>
        <el-button type="primary" @click="detail.visible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.plan { border: 1px solid #ebeef5; border-radius: 6px; padding: 12px; margin-bottom: 12px; background: #fff; }
.head { display: flex; justify-content: space-between; margin-bottom: 8px; }
.nums { display: flex; gap: 12px; margin: 8px 0 4px; font-size: 13px; }
.ops { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 4px; }
.muted { color: #909399; font-size: 12px; }
</style>
