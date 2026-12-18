<script setup lang="ts">
/** 扫码补货：做坏的件扫条码 → 作废原件，生成新条码回到待排产 */
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../../api'
import { beep } from '../../utils/print'

const text = ref('')
const result = ref<string[]>([])
async function submit() {
  const codes = text.value.split(/[\s,，]+/).filter(Boolean)
  if (!codes.length) return ElMessage.warning('请扫入或粘贴条码')
  const r: any = await api.post('/production/replenish', { codes })
  result.value = r.created
  beep(true)
  ElMessage.success(`已生成 ${r.created.length} 个补货件，到「待生产排程」重新排产`)
  text.value = ''
}
</script>

<template>
  <div class="page">
    <div class="card">
      <p class="muted">印坏、做错的件扫在这里，每行一个条码。原件作废，同时生成带「R」后缀的新条码，进入待生产排程重做。订单不用重新付款。</p>
      <el-input v-model="text" type="textarea" :rows="8" placeholder="扫码枪扫入，或粘贴多个条码" style="max-width: 520px" />
      <div style="margin-top: 10px"><el-button type="primary" @click="submit">生成补货件</el-button></div>
      <div v-if="result.length" style="margin-top: 12px">
        新条码：<el-tag v-for="c in result" :key="c" style="margin: 2px">{{ c }}</el-tag>
      </div>
    </div>
  </div>
</template>

<style scoped>.muted { color: #909399; font-size: 13px; }</style>
