<script setup lang="ts">
/** 发货网格：设置播种墙的行数和列数 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'

const auth = useAuth()
const canManage = computed(() => auth.can('grids:manage'))
const grid = ref<any[]>([])
const rows = ref(4)
const cols = ref(12)
async function load() {
  grid.value = await api.get('/production/ship/grid')
  rows.value = Math.max(...grid.value.map((s) => +s.code.split('-')[0]), 1)
  cols.value = Math.max(...grid.value.map((s) => +s.code.split('-')[1]), 1)
}
onMounted(load)
const used = computed(() => grid.value.filter((s) => s.orderId).length)
async function save() {
  await ElMessageBox.confirm(`重新生成 ${rows.value} 行 × ${cols.value} 列 = ${rows.value * cols.value} 个格口？`, '发货网格', { type: 'warning' })
  await api.post('/production/ship/grid', { rows: rows.value, cols: cols.value })
  ElMessage.success('已生成')
  load()
}
</script>

<template>
  <div class="page">
    <div class="card">
      <div class="toolbar">
        <span>行数</span><el-input-number v-model="rows" :min="1" :max="20" :disabled="!canManage" />
        <span>列数</span><el-input-number v-model="cols" :min="1" :max="30" :disabled="!canManage" />
        <el-button v-if="canManage" type="primary" :disabled="used > 0" @click="save">重新生成</el-button>
        <span class="muted">共 {{ grid.length }} 个格口，使用中 {{ used }} 个<span v-if="used">（全部清空后才能重新生成）</span></span>
      </div>
      <div class="grid" :style="{ gridTemplateColumns: `repeat(${cols}, minmax(50px, 1fr))` }">
        <div v-for="s in grid" :key="s.code" class="slot" :class="{ used: s.orderId }">{{ s.code }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.grid { display: grid; gap: 4px; }
.slot { border: 1px solid #dcdfe6; border-radius: 3px; text-align: center; padding: 10px 0; font-size: 12px; background: #fafafa; }
.slot.used { background: #ecf5ff; border-color: #a0cfff; }
.muted { color: #909399; font-size: 12px; }
</style>
