<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const auth = useAuth()
const canManage = computed(() => auth.can('my-art:manage'))
const folders = ref<any[]>([])
// folderId: '' 全部，0 未分类
const q = reactive({ folderId: '' as number | '', keyword: '', page: 1, pageSize: 40 })
const items = ref<any[]>([])
const total = ref(0)
const selected = ref<number[]>([])
const loading = ref(false)
const uploading = ref(0)
const fileInput = ref<HTMLInputElement>()

const loadFolders = async () => (folders.value = await api.get('/art/folders'))
async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/art/images', { params: q })
    items.value = r.items
    total.value = r.total
    selected.value = []
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  loadFolders()
  load()
})
function pickFolder(id: number | '') {
  q.folderId = id
  q.page = 1
  load()
}

async function onFiles(e: Event) {
  const files = [...((e.target as HTMLInputElement).files ?? [])]
  if (fileInput.value) fileInput.value.value = ''
  uploading.value = files.length
  for (const f of files) {
    const fd = new FormData()
    fd.append('file', f)
    if (typeof q.folderId === 'number' && q.folderId > 0) fd.append('folderId', String(q.folderId))
    try {
      await api.post('/art/images', fd)
    } finally {
      uploading.value--
    }
  }
  ElMessage.success(`已上传 ${files.length} 张`)
  load()
  loadFolders()
}

async function newFolder() {
  const { value } = await ElMessageBox.prompt('文件夹名称', '新建文件夹')
  if (!value) return
  await api.post('/art/folders', { name: value })
  loadFolders()
}
async function renameFolder(f: any) {
  const { value } = await ElMessageBox.prompt('文件夹名称', '重命名', { inputValue: f.name })
  if (!value) return
  await api.put(`/art/folders/${f.id}`, { name: value })
  loadFolders()
}
async function deleteFolder(f: any) {
  await ElMessageBox.confirm(`删除文件夹「${f.name}」？里面的素材会移到“未分类”，不会被删除。`, '删除文件夹', { type: 'warning' })
  await api.delete(`/art/folders/${f.id}`)
  if (q.folderId === f.id) q.folderId = ''
  loadFolders()
  load()
}

function toggle(id: number) {
  const i = selected.value.indexOf(id)
  i >= 0 ? selected.value.splice(i, 1) : selected.value.push(id)
}
const moveTo = ref<number | null>(null)
async function move() {
  await api.post('/art/images/batch', { ids: selected.value, folderId: moveTo.value })
  ElMessage.success('已移动')
  load()
  loadFolders()
}
async function share(shared: boolean) {
  await api.post('/art/images/batch', { ids: selected.value, shared })
  ElMessage.success(shared ? '已共享到共享素材库' : '已取消共享')
  load()
}
async function removeSelected() {
  await ElMessageBox.confirm(`删除选中的 ${selected.value.length} 张素材？已经做好的设计不受影响。`, '删除素材', { type: 'warning' })
  await api.post('/art/images/delete', { ids: selected.value })
  ElMessage.success('已删除')
  load()
  loadFolders()
}
async function rename(img: any) {
  const { value } = await ElMessageBox.prompt('素材名称', '重命名', { inputValue: img.name })
  if (!value) return
  await api.patch(`/art/images/${img.id}`, { name: value })
  img.name = value
}
</script>

<template>
  <div class="page">
    <div class="layout">
      <div class="card side">
        <div class="f" :class="{ on: q.folderId === '' }" @click="pickFolder('')">全部素材</div>
        <div class="f" :class="{ on: q.folderId === 0 }" @click="pickFolder(0)">未分类</div>
        <div v-for="f in folders" :key="f.id" class="f" :class="{ on: q.folderId === f.id }" @click="pickFolder(f.id)">
          <span>📁 {{ f.name }} <small>({{ f._count.images }})</small></span>
          <span v-if="canManage" class="ops" @click.stop>
            <el-button link size="small" @click="renameFolder(f)">改名</el-button>
            <el-button link size="small" type="danger" @click="deleteFolder(f)">删除</el-button>
          </span>
        </div>
        <el-button v-if="canManage" size="small" style="margin-top: 8px" @click="newFolder">+ 新建文件夹</el-button>
      </div>
      <div class="card main">
        <div class="toolbar">
          <el-input v-model="q.keyword" placeholder="素材名称" clearable style="width: 200px" @keyup.enter="load" />
          <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
          <template v-if="canManage">
            <el-button type="success" :loading="uploading > 0" @click="fileInput?.click()">{{ uploading ? `上传中 (${uploading})` : '上传素材' }}</el-button>
            <input ref="fileInput" type="file" accept="image/*" multiple hidden @change="onFiles" />
            <template v-if="selected.length">
              <span class="muted">已选 {{ selected.length }}</span>
              <el-select v-model="moveTo" placeholder="移动到" clearable style="width: 130px" size="default">
                <el-option label="未分类" :value="null as any" />
                <el-option v-for="f in folders" :key="f.id" :label="f.name" :value="f.id" />
              </el-select>
              <el-button @click="move">移动</el-button>
              <el-button @click="share(true)">共享</el-button>
              <el-button @click="share(false)">取消共享</el-button>
              <el-button type="danger" @click="removeSelected">删除</el-button>
            </template>
          </template>
        </div>
        <div v-loading="loading" class="grid">
          <div v-for="img in items" :key="img.id" class="item" :class="{ sel: selected.includes(img.id) }" @click="canManage && toggle(img.id)">
            <div class="thumb"><img :src="img.url" loading="lazy" /></div>
            <div class="name" :title="img.name" @dblclick.stop="canManage && rename(img)">{{ img.name }}</div>
            <div class="muted">{{ img.width }}×{{ img.height }} <el-tag v-if="img.shared" size="small" type="success">已共享</el-tag></div>
          </div>
          <el-empty v-if="!loading && !items.length" description="还没有素材，点「上传素材」添加" style="grid-column: 1 / -1" />
        </div>
        <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.layout { display: flex; gap: 12px; align-items: flex-start; }
.side { width: 220px; flex-shrink: 0; }
.main { flex: 1; min-width: 0; }
.f { padding: 8px; border-radius: 6px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; }
.f:hover { background: #f5f7fa; }
.f.on { background: #ecf5ff; color: #409eff; }
.f .ops { display: none; }
.f:hover .ops { display: inline; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; min-height: 200px; }
.item { border: 2px solid transparent; border-radius: 8px; padding: 6px; cursor: pointer; }
.item.sel { border-color: #409eff; background: #ecf5ff; }
.thumb { aspect-ratio: 1; display: flex; align-items: center; justify-content: center; border-radius: 6px; overflow: hidden;
  background: repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 50% / 16px 16px; }
.thumb img { max-width: 100%; max-height: 100%; }
.name { font-size: 12px; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.muted { color: #909399; font-size: 12px; }
</style>
