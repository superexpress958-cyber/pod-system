<script setup lang="ts">
/** 单张图片上传，v-model 是图片 URL */
import { ref } from 'vue'
import { api } from '../api'

const model = defineModel<string | undefined | null>()
const props = withDefaults(defineProps<{ size?: number }>(), { size: 120 })
const loading = ref(false)
const input = ref<HTMLInputElement>()

async function onPick(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  loading.value = true
  try {
    const fd = new FormData()
    fd.append('file', f)
    const r: any = await api.post('/files', fd)
    model.value = r.url
  } finally {
    loading.value = false
    if (input.value) input.value.value = ''
  }
}
</script>

<template>
  <div class="iu" :style="{ width: props.size + 'px', height: props.size + 'px' }" v-loading="loading" @click="input?.click()">
    <img v-if="model" :src="model" />
    <span v-else>+ 上传图片</span>
    <input ref="input" type="file" accept="image/*" hidden @change="onPick" />
  </div>
</template>

<style scoped>
.iu { border: 1px dashed #c0c4cc; border-radius: 6px; display: flex; align-items: center; justify-content: center; cursor: pointer; overflow: hidden; background: #fafafa; color: #909399; font-size: 12px; }
.iu img { max-width: 100%; max-height: 100%; }
.iu:hover { border-color: #409eff; }
</style>
