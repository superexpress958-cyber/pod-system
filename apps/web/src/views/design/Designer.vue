<script setup lang="ts">
/**
 * 设计器：一个 Fabric.js 画布，按印刷面（A面/B面…）切换。
 * - 画布固定 600×600 逻辑尺寸，产品底图等比缩放放进去，所以保存的坐标在不同电脑上一致。
 * - 背景色 = 当前预览颜色，底图用“正片叠底”叠在上面，模拟不同颜色的产品。
 * - 设计图层都裁剪在可印区域里；保存时：
 *     效果图 = 整个画布（带产品底图），
 *     生产稿 = 只导出可印区域、透明背景、按实际印刷尺寸和 DPI 放大。
 */
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Canvas, FabricImage, FabricObject, IText, Rect, util } from 'fabric'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const SIZE = 600
const route = useRoute()
const router = useRouter()
const auth = useAuth()

const template = ref<any>(null)
const productId = ref<number | null>(null)
const name = ref('')
const colors = ref<string[]>([])
const sizes = ref<string[]>([])
const previewColor = ref('')
const activeSurfaceId = ref<number>(0)
const saving = ref(false)

// 每个印刷面的设计（Fabric 对象 JSON）和撤销栈
const states = reactive<Record<number, any[]>>({})
const history = reactive<Record<number, { undo: string[]; redo: string[] }>>({})

const canvasEl = ref<HTMLCanvasElement>()
const canvas = shallowRef<Canvas>()
let areaClip: Rect | null = null
let overlay: Rect | null = null
let restoring = false

const surface = computed(() => template.value?.surfaces.find((s: any) => s.id === activeSurfaceId.value))
const colorHex = computed(() => template.value?.colors.find((c: any) => c.name === previewColor.value)?.hex ?? '#ffffff')
const selection = shallowRef<FabricObject | null>(null)

// ---------- 加载 ----------
onMounted(async () => {
  let tplId = Number(route.query.templateId)
  let existing: any = null
  if (route.query.productId) {
    existing = await api.get(`/my-products/${route.query.productId}`)
    productId.value = existing.id
    tplId = existing.templateId
  }
  if (!tplId) {
    ElMessage.warning('请先在「选品」里选一个产品')
    router.replace('/design/choose-product')
    return
  }
  template.value = await api.get(`/catalog/${tplId}`)
  const t = template.value
  if (existing) {
    name.value = existing.name
    colors.value = [...existing.colors]
    sizes.value = [...existing.sizes]
    for (const d of existing.designs) states[d.surfaceId] = d.canvas?.objects ?? []
  } else {
    name.value = t.name
    const c = route.query.color as string | undefined
    colors.value = c ? [c] : t.colors.map((x: any) => x.name)
    sizes.value = t.sizes.map((x: any) => x.name)
  }
  for (const s of t.surfaces) {
    states[s.id] ??= []
    history[s.id] = { undo: [], redo: [] }
  }
  previewColor.value = colors.value[0] ?? t.colors[0]?.name
  await nextTick()
  const c = new Canvas(canvasEl.value!, { width: SIZE, height: SIZE, preserveObjectStacking: true, controlsAboveOverlay: true })
  canvas.value = markRaw(c)
  c.on('selection:created', (e) => (selection.value = e.selected?.[0] ?? null))
  c.on('selection:updated', (e) => (selection.value = e.selected?.[0] ?? null))
  c.on('selection:cleared', () => (selection.value = null))
  c.on('object:modified', snapshot)
  window.addEventListener('keydown', onKey)
  await switchSurface(t.surfaces[0].id)
  loadArt()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  canvas.value?.dispose()
})

// ---------- 印刷面 ----------
function designObjects() {
  return canvas.value!.getObjects().filter((o) => o !== overlay)
}
function serialize() {
  return designObjects().map((o) => {
    const j: any = o.toObject(['artId'])
    delete j.clipPath
    return j
  })
}
function saveCurrent() {
  if (activeSurfaceId.value) states[activeSurfaceId.value] = serialize()
}

