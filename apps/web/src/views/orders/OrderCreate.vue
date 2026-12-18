<script setup lang="ts">
/** 商户手工新建订单：选我的产品 + 颜色尺码数量，填收件地址 */
import { reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ close: []; saved: [] }>()

const products = ref<any[]>([])
const shops = ref<any[]>([])
const platforms = ref<string[]>([])
const empty = () => ({
  shopId: undefined as number | undefined, platform: '自营', externalNo: '', logisticsChannel: '', remark: '',
  recipient: '', phone: '', country: 'US', state: '', city: '', address1: '', address2: '', postcode: '',
  items: [{ myProductId: undefined as number | undefined, colorName: '', sizeName: '', quantity: 1 }],
})
const form = reactive(empty())
const saving = ref(false)

watch(() => props.visible, async (v) => {
  if (!v) return
  Object.assign(form, empty())
  const [p, s, pl]: any = await Promise.all([api.get('/my-products', { params: { pageSize: 200 } }), api.get('/shops'), api.get('/shops/platforms')])
  products.value = p.items
  shops.value = s.filter((x: any) => x.enabled)
  platforms.value = pl
})
const prod = (id?: number) => products.value.find((p) => p.id === id)
function onShop(id?: number) {
  const s = shops.value.find((x) => x.id === id)
  if (s) form.platform = s.platform
}
function onProduct(it: any) {
  const p = prod(it.myProductId)
  it.colorName = p?.colors[0] ?? ''
  it.sizeName = p?.sizes[0] ?? ''
}

async function save() {
  if (!form.recipient || !form.country || !form.city || !form.address1) return ElMessage.warning('请填写收件人、国家、城市、地址')
  if (form.items.some((i) => !i.myProductId)) return ElMessage.warning('请选择产品')
  const body: any = { ...form }
  for (const k of Object.keys(body)) if (body[k] === '' || body[k] == null) delete body[k]
  saving.value = true
  try {
    await api.post('/orders', body)
    ElMessage.success('订单已创建，付款后会进入生产')
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="visible" title="新建订单" width="820px" @close="emit('close')">
    <el-form label-width="90px">
      <el-divider content-position="left">商品</el-divider>
      <div v-for="(it, i) in form.items" :key="i" class="item-row">
        <el-select v-model="it.myProductId" filterable placeholder="选择我的产品" style="width: 280px" @change="onProduct(it)">
          <el-option v-for="p in products" :key="p.id" :label="`${p.name}（${p.code}）`" :value="p.id" />
        </el-select>
        <el-select v-model="it.colorName" placeholder="颜色" style="width: 130px"><el-option v-for="c in prod(it.myProductId)?.colors ?? []" :key="c" :label="c" :value="c" /></el-select>
        <el-select v-model="it.sizeName" placeholder="尺码" style="width: 100px"><el-option v-for="s in prod(it.myProductId)?.sizes ?? []" :key="s" :label="s" :value="s" /></el-select>
        <el-input-number v-model="it.quantity" :min="1" :max="999" style="width: 110px" />
        <el-button link type="danger" :disabled="form.items.length === 1" @click="form.items.splice(i, 1)">删除</el-button>
      </div>
      <el-button link type="primary" @click="form.items.push({ myProductId: undefined, colorName: '', sizeName: '', quantity: 1 })">+ 添加商品</el-button>
      <div v-if="!products.length" class="muted">还没有产品，请先到「选品 → 设计器」做好产品。</div>

      <el-divider content-position="left">来源</el-divider>
      <el-row :gutter="12">
        <el-col :span="8"><el-form-item label="店铺"><el-select v-model="form.shopId" clearable placeholder="不选" @change="onShop"><el-option v-for="s in shops" :key="s.id" :label="s.name" :value="s.id" /></el-select></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="平台"><el-select v-model="form.platform"><el-option v-for="p in platforms" :key="p" :label="p" :value="p" /></el-select></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="平台单号"><el-input v-model="form.externalNo" /></el-form-item></el-col>
      </el-row>

      <el-divider content-position="left">收件人</el-divider>
      <el-row :gutter="12">
        <el-col :span="8"><el-form-item label="姓名" required><el-input v-model="form.recipient" /></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="电话"><el-input v-model="form.phone" /></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="国家" required><el-input v-model="form.country" placeholder="US" /></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="州/省"><el-input v-model="form.state" /></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="城市" required><el-input v-model="form.city" /></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="邮编"><el-input v-model="form.postcode" /></el-form-item></el-col>
        <el-col :span="12"><el-form-item label="地址1" required><el-input v-model="form.address1" /></el-form-item></el-col>
        <el-col :span="12"><el-form-item label="地址2"><el-input v-model="form.address2" /></el-form-item></el-col>
        <el-col :span="12"><el-form-item label="物流渠道"><el-input v-model="form.logisticsChannel" placeholder="如 USPS" /></el-form-item></el-col>
        <el-col :span="12"><el-form-item label="备注"><el-input v-model="form.remark" /></el-form-item></el-col>
      </el-row>
    </el-form>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">创建订单</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.item-row { display: flex; gap: 8px; margin-bottom: 8px; align-items: center; }
.muted { color: #909399; font-size: 12px; }
</style>
