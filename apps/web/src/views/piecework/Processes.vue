<script setup lang="ts">
/** 工种和工价：新增 / 停用工种，设单价和“满多少件后超出部分涨多少”，选哪些产品不用做这个工种 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { priceText } from '../../utils/format'

const auth = useAuth()
const canManage = computed(() => auth.can('work-process:manage'))
const rows = ref<any[]>([])
const templates = ref<any[]>([])
async function load() {
  const r: any = await api.get('/piecework/settings')
  rows.value = r.processes
  templates.value = r.templates
}
onMounted(load)
const excludedText = (p: any) => templates.value.filter((t) => p.excludedTemplateIds.includes(t.id)).map((t) => t.name).join('、') || '全部产品都要做'

const visible = ref(false)
const saving = ref(false)
const form = ref<any>({})
function open(p?: any) {
  form.value = p
    ? { id: p.id, name: p.name, sort: p.sort, enabled: p.enabled, excludedTemplateIds: [...p.excludedTemplateIds], basePrice: p.price?.basePrice, tiers: (p.price?.tiers ?? []).map((t: any) => ({ ...t })) }
    : { id: 0, name: '', sort: rows.value.length, enabled: true, excludedTemplateIds: [], basePrice: undefined, tiers: [] }
  visible.value = true
}
const preview = computed(() => (form.value.basePrice == null ? '' : priceText({ basePrice: form.value.basePrice, tiers: [...form.value.tiers].filter((t: any) => t.over && t.add != null).sort((a: any, b: any) => a.over - b.over) })))
async function save() {
  const f = form.value
  if (!f.name.trim()) return ElMessage.warning('请填写工种名称')
  if (f.basePrice == null && f.tiers.length) return ElMessage.warning('请先填单价')
  if (f.tiers.some((t: any) => !t.over || t.add == null)) return ElMessage.warning('请把每一档的件数和涨价填完整')
  saving.value = true
  try {
    const body = { name: f.name, sort: f.sort, enabled: f.enabled, excludedTemplateIds: f.excludedTemplateIds }
    const r: any = f.id ? await api.put(`/piecework/processes/${f.id}`, body) : await api.post('/piecework/processes', body)
    f.id = r.id
    if (f.basePrice != null) await api.put(`/piecework/processes/${r.id}/price`, { basePrice: f.basePrice, tiers: f.tiers })
    ElMessage.success('已保存')
    visible.value = false
  } finally {
    saving.value = false
    load()
  }
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar"><el-button v-if="canManage" type="success" @click="open()">新增工种</el-button></div>
      <el-table :data="rows" border>
        <el-table-column prop="name" label="工种" width="110" />
        <el-table-column label="工价" min-width="240"><template #default="{ row }">{{ priceText(row.price) }}</template></el-table-column>
        <el-table-column label="不用做的产品" min-width="180"><template #default="{ row }">{{ excludedText(row) }}</template></el-table-column>
        <el-table-column label="启用" width="70"><template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '是' : '否' }}</el-tag></template></el-table-column>
        <el-table-column v-if="canManage" label="操作" width="80"><template #default="{ row }"><el-button link type="primary" @click="open(row)">设置</el-button></template></el-table-column>
      </el-table>
      <p class="muted">件数按每个员工当天在同一个工种完成的总数算。改工价从今天起生效（今天已经完成的也按新价），以前的工钱不变。</p>
    </div>

    <el-dialog v-model="visible" :title="form.id ? `设置：${form.name}` : '新增工种'" width="min(560px, 94vw)">
      <el-form label-width="100px">
        <el-form-item label="工种名称"><el-input v-model="form.name" maxlength="20" /></el-form-item>
        <el-form-item label="单价"><el-input-number v-model="form.basePrice" :min="0" :precision="4" :step="0.1" /><span style="margin-left: 8px">$ / 件</span></el-form-item>
        <el-form-item label="超量涨价">
          <div v-for="(t, i) in form.tiers" :key="i" class="tier">
            当天满 <el-input-number v-model="t.over" :min="1" :precision="0" :controls="false" style="width: 90px" /> 件后，超出部分每件加
            <el-input-number v-model="t.add" :min="0" :precision="4" :controls="false" style="width: 90px" /> $
            <el-button link type="danger" @click="form.tiers.splice(i, 1)">删除</el-button>
          </div>
          <el-button @click="form.tiers.push({ over: undefined, add: undefined })">加一档</el-button>
          <div v-if="form.tiers.length > 1" class="muted" style="width: 100%">每一档加的钱都是在上面的单价基础上加，不是一档一档累加。</div>
        </el-form-item>
        <el-form-item v-if="preview" label="效果"><span class="muted">{{ preview }}</span></el-form-item>
        <el-form-item label="不用做的产品">
          <el-select v-model="form.excludedTemplateIds" multiple filterable placeholder="例如成衣、皮衣不用压烫" style="width: 100%">
            <el-option v-for="t in templates" :key="t.id" :label="`${t.name}（${t.code}）`" :value="t.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="排序"><el-input-number v-model="form.sort" :precision="0" /></el-form-item>
        <el-form-item label="启用"><el-switch v-model="form.enabled" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.muted { color: #909399; font-size: 12px; }
.tier { width: 100%; margin-bottom: 8px; }
</style>