async function switchSurface(id: number) {
  const c = canvas.value!
  saveCurrent()
  activeSurfaceId.value = id
  const s = surface.value
  restoring = true
  c.clear()
  // 底图
  const bg = await FabricImage.fromURL(s.mockupImage, { crossOrigin: 'anonymous' })
  const k = Math.min(SIZE / bg.width, SIZE / bg.height)
  const ox = (SIZE - bg.width * k) / 2
  const oy = (SIZE - bg.height * k) / 2
  bg.set({ scaleX: k, scaleY: k, left: ox, top: oy, originX: 'left', originY: 'top', globalCompositeOperation: 'multiply' })
  c.backgroundImage = bg
  c.backgroundColor = colorHex.value
  // 可印区域
  const area = { left: ox + s.areaX * k, top: oy + s.areaY * k, width: s.areaW * k, height: s.areaH * k }
  areaClip = new Rect({ ...area, originX: 'left', originY: 'top', absolutePositioned: true })
  overlay = new Rect({
    ...area, originX: 'left', originY: 'top', fill: 'transparent', stroke: '#f56c6c', strokeDashArray: [6, 4], strokeWidth: 1,
    selectable: false, evented: false, excludeFromExport: true, strokeUniform: true,
  })
  const objs = await util.enlivenObjects<FabricObject>(states[id] ?? [])
  for (const o of objs) {
    o.clipPath = areaClip
    c.add(o)
  }
  c.add(overlay)
  restoring = false
  c.requestRenderAll()
}

function areaRect() {
  return { left: areaClip!.left, top: areaClip!.top, width: areaClip!.width, height: areaClip!.height }
}

function setPreviewColor(name: string) {
  previewColor.value = name
  canvas.value!.backgroundColor = colorHex.value
  canvas.value!.requestRenderAll()
}

// ---------- 撤销 / 重做 ----------
function snapshot() {
  if (restoring) return
  const h = history[activeSurfaceId.value]
  h.undo.push(JSON.stringify(states[activeSurfaceId.value] ?? []))
  if (h.undo.length > 50) h.undo.shift()
  h.redo = []
  saveCurrent()
}
async function undo() {
  const h = history[activeSurfaceId.value]
  const prev = h.undo.pop()
  if (prev == null) return
  h.redo.push(JSON.stringify(serialize()))
  states[activeSurfaceId.value] = JSON.parse(prev)
  activeSurfaceId.value && (await reload())
}
async function redo() {
  const h = history[activeSurfaceId.value]
  const next = h.redo.pop()
  if (next == null) return
  h.undo.push(JSON.stringify(serialize()))
  states[activeSurfaceId.value] = JSON.parse(next)
  await reload()
}
async function reload() {
  const id = activeSurfaceId.value
  const keep = states[id]
  activeSurfaceId.value = 0 // 防止 switchSurface 覆盖
  states[id] = keep
  await switchSurface(id)
}

// ---------- 添加图层 ----------
function bringOverlayFront() {
  overlay && canvas.value!.bringObjectToFront(overlay)
}
async function addImage(url: string, artId?: number) {
  const c = canvas.value!
  snapshot()
  const img = await FabricImage.fromURL(url, { crossOrigin: 'anonymous' })
  const a = areaRect()
  const k = Math.min(a.width / img.width, a.height / img.height)
  img.set({ scaleX: k, scaleY: k, left: a.left + a.width / 2, top: a.top + a.height / 2, originX: 'center', originY: 'center', clipPath: areaClip })
  ;(img as any).artId = artId
  c.add(img)
  bringOverlayFront()
  c.setActiveObject(img)
  c.requestRenderAll()
  saveCurrent()
}
function addText() {
  const c = canvas.value!
  snapshot()
  const a = areaRect()
  const t = new IText('双击编辑文字', {
    left: a.left + a.width / 2, top: a.top + a.height / 2, originX: 'center', originY: 'center',
    fontSize: 28, fill: '#000000', fontFamily: 'sans-serif', clipPath: areaClip ?? undefined,
  })
  c.add(t)
  bringOverlayFront()
  c.setActiveObject(t)
  c.requestRenderAll()
  saveCurrent()
}

