<script setup lang="ts">
/** 工厂 / 商户 列表（平台使用），新建时可顺便建管理员账号 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const props = defineProps<{ kind: 'factories' | 'merchants' }>()
const label = computed(() => (props.kind === 'factories' ? '工厂' : '商户'))
const auth = useAuth()
const canManage = computed(() => auth.can(`${props.kind}:manage`))

const rows = ref<any[]>([])
const load = async () => (rows.value = await api.get(`/${props.kind}`))
onMounted(load)

const visible = ref(false)
const empty = () => ({ id: 0, name: '', country: '', phone: '', remark: '', enabled: true, adminUsername: '', adminPassword: '' })
const form = ref(empty())
function open(row?: any) {
  form.value = row ? { ...empty(), ...row } : empty()
  visible.value = true
}
async function save() {
  const { id, ...body } = form.value as any
  if (!body.adminUsername) delete body.adminUsername
  if (!body.adminPassword) delete body.adminPassword
  for (const k of ['country', 'phone', 'remark']) if (body[k] == null) delete body[k]
  if (id) await api.put(`/${props.kind}/${id}`, { name: body.name, country: body.country, phone: body.phone, remark: body.remark, enabled: body.enabled })
  else await api.post(`/${props.kind}`, body)
  ElMessage.success('已保存')
  visible.value = false
  load()
}

// 商户充值 / 人工调整余额
const rc = ref({ visible: false, id: 0, name: '', balance: '0', type: 'RECHARGE', amount: 100, remark: '' })
function openRecharge(row: any) {
  rc.value = { visible: true, id: row.id, name: row.name, balance: row.balance, type: 'RECHARGE', amount: 100, remark: '' }
}
async function doRecharge() {
  const { id, type, amount, remark } = rc.value
  if (!amount || (type === 'RECHARGE' && amount <= 0)) return ElMessage.warning('请输入金额')
  await api.post(`/merchants/${id}/recharge`, { type, amount, remark: remark || undefined })
  ElMessage.success('已入账')
  rc.value.visible = false
  load()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar"><el-button v-if="canManage" type="success" @click="open()">新增{{ label }}</el-button></div>
      <el-table :data="rows" border>
        <el-table-column type="index" label="序号" width="60" />
        <el-table-column prop="name" label="名称" />
        <el-table-column v-if="kind === 'factories'" prop="country" label="国家" />
        <el-table-column v-if="kind === 'merchants'" prop="phone" label="电话" />
        <el-table-column v-if="kind === 'merchants'" prop="balance" label="余额" />
        <el-table-column label="账号数" width="80"><template #default="{ row }">{{ row._count.users }}</template></el-table-column>
        <el-table-column label="启用" width="70">
          <template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '是' : '否' }}</el-tag></template>
        </el-table-column>
        <el-table-column v-if="canManage" label="操作" :width="kind === 'merchants' ? 140 : 90">
          <template #default="{ row }">
            <el-button link type="primary" @click="open(row)">编辑</el-button>
            <el-button v-if="kind === 'merchants'" link type="success" @click="openRecharge(row)">充值</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="visible" :title="(form.id ? '编辑' : '新增') + label" width="480px">
      <el-form label-width="100px">
        <el-form-item label="名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item v-if="kind === 'factories'" label="国家"><el-input v-model="form.country" placeholder="如 CA / US" /></el-form-item>
        <el-form-item v-if="kind === 'merchants'" label="电话"><el-input v-model="form.phone" /></el-form-item>
        <el-form-item v-if="kind === 'factories'" label="备注"><el-input v-model="form.remark" /></el-form-item>
        <el-form-item label="启用"><el-switch v-model="form.enabled" /></el-form-item>
        <template v-if="!form.id">
          <el-divider>管理员账号（可选）</el-divider>
          <el-form-item label="账号"><el-input v-model="form.adminUsername" /></el-form-item>
          <el-form-item label="密码"><el-input v-model="form.adminPassword" type="password" show-password placeholder="至少 6 位" /></el-form-item>
        </template>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="rc.visible" :title="'充值：' + rc.name" width="420px">
      <el-form label-width="80px">
        <el-form-item label="当前余额">¥{{ Number(rc.balance).toFixed(2) }}</el-form-item>
        <el-form-item label="类型"><el-radio-group v-model="rc.type"><el-radio value="RECHARGE">充值</el-radio><el-radio value="ADJUST">人工调整（可填负数）</el-radio></el-radio-group></el-form-item>
        <el-form-item label="金额"><el-input-number v-model="rc.amount" :precision="2" :step="100" /></el-form-item>
        <el-form-item label="备注"><el-input v-model="rc.remark" placeholder="如：银行转账 12/18" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="rc.visible = false">取消</el-button><el-button type="primary" @click="doRecharge">确认入账</el-button></template>
    </el-dialog>
  </div>
</template>
