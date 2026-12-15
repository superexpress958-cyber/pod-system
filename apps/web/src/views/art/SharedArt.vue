<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api } from '../../api'

const q = reactive({ keyword: '', page: 1, pageSize: 40 })
const items = ref<any[]>([])
const total = ref(0)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/art/shared', { params: q })
    items.value = r.items
    total.value = r.total
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="素材名称" clearable style="width: 200px" @keyup.enter="load" />
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
        <span class="muted">大家共享出来的素材，可以在设计器里直接使用</span>
      </div>
      <div v-loading="loading" class="grid">
        <div v-for="img in items" :key="img.id" class="item">
          <div class="thumb"><img :src="img.url" loading="lazy" /></div>
          <div class="name" :title="img.name">{{ img.name }}</div>
        </div>
        <el-empty v-if="!loading && !items.length" description="共享素材库还是空的" style="grid-column: 1 / -1" />
      </div>
      <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>
  </div>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; min-height: 200px; }
.thumb { aspect-ratio: 1; display: flex; align-items: center; justify-content: center; border-radius: 6px; overflow: hidden; background: repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 50% / 16px 16px; }
.thumb img { max-width: 100%; max-height: 100%; }
.name { font-size: 12px; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.muted { color: #909399; font-size: 12px; }
</style>