// ---------- 图层操作 ----------
function act(fn: (o: FabricObject, c: Canvas) => void) {
  const c = canvas.value!
  const o = c.getActiveObject()
  if (!o) return ElMessage.info('先选中一个图层')
  snapshot()
  fn(o, c)
  o.setCoords()
  bringOverlayFront()
  c.requestRenderAll()
  saveCurrent()
}
const toFront = () => act((o, c) => c.bringObjectToFront(o))
const toBack = () => act((o, c) => c.sendObjectToBack(o))
const forward = () => act((o, c) => c.bringObjectForward(o))
const backward = () => act((o, c) => c.sendObjectBackwards(o))
async function duplicate() {
  const c = canvas.value!
  const o = c.getActiveObject()
  if (!o) return ElMessage.info('先选中一个图层')
  snapshot()
  const copy = await o.clone(['artId'])
  copy.set({ left: (o.left ?? 0) + 15, top: (o.top ?? 0) + 15, clipPath: areaClip })
  c.add(copy)
  bringOverlayFront()
  c.setActiveObject(copy)
  c.requestRenderAll()
  saveCurrent()
}
const remove = () => act((o, c) => c.remove(o))
function clearAll() {
  ElMessageBox.confirm('清空当前印刷面上的所有图层？', '清空', { type: 'warning' }).then(() => {
    snapshot()
    designObjects().forEach((o) => canvas.value!.remove(o))
    canvas.value!.requestRenderAll()
    saveCurrent()
  })
}

/** 对齐：相对可印区域 */
function align(kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') {
  act((o) => {
    const a = areaRect()
    const b = o.getBoundingRect()
    const dx = { left: a.left - b.left, right: a.left + a.width - (b.left + b.width), hcenter: a.left + a.width / 2 - (b.left + b.width / 2) }
    const dy = { top: a.top - b.top, bottom: a.top + a.height - (b.top + b.height), vcenter: a.top + a.height / 2 - (b.top + b.height / 2) }
    if (kind in dx) o.set({ left: (o.left ?? 0) + dx[kind as keyof typeof dx] })
    else o.set({ top: (o.top ?? 0) + dy[kind as keyof typeof dy] })
  })
}
const zoom = (f: number) => act((o) => o.set({ scaleX: (o.scaleX ?? 1) * f, scaleY: (o.scaleY ?? 1) * f }))
const rotate = (deg: number) => act((o) => o.rotate(((o.angle ?? 0) + deg + 360) % 360))
const flipX = () => act((o) => o.set({ flipX: !o.flipX }))
const flipY = () => act((o) => o.set({ flipY: !o.flipY }))

/** 填充：铺满区域（可能裁掉边）；适应：完整放进区域；拉伸：变形铺满 */
function fitMode(mode: 'cover' | 'contain' | 'stretch') {
  act((o) => {
    const a = areaRect()
    o.rotate(0)
    const w = o.width ?? 1
    const h = o.height ?? 1
    if (mode === 'stretch') o.set({ scaleX: a.width / w, scaleY: a.height / h })
    else {
      const k = mode === 'cover' ? Math.max(a.width / w, a.height / h) : Math.min(a.width / w, a.height / h)
      o.set({ scaleX: k, scaleY: k })
    }
    o.set({ originX: 'center', originY: 'center', left: a.left + a.width / 2, top: a.top + a.height / 2 })
  })
}

// 文字属性
const isText = computed(() => selection.value instanceof IText)
function setText(prop: 'fill' | 'fontSize' | 'fontWeight', v: any) {
  act((o) => o.set(prop, v))
}

function onKey(e: KeyboardEvent) {
  const tag = (e.target as HTMLElement)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  const c = canvas.value
  if (!c) return
  const o = c.getActiveObject() as any
  if (o?.isEditing) return
  if ((e.key === 'Delete' || e.key === 'Backspace') && o) {
    e.preventDefault()
    remove()
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    e.shiftKey ? redo() : undo()
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault()
    duplicate()
  } else if (o && e.key.startsWith('Arrow')) {
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]!
    o.set({ left: o.left + d[0], top: o.top + d[1] })
    o.setCoords()
    c.requestRenderAll()
    saveCurrent()
  }
}

