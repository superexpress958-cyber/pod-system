<script setup lang="ts">
/** 流水：所有录入记录，录错可作废 */
import { onMounted, reactive, ref } from 'vue'
import { api } from '../../api'
import EntryList from './EntryList.vue'
import type { Client } from './shared'

const clients = ref<Client[]>([])
const q = reactive({ clientId: 0, page: 1, pageSize: 50 })
const rows = ref<any[]>([])
const total = ref(0)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    const r: any = await api.get('/ledger/entries', { params: { ...q, clientId: q.clientId || undefined } })
    rows.value = r.items
    total.value = r.total
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  load()
  clients.value = ((await api.get('/ledger/base')) as any).clients
})
</script>

<template>
  <div class="page">
    <div class="card" v-loading="loading">
      <div class="toolbar">
        <el-select v-model="q.clientId" style="width: 180px" @change="q.page = 1; load()"><el-option label="全部客户" :value="0" /><el-option v-for="c in clients" :key="c.id" :label="c.name" :value="c.id" /></el-select>
        <el-button @click="load">刷新</el-button>
      </div>
      <el-empty v-if="!loading && !rows.length" description="还没有流水，到「录入」里提交第一笔" />
      <EntryList :rows="rows" voidable @changed="load" />
      <el-pagination v-if="total > q.pageSize" style="margin-top: 12px" layout="total, prev, pager, next" :total="total" v-model:current-page="q.page" :page-size="q.pageSize" @current-change="load" />
    </div>
  </div>
</template>
