<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import ImageUpload from '../../components/ImageUpload.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const isNew = computed(() => route.params.id === 'new')
const readonly = computed(() => !(auth.profile!.accountType === 'PLATFORM' && auth.can('templates:manage')))

interface Surface { name: string; mockupImage?: string; areaX: number; areaY: number; areaW: number; areaH: number; printWidthCm: number; printHeightCm: number; dpi: number }
const form = ref({
  code: '', name: '', enName: '', categoryId: undefined as number | undefined, mainImage: '', material: '', weightGrams: undefined as number | undefined,
  process: '', leadTimeHours: 48, description: '', tags: [] as string[], published: false,
  colors: [] as { name: string; hex: string }[],
  sizes: [] as { name: string }[],
  variants: [] as { colorName: string; sizeName: string; sku: string; price: number; enabled: boolean }[],
  surfaces: [] as Surface[],
})
const categories = ref<any[]>([])
const TAGS = ['新品', '热卖', '促销', '降价']
const saving = ref(false)

onMounted(async () => {
  categories.value = await api.get('/categories')
  if (!isNew.value) {
    const t: any = await api.get(`/templates/${route.params.id}`)
    form.value = {
      ...form.value, ...t,
      enName: t.enName ?? '', mainImage: t.mainImage ?? '', material: t.material ?? '', process: t.process ?? '', description: t.description ?? '',
      weightGrams: t.weightGrams ?? undefined, categoryId: t.categoryId ?? undefined,
      colors: t.colors.map((c: any) => ({ name: c.name, hex: c.hex })),
      sizes: t.sizes.map((s: any) => ({ name: s.name })),
      variants: t.variants.map((v: any) => ({ colorName: v.colorName, sizeName: v.sizeName, sku: v.sku, price: Number(v.price), enabled: v.enabled })),
      surfaces: t.surfaces.map(({ id, templateId, sort, ...s }: any) => s),
    }
  } else {
    addSurface()
  }
})

// ---- 颜色 / 尺码 ----
function addColor() { form.value.colors.push({ name: '', hex: '#ffffff' }) }
const newSize = ref('')
function addSize() {
  const n = newSize.value.trim()
  if (n && !form.value.sizes.some((s) => s.name === n)) form.value.sizes.push({ name: n })
  newSize.value = ''
}

// ---- 变体：颜色 × 尺码，保留已填的价格 ----
const batchPrice = ref<number>()
function generateVariants() {
  const old = new Map(form.value.variants.map((v) => [`${v.colorName}|${v.sizeName}`, v]))
  const code = form.value.code || 'SKU'
  form.value.variants = form.value.colors.filter((c) => c.name).flatMap((c) =>
    form.value.sizes.map((s) => old.get(`${c.name}|${s.name}`) ?? {
      colorName: c.name, sizeName: s.name, sku: `${code}-${c.name.replace(/\s/g, '').toUpperCase()}-${s.name}`, price: batchPrice.value ?? 0, enabled: true,
    }),
  )
}
function applyBatchPrice() {
  if (batchPrice.value == null) return
  form.value.variants.forEach((v) => (v.price = batchPrice.value!))
}

// ---- 印刷面 ----
function addSurface() {
  const n = form.value.surfaces.length
  form.value.surfaces.push({ name: n ? 'B面' : 'A面', mockupImage: '', areaX: 250, areaY: 200, areaW: 300, areaH: 380, printWidthCm: 31, printHeightCm: 39, dpi: 150 })
}
// 可印区域预览：底图按 300px 宽显示
const PREVIEW = 300
const natural = ref<Record<number, { w: number; h: number }>>({})
function onMockupLoad(i: number, e: Event) {
  const img = e.target as HTMLImageElement
  natural.value[i] = { w: img.naturalWidth, h: img.naturalHeight }
}
function areaStyle(i: number, s: Surface) {
  const n = natural.value[i]
  if (!n) return { display: 'none' }
  const k = PREVIEW / n.w
  return { left: s.areaX * k + 'px', top: s.areaY * k + 'px', width: s.areaW * k + 'px', height: s.areaH * k + 'px' }
}
const printPx = (s: Surface) => `${Math.round((s.printWidthCm / 2.54) * s.dpi)} × ${Math.round((s.printHeightCm / 2.54) * s.dpi)} px`