// ---------- 素材面板 ----------
const artTab = ref<'mine' | 'shared'>('mine')
const artQ = reactive({ keyword: '', folderId: '' as number | '', page: 1, pageSize: 30 })
const folders = ref<any[]>([])
const art = ref<any[]>([])
const artTotal = ref(0)
const artLoading = ref(false)
const canUpload = computed(() => auth.can('designer:manage') || auth.can('my-art:manage'))
const uploadInput = ref<HTMLInputElement>()
async function loadArt() {
  artLoading.value = true
  try {
    if (!folders.value.length && artTab.value === 'mine') folders.value = await api.get('/art/folders')
    const r: any = await api.get(artTab.value === 'mine' ? '/art/images' : '/art/shared', { params: artQ })
    art.value = r.items
    artTotal.value = r.total
  } finally {
    artLoading.value = false
  }
}
async function onUpload(e: Event) {
  const files = [...((e.target as HTMLInputElement).files ?? [])]
  if (uploadInput.value) uploadInput.value.value = ''
  for (const f of files) {
    const fd = new FormData()
    fd.append('file', f)
    const img: any = await api.post('/art/images', fd)
    await addImage(img.url, img.id)
  }
  artTab.value = 'mine'
  artQ.page = 1
  loadArt()
}

// ---------- 保存 ----------
function dataUrlToBlob(d: string) {
  const [head, b64] = d.split(',')
  const mime = head.match(/:(.*?);/)![1]
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: mime })
}
async function uploadDataUrl(d: string, filename: string) {
  const fd = new FormData()
  fd.append('file', dataUrlToBlob(d), filename)
  const r: any = await api.post('/files', fd)
  return r.url as string
}
/** 导出当前印刷面：效果图 + 生产稿 */
function exportCurrent() {
  const c = canvas.value!
  const s = surface.value
  c.discardActiveObject()
  const preview = c.toDataURL({ format: 'png', multiplier: 1 })
  // 生产稿：去掉背景和虚线框，只导出可印区域并按印刷尺寸放大
  const bgImg = c.backgroundImage
  const bgColor = c.backgroundColor
  c.backgroundImage = undefined
  c.backgroundColor = ''
  overlay!.visible = false
  const a = areaRect()
  const targetW = Math.round((s.printWidthCm / 2.54) * s.dpi)
  const print = c.toDataURL({ format: 'png', left: a.left, top: a.top, width: a.width, height: a.height, multiplier: targetW / a.width })
  c.backgroundImage = bgImg
  c.backgroundColor = bgColor
  overlay!.visible = true
  c.requestRenderAll()
  return { preview, print }
}

async function save() {
  if (!name.value.trim()) return ElMessage.warning('请填写产品名称')
  if (!colors.value.length || !sizes.value.length) return ElMessage.warning('至少选一个颜色和一个尺码')
  saveCurrent()
  const used = template.value.surfaces.filter((s: any) => (states[s.id] ?? []).length)
  if (!used.length) return ElMessage.warning('还没有放任何设计')
  saving.value = true
  const back = activeSurfaceId.value
  try {
    const designs = []
    for (const s of template.value.surfaces) {
      const objects = states[s.id] ?? []
      if (!objects.length) {
        designs.push({ surfaceId: s.id, canvas: { objects: [] } })
        continue
      }
      await switchSurface(s.id)
      const { preview, print } = exportCurrent()
      const [previewUrl, printFileUrl] = await Promise.all([uploadDataUrl(preview, 'preview.png'), uploadDataUrl(print, 'print.png')])
      designs.push({ surfaceId: s.id, canvas: { version: 1, size: SIZE, objects }, previewUrl, printFileUrl })
    }
    const body = { templateId: template.value.id, name: name.value.trim(), colors: colors.value, sizes: sizes.value, designs }
    if (productId.value) await api.put(`/my-products/${productId.value}`, body)
    else productId.value = ((await api.post('/my-products', body)) as any).id
    ElMessage.success('设计已保存到「我的产品」')
    await switchSurface(back)
  } catch (e) {
    await switchSurface(back).catch(() => {})
    throw e
  } finally {
    saving.value = false
  }
}
const canSave = computed(() => auth.can('designer:manage'))
const surfaceHasDesign = (id: number) => (id === activeSurfaceId.value ? designObjects().length : (states[id] ?? []).length) > 0
</script>

