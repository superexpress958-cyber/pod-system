<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../../api'

const router = useRouter()
const q = reactive({ keyword: '', categoryId: undefined as number | undefined, tag: '', page: 1, pageSize: 24 })
const items = ref<any[]>([])
const total = ref(0)
const categories = ref<any[]>([])
const loading = ref(false)
const TAGS = ['新品', '热卖', '促销', '降价']

async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/catalog', { params: q })
    items.value = r.items
    total.value = r.total
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  categories.value = await api.get('/categories')
  load()
})
function pickCategory(id?: number) {
  q.categoryId = id
  q.page = 1
  load()
}
function pickTag(t: string) {
  q.tag = q.tag === t ? '' : t
  q.page = 1
  load()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <el-input v-model="q.keyword" placeholder="搜索商品" clearable style="width: 260px" @keyup.enter="q.page = 1; load()" @clear="load" />
        <el-button type="primary" @click="q.page = 1; load()">搜索</el-button>
        <el-check-tag v-for="t in TAGS" :key="t" :checked="q.tag === t" @change="pickTag(t)">{{ t }}</el-check-tag>
      </div>
      <div class="cats">
        <span :class="{ on: !q.categoryId }" @click="pickCategory()">全部商品</span>
        <span v-for="c in categories" :key="c.id" :class="{ on: q.categoryId === c.id }" @click="pickCategory(c.id)">{{ c.name }}</span>
      </div>
      <div v-loading="loading" class="grid">
        <div v-for="p in items" :key="p.id" class="goods" @click="router.push(`/design/choose-product/${p.id}`)">
          <div class="img"><img v-if="p.mainImage" :src="p.mainImage" /></div>
          <div class="tags">
            <el-tag size="small" type="warning">{{ p.leadTimeHours }}h发货</el-tag>
            <el-tag v-for="t in p.tags" :key="t" size="small" type="danger">{{ t }}</el-tag>
          </div>
          <div class="name">{{ p.name }}</div>
          <div class="meta">{{ p.sizes[0]?.name }}<template v-if="p.sizes.length > 1"> - {{ p.sizes[p.sizes.length - 1].name }}</template> · {{ p.colors.length }} 色</div>
          <div class="price">¥{{ p.minPrice ?? '-' }}<small> 起</small></div>
        </div>
        <el-empty v-if="!loading && !items.length" description="没有找到商品" style="grid-column: 1 / -1" />
      </div>
      <el-pagination style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>
  </div>
</template>

<style scoped>
.cats { display: flex; gap: 18px; margin: 4px 0 16px; border-bottom: 1px solid #ebeef5; padding-bottom: 10px; }
.cats span { cursor: pointer; color: #606266; }
.cats span.on { color: #409eff; font-weight: 600; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; min-height: 200px; }
.goods { border: 1px solid #ebeef5; border-radius: 8px; padding: 10px; cursor: pointer; transition: box-shadow 0.2s; }
.goods:hover { box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08); }
.img { aspect-ratio: 1; background: #f5f7fa; border-radius: 6px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.img img { max-width: 100%; max-height: 100%; }
.tags { display: flex; gap: 4px; margin: 8px 0 4px; }
.name { font-size: 14px; line-height: 1.4; height: 40px; overflow: hidden; }
.meta { color: #909399; font-size: 12px; margin: 4px 0; }
.price { color: #f56c6c; font-size: 18px; font-weight: 600; }
.price small { font-size: 12px; color: #909399; font-weight: normal; }
</style>
