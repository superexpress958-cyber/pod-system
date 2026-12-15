<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, ACCOUNT_TYPE_LABEL } from '../../api'
import { useAuth } from '../../stores/auth'
import OrgPicker from './OrgPicker.vue'

const auth = useAuth()
const isPlatform = computed(() => auth.profile!.accountType === 'PLATFORM')
const canManage = computed(() => auth.can('users:manage'))

const q = reactive({ keyword: '', accountType: '', page: 1, pageSize: 20 })
const rows = ref<any[]>([])
const total = ref(0)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/users', { params: q })
    rows.value = r.items
    total.value = r.total
  } finally {
    loading.value = false
  }
}
onMounted(load)

const visible = ref(false)
const empty = () => ({ id: 0, username: '', password: '', nickname: '', phone: '', enabled: true, roleIds: [] as number[], accountType: auth.profile!.accountType, factoryId: undefined as number | undefined, merchantId: undefined as number | undefined })
const form = ref(empty())
const roleOptions = ref<any[]>([])

async function loadRoles() {
  const f = form.value
  const params = isPlatform.value ? { accountType: f.accountType, factoryId: f.factoryId, merchantId: f.merchantId } : {}
  if (isPlatform.value && ((f.accountType === 'FACTORY' && !f.factoryId) || (f.accountType === 'MERCHANT' && !f.merchantId))) {
    roleOptions.value = []
    return
  }
  const list: any[] = await api.get('/roles', { params })
  // 平台角色：factoryId 和 merchantId 都为空
  roleOptions.value = f.accountType === 'PLATFORM' ? list.filter((r) => !r.factoryId && !r.merchantId) : list
}
watch(() => [form.value.accountType, form.value.factoryId, form.value.merchantId], () => visible.value && loadRoles())

function openCreate() {
  form.value = empty()
  visible.value = true
  loadRoles()
}
function openEdit(row: any) {
  form.value = { ...empty(), ...row, password: '', roleIds: row.roles.map((r: any) => r.id), factoryId: row.factoryId ?? undefined, merchantId: row.merchantId ?? undefined }
  visible.value = true
  loadRoles()
}
async function save() {
  const f = form.value
  const body: any = { ...f }
  delete body.id
  if (!body.password) delete body.password
  if (f.id) await api.put(`/users/${f.id}`, body)
  else await api.post('/users', body)
  ElMessage.success('已保存')
  visible.value = false
  load()
}
async function remove(row: any) {
  await ElMessageBox.confirm(`确定删除用户「${row.username}」吗？`, '删除用户', { type: 'warning' })
  await api.delete(`/users/${row.id}`)
  ElMessage.success('已删除')
  load()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="账号 / 昵称" clearable style="width: 200px" @keyup.enter="load" />
        <el-select v-if="isPlatform" v-model="q.accountType" placeholder="账户类型" clearable style="width: 140px">
          <el-option v-for="(l, k) in ACCOUNT_TYPE_LABEL" :key="k" :label="l" :value="k" />
        </el-select>
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
        <el-button v-if="canManage" type="success" @click="openCreate">新增用户</el-button>
      </div>
      <el-table :data="rows" v-loading="loading" border>
        <el-table-column type="index" label="序号" width="60" />
        <el-table-column prop="username" label="账号" />
        <el-table-column prop="nickname" label="昵称" />
        <el-table-column v-if="isPlatform" label="账户类型" width="100">
          <template #default="{ row }">{{ ACCOUNT_TYPE_LABEL[row.accountType as keyof typeof ACCOUNT_TYPE_LABEL] }}</template>
        </el-table-column>
        <el-table-column v-if="isPlatform" label="所属组织">
          <template #default="{ row }">{{ row.factory?.name || row.merchant?.name || '平台' }}</template>
        </el-table-column>
        <el-table-column label="角色">
          <template #default="{ row }">{{ row.roles.map((r: any) => r.name).join('、') }}</template>
        </el-table-column>
        <el-table-column prop="phone" label="电话" />
        <el-table-column label="启用" width="70">
          <template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '是' : '否' }}</el-tag></template>
        </el-table-column>
        <el-table-column v-if="canManage" label="操作" width="140">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>

    <el-dialog v-model="visible" :title="form.id ? '编辑用户' : '新增用户'" width="520px">
      <el-form label-width="90px">
        <OrgPicker v-if="isPlatform" v-model="form" :disabled="!!form.id" />
        <el-form-item label="账号"><el-input v-model="form.username" :disabled="!!form.id" /></el-form-item>
        <el-form-item label="密码"><el-input v-model="form.password" type="password" show-password :placeholder="form.id ? '不改请留空' : '至少 6 位'" /></el-form-item>
        <el-form-item label="昵称"><el-input v-model="form.nickname" /></el-form-item>
        <el-form-item label="电话"><el-input v-model="form.phone" /></el-form-item>
        <el-form-item label="角色">
          <el-select v-model="form.roleIds" multiple placeholder="选择角色" style="width: 100%">
            <el-option v-for="r in roleOptions" :key="r.id" :label="r.name" :value="r.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="启用"><el-switch v-model="form.enabled" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>