<template>
  <div class="designer" v-if="template">
    <!-- 左：素材 -->
    <div class="panel left">
      <el-tabs v-model="artTab" @tab-change="artQ.page = 1; loadArt()">
        <el-tab-pane label="我的素材" name="mine" />
        <el-tab-pane label="共享素材" name="shared" />
      </el-tabs>
      <div class="toolbar">
        <el-select v-if="artTab === 'mine'" v-model="artQ.folderId" placeholder="全部文件夹" clearable size="small" style="width: 110px" @change="artQ.page = 1; loadArt()">
          <el-option label="未分类" :value="0" />
          <el-option v-for="f in folders" :key="f.id" :label="f.name" :value="f.id" />
        </el-select>
        <el-input v-model="artQ.keyword" placeholder="搜索" size="small" clearable style="width: 110px" @keyup.enter="artQ.page = 1; loadArt()" />
      </div>
      <div v-loading="artLoading" class="art-grid">
        <div v-if="canUpload && artTab === 'mine'" class="art add" @click="uploadInput?.click()">＋<small>上传图片</small></div>
        <input ref="uploadInput" type="file" accept="image/*" multiple hidden @change="onUpload" />
        <div v-for="a in art" :key="a.id" class="art" :title="a.name + '（点击添加到画布）'" @click="addImage(a.url, a.id)"><img :src="a.url" loading="lazy" /></div>
      </div>
      <el-pagination small layout="prev, pager, next" :total="artTotal" v-model:current-page="artQ.page" :page-size="artQ.pageSize" @current-change="loadArt" />
    </div>

    <!-- 中：画布 -->
    <div class="center">
      <div class="tools">
        <el-button-group>
          <el-button size="small" @click="undo">撤销</el-button>
          <el-button size="small" @click="redo">重做</el-button>
        </el-button-group>
        <el-button size="small" @click="addText">添加文字</el-button>
        <el-button-group>
          <el-button size="small" @click="toFront">置顶</el-button>
          <el-button size="small" @click="toBack">置底</el-button>
          <el-button size="small" @click="forward">上移</el-button>
          <el-button size="small" @click="backward">下移</el-button>
          <el-button size="small" @click="duplicate">复制</el-button>
          <el-button size="small" type="danger" plain @click="remove">删除</el-button>
        </el-button-group>
        <el-button size="small" type="danger" link @click="clearAll">清空全部</el-button>
      </div>
      <div class="tools">
        <el-button-group>
          <el-button size="small" @click="align('left')">左对齐</el-button>
          <el-button size="small" @click="align('hcenter')">水平居中</el-button>
          <el-button size="small" @click="align('right')">右对齐</el-button>
          <el-button size="small" @click="align('top')">上对齐</el-button>
          <el-button size="small" @click="align('vcenter')">垂直居中</el-button>
          <el-button size="small" @click="align('bottom')">下对齐</el-button>
        </el-button-group>
        <el-button-group>
          <el-button size="small" @click="zoom(1.1)">放大</el-button>
          <el-button size="small" @click="zoom(1 / 1.1)">缩小</el-button>
          <el-button size="small" @click="rotate(-45)">↺45°</el-button>
          <el-button size="small" @click="rotate(45)">↻45°</el-button>
          <el-button size="small" @click="flipX">水平翻转</el-button>
          <el-button size="small" @click="flipY">垂直翻转</el-button>
        </el-button-group>
        <el-button-group>
          <el-button size="small" @click="fitMode('cover')">填充</el-button>
          <el-button size="small" @click="fitMode('contain')">适应</el-button>
          <el-button size="small" @click="fitMode('stretch')">拉伸</el-button>
        </el-button-group>
      </div>
      <div v-if="isText" class="tools">
        文字：
        <el-color-picker size="small" :model-value="(selection as any).fill" @change="(v: any) => setText('fill', v)" />
        <el-input-number size="small" :min="6" :max="300" :model-value="(selection as any).fontSize" @change="(v: any) => setText('fontSize', v)" />
        <el-button size="small" @click="setText('fontWeight', (selection as any).fontWeight === 'bold' ? 'normal' : 'bold')">加粗</el-button>
      </div>
      <div class="stage">
        <div class="surfaces">
          <div v-for="s in template.surfaces" :key="s.id" class="sf" :class="{ on: s.id === activeSurfaceId }" @click="s.id !== activeSurfaceId && switchSurface(s.id)">
            {{ s.name }}<i v-if="surfaceHasDesign(s.id)" class="dot" />
          </div>
        </div>
        <div class="canvas-wrap"><canvas ref="canvasEl" /></div>
      </div>
      <div class="muted" v-if="surface">
        红色虚线内是可印区域（{{ surface.printWidthCm }} × {{ surface.printHeightCm }} cm，生产稿 {{ Math.round((surface.printWidthCm / 2.54) * surface.dpi) }} × {{ Math.round((surface.printHeightCm / 2.54) * surface.dpi) }} px）。
        快捷键：Delete 删除，方向键微调（Shift 加速），Ctrl/⌘+Z 撤销，Ctrl/⌘+D 复制。
      </div>
    </div>

    <!-- 右：产品设置 -->
    <div class="panel right">
      <h4>{{ template.name }}</h4>
      <el-form label-position="top" size="small">
        <el-form-item label="产品名称"><el-input v-model="name" /></el-form-item>
        <el-form-item label="颜色（点色块预览，勾选要生产的颜色）">
          <div class="colors">
            <div v-for="c in template.colors" :key="c.name" class="color" :class="{ on: c.name === previewColor }">
              <i :style="{ background: c.hex }" @click="setPreviewColor(c.name)" />
              <el-checkbox v-model="colors" :value="c.name">{{ c.name }}</el-checkbox>
            </div>
          </div>
        </el-form-item>
        <el-form-item label="尺码">
          <el-checkbox-group v-model="sizes"><el-checkbox v-for="s in template.sizes" :key="s.name" :value="s.name">{{ s.name }}</el-checkbox></el-checkbox-group>
        </el-form-item>
      </el-form>
      <el-button v-if="canSave" type="primary" style="width: 100%" :loading="saving" @click="save">{{ productId ? '保存修改' : '保存设计' }}</el-button>
      <el-button v-if="productId" style="width: 100%; margin: 8px 0 0" @click="router.push('/my-products/list')">去我的产品</el-button>
      <el-button style="width: 100%; margin: 8px 0 0" @click="router.push(`/design/choose-product/${template.id}`)">返回产品详情</el-button>
    </div>
  </div>
