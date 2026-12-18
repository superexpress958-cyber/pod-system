<script setup lang="ts">
/** 店铺：商户在 /system/shops 管理自己的；平台在 /merchants/shops 查看全部 */
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const auth = useAuth()
const isP = auth.profile!.accountType === 'PLATFORM'
const canManage = computed(() => !isP && auth.can('shops:manage'))
const q = reactive({ keyword: '', platform: '', merchantId: undefined as any })
const rows = ref<any[]>([])
const platforms = ref<string[]>([])
const merchants = ref<any[]>([])
const load = async () => (rows.value = await api.get('/shops', { params: Object.fromEntries(Object.entries(q).filter(([, v]) => v)) }))
onMounted(async () => {
  load()
  platforms.value = await api.get('/shops/platforms')
  if (isP) merchants.value = await api.get('/merchants')
})

const visible = ref(false)
const form = ref<any>({})
function open(row?: any) {
  form.value = row ? { id: row.id, name: row.name, platform: row.platform, sellerId: row.sellerId ?? '', enabled: row.enabled } : { id: 0, name: '', platform: platforms.value[0], sellerId: '', enabled: true }
  visible.value = true
}
async function save() {
  const { id, ...body } = form.value
  if (!body.name) return ElMessage.warning('请填写店铺名称')
  if (!body.sellerId) delete body.sellerId
  if (id) await api.put(`/shops/${id}`, body)
  else await api.post('/shops', body)
  ElMessage.success('已保存')
  visible.value = false
  load()
}
async function remove(row: any) {
  await ElMessageBox.confirm(`删除店铺「${row.name}」？`, '删除', { type: 'warning' })
  await api.delete(`/shops/${row.id}`)
  ElMessage.success('已删除')
  load()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="店铺名称" clearable style="width: 200px" @keyup.enter="load" />
        <el-select v-model="q.platform" placeholder="平台" clearable style="width: 120px"><el-option v-for="p in platforms" :key="p" :label="p" :value="p" /></el-select>
        <el-select v-if="isP" v-model="q.merchantId" placeholder="商户" clearable filterable style="width: 150px"><el-option v-for="m in merchants" :key="m.id" :label="m.name" :value="m.id" /></el-select>
        <el-button type="primary" @click="load">搜索</el-button>
        <el-button v-if="canManage" type="success" @click="open()">新增店铺</el-button>
      </div>
      <el-table :data="rows" border>
        <el-table-column type="index" label="序号" width="60" />
        <el-table-column v-if="isP" label="商户"><template #default="{ row }">{{ row.merchant?.name }}</template></el-table-column>
        <el-table-column prop="name" label="店铺名称" />
        <el-table-column prop="platform" label="平台" width="110" />
        <el-table-column prop="sellerId" label="卖家ID" />
        <el-table-column label="订单数" width="80"><template #default="{ row }">{{ row._count.orders }}</template></el-table-column>
        <el-table-column label="启用" width="70"><template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '是' : '否' }}</el-tag></template></el-table-column>
        <el-table-column v-if="canManage" label="操作" width="120">
          <template #default="{ row }">
            <el-button link type="primary" @click="open(row)">编辑</el-button>
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
    <el-dialog v-model="visible" :title="form.id ? '编辑店铺' : '新增店铺'" width="440px">
      <el-form label-width="80px">
        <el-form-item label="名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="平台"><el-select v-model="form.platform"><el-option v-for="p in platforms" :key="p" :label="p" :value="p" /></el-select></el-form-item>
        <el-form-item label="卖家ID"><el-input v-model="form.sellerId" placeholder="可不填" /></el-form-item>
        <el-form-item label="启用"><el-switch v-model="form.enabled" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="visible = false">取消</el-button><el-button type="primary" @click="save">保存</el-button></template>
    </el-dialog>
  </div>
</template>
