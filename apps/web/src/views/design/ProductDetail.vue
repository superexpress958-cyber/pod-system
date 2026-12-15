<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const t = ref<any>(null)
const color = ref('')
const size = ref('')
const image = ref('')

onMounted(async () => {
  t.value = await api.get(`/catalog/${route.params.id}`)
  color.value = t.value.colors[0]?.name ?? ''
  size.value = t.value.sizes[0]?.name ?? ''
  image.value = t.value.mainImage || t.value.surfaces[0]?.mockupImage
})
const images = computed(() => {
  if (!t.value) return []
  return [...new Set([t.value.mainImage, ...t.value.surfaces.map((s: any) => s.mockupImage)].filter(Boolean))]
})
const variant = computed(() => t.value?.variants.find((v: any) => v.colorName === color.value && v.sizeName === size.value))
const colorHex = computed(() => t.value?.colors.find((c: any) => c.name === color.value)?.hex ?? '#fff')
const canDesign = computed(() => auth.can('designer:view'))
function design(singleColor: boolean) {
  router.push({ path: '/design/editor', query: { templateId: t.value.id, ...(singleColor ? { color: color.value } : {}) } })
}
</script>

<template>
  <div class="page" v-if="t">
    <div class="card">
      <el-breadcrumb separator=">" style="margin-bottom: 16px">
        <el-breadcrumb-item :to="{ path: '/design/choose-product' }">选品</el-breadcrumb-item>
        <el-breadcrumb-item>{{ t.category?.name || '未分类' }}</el-breadcrumb-item>
      </el-breadcrumb>
      <div class="wrap">
        <div class="gallery">
          <div class="thumbs">
            <img v-for="im in images" :key="im" :src="im" :class="{ on: im === image }" @click="image = im" />
          </div>
          <div class="big" :style="{ background: colorHex }"><img :src="image" class="tint" /></div>
        </div>
        <div class="info">
          <h2>{{ t.name }}</h2>
          <div class="row price">售价 <b>¥{{ variant ? Number(variant.price).toFixed(2) : '-' }}</b> <span class="muted">SKU {{ variant?.sku }}</span></div>
          <div class="row attrs">
            <div><b>{{ t.material || '-' }}</b><span>材质</span></div>
            <div><b>{{ t.weightGrams ? t.weightGrams + '克' : '-' }}</b><span>重量</span></div>
            <div><b>{{ t.process || '-' }}</b><span>生产工艺</span></div>
            <div><b>{{ t.leadTimeHours }}小时</b><span>发货周期</span></div>
          </div>
          <div class="row"><span class="label">颜色</span>
            <div class="opts">
              <div v-for="c in t.colors" :key="c.name" class="color" :class="{ on: c.name === color }" @click="color = c.name">
                <i :style="{ background: c.hex }" />{{ c.name }}
              </div>
            </div>
          </div>
          <div class="row"><span class="label">尺码</span>
            <div class="opts"><el-check-tag v-for="s in t.sizes" :key="s.name" :checked="s.name === size" @change="size = s.name">{{ s.name }}</el-check-tag></div>
          </div>
          <div class="row" v-if="canDesign">
            <el-button type="primary" size="large" @click="design(false)">单个设计</el-button>
            <el-button size="large" @click="design(true)">单颜色设计</el-button>
          </div>
          <el-divider />
          <h4>设计说明</h4>
          <div v-for="s in t.surfaces" :key="s.id" class="muted">{{ s.name }}：设计区域 {{ s.printWidthCm }} × {{ s.printHeightCm }} cm，{{ s.dpi }} DPI</div>
          <p v-if="t.description" style="white-space: pre-wrap">{{ t.description }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wrap { display: flex; gap: 32px; flex-wrap: wrap; }
.gallery { display: flex; gap: 12px; }
.thumbs { display: flex; flex-direction: column; gap: 8px; }
.thumbs img { width: 64px; height: 64px; object-fit: contain; border: 2px solid transparent; border-radius: 4px; cursor: pointer; background: #f5f7fa; }
.thumbs img.on { border-color: #409eff; }
.big { width: 420px; height: 420px; border-radius: 8px; display: flex; align-items: center; justify-content: center; }
.big img { max-width: 100%; max-height: 100%; mix-blend-mode: multiply; }
.info { flex: 1; min-width: 320px; }
h2 { margin: 0 0 16px; }
.row { margin-bottom: 18px; display: flex; gap: 12px; align-items: flex-start; }
.price b { color: #f56c6c; font-size: 26px; }
.attrs { gap: 32px; }
.attrs div { display: flex; flex-direction: column; }
.attrs span { color: #909399; font-size: 12px; }
.label { width: 40px; color: #909399; padding-top: 4px; }
.opts { display: flex; flex-wrap: wrap; gap: 8px; flex: 1; }
.color { display: flex; align-items: center; gap: 6px; border: 1px solid #dcdfe6; border-radius: 16px; padding: 3px 10px 3px 4px; cursor: pointer; font-size: 13px; }
.color.on { border-color: #409eff; color: #409eff; }
.color i { width: 18px; height: 18px; border-radius: 50%; border: 1px solid #dcdfe6; }
.muted { color: #909399; font-size: 13px; }
</style>