</template>

<style scoped>
.designer { display: flex; gap: 12px; padding: 12px; align-items: flex-start; }
.panel { background: #fff; border-radius: 8px; padding: 12px; }
.left { width: 260px; flex-shrink: 0; }
.right { width: 240px; flex-shrink: 0; }
.center { flex: 1; min-width: 640px; }
.toolbar { display: flex; gap: 6px; margin-bottom: 8px; }
.art-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; min-height: 120px; max-height: calc(100vh - 300px); overflow: auto; margin-bottom: 8px; }
.art { aspect-ratio: 1; border-radius: 4px; cursor: pointer; display: flex; align-items: center; justify-content: center; overflow: hidden; background: repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 50% / 12px 12px; border: 1px solid #ebeef5; }
.art:hover { border-color: #409eff; }
.art img { max-width: 100%; max-height: 100%; }
.art.add { flex-direction: column; font-size: 24px; color: #409eff; background: #ecf5ff; }
.art.add small { font-size: 11px; }
.tools { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; align-items: center; font-size: 13px; }
.stage { display: flex; gap: 10px; }
.surfaces { display: flex; flex-direction: column; gap: 8px; }
.sf { width: 64px; height: 56px; border: 1px solid #dcdfe6; border-radius: 6px; background: #fff; display: flex; align-items: center; justify-content: center; font-size: 12px; cursor: pointer; text-align: center; position: relative; padding: 2px; }
.sf.on { border-color: #409eff; color: #409eff; box-shadow: 0 0 0 1px #409eff; }
.dot { position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: #67c23a; }
.canvas-wrap { background: #fff; border-radius: 8px; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06); }
.muted { color: #909399; font-size: 12px; margin-top: 8px; line-height: 1.6; }
h4 { margin: 0 0 12px; }
.colors { display: flex; flex-direction: column; gap: 4px; width: 100%; }
.color { display: flex; align-items: center; gap: 6px; padding: 2px 4px; border-radius: 4px; }
.color.on { background: #ecf5ff; }
.color i { width: 18px; height: 18px; border-radius: 50%; border: 1px solid #dcdfe6; cursor: pointer; flex-shrink: 0; }
</style>