async function save() {
  const f = form.value
  if (!f.code || !f.name) return ElMessage.warning('请填写产品编码和名称')
  if (!f.variants.length) generateVariants()
  if (f.surfaces.some((s) => !s.mockupImage)) return ElMessage.warning('每个印刷面都要上传底图')
  saving.value = true
  try {
    const body = { ...f, mainImage: f.mainImage || f.surfaces[0]?.mockupImage || undefined, enName: f.enName || undefined, material: f.material || undefined, process: f.process || undefined, description: f.description || undefined }
    if (isNew.value) await api.post('/templates', body)
    else await api.put(`/templates/${route.params.id}`, body)
    ElMessage.success('已保存')
    router.push('/products/templates')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="page">
    <el-form label-width="100px" :disabled="readonly">
      <div class="card section">
        <h3>基本资料</h3>
        <el-row :gutter="16">
          <el-col :span="16">
            <el-form-item label="产品编码"><el-input v-model="form.code" placeholder="如 TS-001" /></el-form-item>
            <el-form-item label="中文名称"><el-input v-model="form.name" /></el-form-item>
            <el-form-item label="英文名称"><el-input v-model="form.enName" /></el-form-item>
            <el-form-item label="分类">
              <el-select v-model="form.categoryId" clearable placeholder="选择分类"><el-option v-for="c in categories" :key="c.id" :label="c.name" :value="c.id" /></el-select>
            </el-form-item>
            <el-form-item label="材质 / 重量">
              <el-input v-model="form.material" placeholder="如 棉" style="width: 160px" />
              <el-input-number v-model="form.weightGrams" :min="0" placeholder="克" style="margin-left: 8px" /> <span class="muted">&nbsp;克</span>
            </el-form-item>
            <el-form-item label="生产工艺"><el-input v-model="form.process" placeholder="如 DTF / DTG / 热转印" style="width: 240px" /></el-form-item>
            <el-form-item label="生产周期"><el-input-number v-model="form.leadTimeHours" :min="1" /> <span class="muted">&nbsp;小时</span></el-form-item>
            <el-form-item label="标签">
              <el-checkbox-group v-model="form.tags"><el-checkbox v-for="t in TAGS" :key="t" :value="t">{{ t }}</el-checkbox></el-checkbox-group>
            </el-form-item>
            <el-form-item label="上架"><el-switch v-model="form.published" /> <span class="muted">&nbsp;上架后商户在「选品」里能看到</span></el-form-item>
            <el-form-item label="产品说明"><el-input v-model="form.description" type="textarea" :rows="3" /></el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="主图" label-width="50px"><ImageUpload v-model="form.mainImage" :size="180" /></el-form-item>
            <div class="muted" style="padding-left: 50px">不传则用第一个印刷面的底图</div>
          </el-col>
        </el-row>
      </div>

      <div class="card section">
        <h3>颜色和尺码</h3>
        <el-form-item label="颜色">
          <div class="chips">
            <div v-for="(c, i) in form.colors" :key="i" class="chip">
              <el-color-picker v-model="c.hex" size="small" />
              <el-input v-model="c.name" size="small" placeholder="颜色名" style="width: 110px" />
              <el-button v-if="!readonly" link type="danger" @click="form.colors.splice(i, 1)">×</el-button>
            </div>
            <el-button v-if="!readonly" size="small" @click="addColor">+ 颜色</el-button>
          </div>
        </el-form-item>
        <el-form-item label="尺码">
          <el-tag v-for="(s, i) in form.sizes" :key="s.name" :closable="!readonly" style="margin-right: 6px" @close="form.sizes.splice(i, 1)">{{ s.name }}</el-tag>
          <el-input v-if="!readonly" v-model="newSize" size="small" placeholder="输入后回车" style="width: 120px" @keyup.enter="addSize" />
        </el-form-item>
      </div>

      <div class="card section">
        <h3>变体价格 <span class="muted">（颜色 × 尺码）</span></h3>
        <div v-if="!readonly" class="toolbar">
          <el-button @click="generateVariants">按颜色和尺码生成变体</el-button>
          <el-input-number v-model="batchPrice" :min="0" :precision="2" placeholder="统一价格" />
          <el-button @click="applyBatchPrice">全部设为这个价格</el-button>
        </div>
        <el-table :data="form.variants" size="small" border max-height="360">
          <el-table-column prop="colorName" label="颜色" width="140" />
          <el-table-column prop="sizeName" label="尺码" width="100" />
          <el-table-column label="SKU"><template #default="{ row }"><el-input v-model="row.sku" size="small" /></template></el-table-column>
          <el-table-column label="价格 (¥)" width="160"><template #default="{ row }"><el-input-number v-model="row.price" size="small" :min="0" :precision="2" /></template></el-table-column>
          <el-table-column label="启用" width="80"><template #default="{ row }"><el-switch v-model="row.enabled" size="small" /></template></el-table-column>
        </el-table>
      </div>

      <div class="card section">
        <h3>印刷面 <span class="muted">（设计器里的 A面 / B面）</span></h3>
        <div v-for="(s, i) in form.surfaces" :key="i" class="surface">
          <div class="preview">
            <template v-if="s.mockupImage">
              <img :src="s.mockupImage" :style="{ width: PREVIEW + 'px' }" @load="onMockupLoad(i, $event)" />
              <div class="area" :style="areaStyle(i, s)">可印区域</div>
            </template>
            <ImageUpload v-else v-model="s.mockupImage" :size="PREVIEW" />
          </div>
          <div style="flex: 1">
            <el-form-item label="名称"><el-input v-model="s.name" style="width: 200px" /></el-form-item>
            <el-form-item label="底图">
              <ImageUpload v-model="s.mockupImage" :size="60" />
              <span class="muted" style="margin-left: 8px">白色产品图、透明背景，设计器会按颜色上色</span>
            </el-form-item>
            <el-form-item label="可印区域">
              X <el-input-number v-model="s.areaX" :min="0" size="small" controls-position="right" style="width: 100px" />
              Y <el-input-number v-model="s.areaY" :min="0" size="small" controls-position="right" style="width: 100px" />
              宽 <el-input-number v-model="s.areaW" :min="1" size="small" controls-position="right" style="width: 100px" />
              高 <el-input-number v-model="s.areaH" :min="1" size="small" controls-position="right" style="width: 100px" />
              <div class="muted" style="width: 100%">底图上的像素位置（底图原始尺寸 {{ natural[i] ? natural[i].w + '×' + natural[i].h : '-' }}）</div>
            </el-form-item>
            <el-form-item label="印刷尺寸">
              <el-input-number v-model="s.printWidthCm" :min="0.1" :precision="1" size="small" /> ×
              <el-input-number v-model="s.printHeightCm" :min="0.1" :precision="1" size="small" /> cm，
              <el-input-number v-model="s.dpi" :min="72" :max="600" size="small" /> DPI
              <div class="muted" style="width: 100%">生产稿尺寸 {{ printPx(s) }}</div>
            </el-form-item>
            <el-button v-if="!readonly && form.surfaces.length > 1" type="danger" link @click="form.surfaces.splice(i, 1)">删除这个印刷面</el-button>
          </div>
        </div>
        <el-button v-if="!readonly" @click="addSurface">+ 印刷面</el-button>
      </div>
    </el-form>

    <div class="footer">
      <el-button @click="router.push('/products/templates')">返回</el-button>
      <el-button v-if="!readonly" type="primary" :loading="saving" @click="save">保存</el-button>
    </div>
  </div>
</template>

<style scoped>
.section { margin-bottom: 12px; }
h3 { margin: 0 0 16px; font-size: 16px; }
.muted { color: #909399; font-size: 12px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.chip { display: flex; gap: 4px; align-items: center; border: 1px solid #ebeef5; padding: 4px 6px; border-radius: 6px; }
.surface { display: flex; gap: 24px; border: 1px solid #ebeef5; border-radius: 8px; padding: 16px; margin-bottom: 12px; }
.preview { position: relative; align-self: flex-start; background: #f2f3f5; }
.preview img { display: block; }
.area { position: absolute; border: 2px dashed #f56c6c; color: #f56c6c; font-size: 12px; display: flex; align-items: center; justify-content: center; background: rgba(245, 108, 108, 0.06); pointer-events: none; }
.footer { position: sticky; bottom: 0; background: #fff; padding: 12px 16px; text-align: right; border-top: 1px solid #ebeef5; margin: 0 -16px -16px; }
</style>
