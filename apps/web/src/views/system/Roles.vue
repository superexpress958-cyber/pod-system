<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox, type ElTree } from 'element-plus'
import { api, ACCOUNT_TYPE_LABEL, type AccountType } from '../../api'
import { useAuth } from '../../stores/auth'
import OrgPicker from './OrgPicker.vue'

const auth = useAuth()
const isPlatform = computed(() => auth.profile!.accountType === 'PLATFORM')
const canManage = computed(() => auth.can('roles:manage'))

const filter = reactive({ accountType: '' as AccountType | '' })
const rows = ref<any[]>([])
async function load() {
  rows.value = await api.get('/roles', { params: { accountType: filter.accountType || undefined } })
}
onMounted(load)

// 权限树：同一权限码可能出现在多个页面下（如多个生产页面共用 production:view），
// 所以节点 id 用 “序号#权限码” 保证唯一，保存时再去重取权限码。
const tree = ref<any[]>([])
const treeRef = ref<InstanceType<typeof ElTree>>()
let seq = 0
const leafIds = ref<{ id: string; perm: string }[]>([])
function toNodes(nodes: any[]): any[] {
  return nodes.map((n) => {
    const id = `${seq++}#${n.perm ?? ''}`
    if (n.perm) leafIds.value.push({ id, perm: n.perm })
    return { id, label: n.title, children: n.children ? toNodes(n.children) : undefined }
  })
}
const permOf = (id: string) => id.split('#')[1]
async function loadTree(type: AccountType) {
  const r: any = await api.get('/auth/permission-tree', { params: { accountType: type } })
  leafIds.value = []
  tree.value = toNodes(r.tree)
}

const visible = ref(false)
const empty = () => ({ id: 0, name: '', isAdmin: false, permissions: [] as string[], accountType: auth.profile!.accountType as AccountType, factoryId: undefined as number | undefined, merchantId: undefined as number | undefined })
const form = ref(empty())

async function open(row?: any) {
  form.value = row ? { ...empty(), ...row, factoryId: row.factoryId ?? undefined, merchantId: row.merchantId ?? undefined } : empty()
  await loadTree(form.value.accountType)
  visible.value = true
  await nextTick()
  const has = new Set(form.value.permissions)
  treeRef.value?.setCheckedKeys(leafIds.value.filter((l) => has.has(l.perm)).map((l) => l.id))
}
watch(() => form.value.accountType, async (t, old) => {
  if (!visible.value || t === old) return
  await loadTree(t)
  treeRef.value?.setCheckedKeys([])
})

async function save() {
  const f = form.value
  const permissions = [...new Set((treeRef.value?.getCheckedKeys(true) ?? []).map((k) => permOf(String(k))).filter(Boolean))]
  const body = { name: f.name, isAdmin: f.isAdmin, permissions, accountType: f.accountType, factoryId: f.factoryId, merchantId: f.merchantId }
  if (f.id) await api.put(`/roles/${f.id}`, body)
  else await api.post('/roles', body)
  ElMessage.success('已保存')
  visible.value = false
  load()
  auth.loadProfile() // 如果改的是自己的角色，菜单立即刷新
}
async function remove(row: any) {
  await ElMessageBox.confirm(`确定删除角色「${row.name}」吗？`, '删除角色', { type: 'warning' })
  await api.delete(`/roles/${row.id}`)
  ElMessage.success('已删除')
  load()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-select v-if="isPlatform" v-model="filter.accountType" placeholder="账户类型" clearable style="width: 140px" @change="load">
          <el-option v-for="(l, k) in ACCOUNT_TYPE_LABEL" :key="k" :label="l" :value="k" />
        </el-select>
        <el-button v-if="canManage" type="success" @click="open()">新增角色</el-button>
      </div>
      <el-table :data="rows" border>
        <el-table-column type="index" label="序号" width="60" />
        <el-table-column prop="name" label="名称" />
        <el-table-column v-if="isPlatform" label="账户类型" width="100">
          <template #default="{ row }">{{ ACCOUNT_TYPE_LABEL[row.accountType as AccountType] }}</template>
        </el-table-column>
        <el-table-column v-if="isPlatform" label="所属组织">
          <template #default="{ row }">{{ row.factory?.name || row.merchant?.name || '平台' }}</template>
        </el-table-column>
        <el-table-column label="权限">
          <template #default="{ row }">
            <el-tag v-if="row.isAdmin" type="danger">全部权限</el-tag>
            <span v-else>{{ row.permissions.length }} 项</span>
          </template>
        </el-table-column>
        <el-table-column label="用户数" width="80"><template #default="{ row }">{{ row._count.users }}</template></el-table-column>
        <el-table-column v-if="canManage" label="操作" width="140">
          <template #default="{ row }">
            <el-button link type="primary" @click="open(row)">编辑</el-button>
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="visible" :title="form.id ? '编辑角色' : '新增角色'" width="560px">
      <el-form label-width="90px">
        <OrgPicker v-if="isPlatform" v-model="form" :disabled="!!form.id" />
        <el-form-item label="名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="全部权限">
          <el-switch v-model="form.isAdmin" />
          <span style="margin-left: 8px; color: #909399; font-size: 12px">打开后拥有该账户类型的所有权限，以后新增的页面也自动有</span>
        </el-form-item>
        <el-form-item v-show="!form.isAdmin" label="页面权限">
          <el-scrollbar max-height="360px" style="width: 100%">
            <el-tree ref="treeRef" :data="tree" node-key="id" show-checkbox default-expand-all />
          </el-scrollbar>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>
