<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const auth = useAuth()
const router = useRouter()
// 只有平台能改产品模板；工厂只读
const canEdit = computed(() => auth.profile!.accountType === 'PLATFORM' && auth.can('templates:manage'))

const q = reactive({ keyword: '', categoryId: undefined as number | undefined, published: '', page: 1, pageSize: 20 })
const rows = ref<any[]>([])
const total = ref(0)
const categories = ref<any[]>([])
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/templates', { params: q })
    rows.value = r.items
    total.value = r.total
  } finally {
    loading.value = false
  }
}
async function loadCategories() {
  categories.value = await api.get('/categories')
}
onMounted(() => {
  load()
  loadCategories()
})

async function togglePublish(row: any) {
  await api.patch(`/templates/${row.id}/published`, { published: !row.published })
  ElMessage.success(row.published ? '已下架' : '已上架')
  load()
}
async function remove(row: any) {
  await ElMessageBox.confirm(`确定删除「${row.name}」吗？`, '删除产品', { type: 'warning' })
  await api.delete(`/templates/${row.id}`)
  ElMessage.success('已删除')
  load()
}

// 分类管理
const catVisible = ref(false)
async function addCategory() {
  const { value } = await ElMessageBox.prompt('分类名称', '新增分类')
  if (!value) return
  await api.post('/categories', { name: value, sort: categories.value.length + 1 })
  loadCategories()
}
async function renameCategory(c: any) {
  const { value } = await ElMessageBox.prompt('分类名称', '修改分类', { inputValue: c.name })
  if (!value) return
  await api.put(`/categories/${c.id}`, { name: value, sort: c.sort })
  loadCategories()
}
async function deleteCategory(c: any) {
  await ElMessageBox.confirm(`删除分类「${c.name}」？`, '删除分类', { type: 'warning' })
  await api.delete(`/categories/${c.id}`)
  loadCategories()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="产品名称 / 编码" clearable style="width: 200px" @keyup.enter="load" />
        <el-select v-model="q.categoryId" placeholder="分类" clearable style="width: 140px">
          <el-option v-for="c in categories" :key="c.id" :label="c.name" :value="c.id" />
        </el-select>
        <el-select v-model="q.published" placeholder="上架状态" clearable style="width: 120px">
          <el-option label="已上架" value="true" /><el-option label="已下架" value="false" />
        </el-select>
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
        <template v-if="canEdit">
          <el-button type="success" @click="router.push('/products/templates/edit/new')">新增产品</el-button>
          <el-button @click="catVisible = true">分类管理</el-button>
        </template>
      </div>
      <el-table :data="rows" v-loading="loading" border>
        <el-table-column type="index" label="序号" width="60" />
        <el-table-column label="主图" width="90">
          <template #default="{ row }"><el-image v-if="row.mainImage" :src="row.mainImage" style="width: 60px; height: 60px" fit="contain" /></template>
        </el-table-column>
        <el-table-column label="产品信息" min-width="240">
          <template #default="{ row }">
            <div style="font-weight: 600">{{ row.name }}</div>
            <div class="muted">编码：{{ row.code }} · {{ row.category?.name || '未分类' }}</div>
            <div class="muted">{{ row.colors.length }} 色 · 尺码 {{ row.sizes.map((s: any) => s.name).join('/') }} · {{ row._count.surfaces }} 个印刷面</div>
          </template>
        </el-table-column>
        <el-table-column label="起价" width="90"><template #default="{ row }">{{ row.minPrice != null ? '¥' + row.minPrice : '-' }}</template></el-table-column>
        <el-table-column label="生产周期" width="100"><template #default="{ row }">{{ row.leadTimeHours }} 小时</template></el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }"><el-tag :type="row.published ? 'success' : 'info'">{{ row.published ? '已上架' : '已下架' }}</el-tag></template>
        </el-table-column>
        <el-table-column label="操作" width="200">
          <template #default="{ row }">
            <el-button link type="primary" @click="router.push(`/products/templates/edit/${row.id}`)">{{ canEdit ? '编辑' : '查看' }}</el-button>
            <template v-if="canEdit">
              <el-button link type="warning" @click="togglePublish(row)">{{ row.published ? '下架' : '上架' }}</el-button>
              <el-button link type="danger" @click="remove(row)">删除</el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>

    <el-dialog v-model="catVisible" title="分类管理" width="420px">
      <el-table :data="categories" size="small">
        <el-table-column prop="name" label="名称" />
        <el-table-column label="操作" width="120">
          <template #default="{ row }">
            <el-button link type="primary" @click="renameCategory(row)">修改</el-button>
            <el-button link type="danger" @click="deleteCategory(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <template #footer><el-button type="primary" @click="addCategory">新增分类</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.muted { color: #909399; font-size: 12px; margin-top: 2px; }
</style>
