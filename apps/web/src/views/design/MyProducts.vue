<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const router = useRouter()
const auth = useAuth()
const canEdit = computed(() => auth.can('designer:manage'))
const canDelete = computed(() => auth.can('my-product:manage'))
const q = reactive({ keyword: '', page: 1, pageSize: 20 })
const rows = ref<any[]>([])
const total = ref(0)
const selected = ref<any[]>([])
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/my-products', { params: q })
    rows.value = r.items
    total.value = r.total
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function remove(ids: number[]) {
  await ElMessageBox.confirm(`删除 ${ids.length} 个产品？`, '删除产品', { type: 'warning' })
  await api.post('/my-products/delete', { ids })
  ElMessage.success('已删除')
  load()
}
const previews = (row: any) => (row.designs as any[]).map((d) => d.previewUrl).filter(Boolean)
const printFiles = (row: any) => (row.designs as any[]).filter((d) => d.printFileUrl)
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="产品名称 / 产品代码" clearable style="width: 220px" @keyup.enter="load" />
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
        <el-button v-if="canEdit" type="success" @click="router.push('/design/choose-product')">去选品设计</el-button>
        <el-button v-if="canDelete && selected.length" type="danger" @click="remove(selected.map((r) => r.id))">批量删除</el-button>
      </div>
      <el-table :data="rows" v-loading="loading" border @selection-change="(s: any[]) => (selected = s)">
        <el-table-column type="selection" width="44" />
        <el-table-column label="产品信息" min-width="260">
          <template #default="{ row }">
            <div class="info">
              <el-image v-if="row.mainPreview" :src="row.mainPreview" style="width: 70px; height: 70px" fit="contain" :preview-src-list="previews(row)" preview-teleported />
              <div>
                <div style="font-weight: 600">{{ row.name }}</div>
                <div class="muted">产品代码：{{ row.code }}</div>
                <div class="muted">模板：{{ row.template.name }}</div>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="颜色 / 尺码" min-width="200">
          <template #default="{ row }">
            <div>{{ row.colors.join('、') }}</div>
            <div class="muted">{{ row.sizes.join(' / ') }}</div>
          </template>
        </el-table-column>
        <el-table-column label="生产稿" width="140">
          <template #default="{ row }">
            <div v-for="(d, i) in printFiles(row)" :key="i"><a :href="d.printFileUrl" target="_blank" download>下载稿件 {{ i + 1 }}</a></div>
          </template>
        </el-table-column>
        <el-table-column label="更新时间" width="170"><template #default="{ row }">{{ new Date(row.updatedAt).toLocaleString() }}</template></el-table-column>
        <el-table-column label="操作" width="140">
          <template #default="{ row }">
            <el-button v-if="canEdit" link type="primary" @click="router.push({ path: '/design/editor', query: { productId: row.id } })">修改设计</el-button>
            <el-button v-if="canDelete" link type="danger" @click="remove([row.id])">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>
  </div>
</template>

<style scoped>
.info { display: flex; gap: 10px; align-items: center; }
.muted { color: #909399; font-size: 12px; }
</style>
