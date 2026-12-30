<script setup lang="ts">
/** 流水列表，「流水」和「结算 → 往来」共用 */
import { ElMessage, ElMessageBox } from 'element-plus'
import { api } from '../../api'
import { useAuth } from '../../stores/auth'
import { dollar, fmtTime } from '../../utils/format'
import { ENTRY_TYPE, linesText, partyText } from './shared'

defineProps<{ rows: any[]; voidable?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const auth = useAuth()
const canVoid = (e: any) => !e.voidedAt && auth.can('ledger-log:manage') && (e.type !== 'PAY' || auth.can('ledger-settle:manage'))
async function voidIt(e: any) {
  await ElMessageBox.confirm(`作废这条${ENTRY_TYPE[e.type].label}（${partyText(e)}）？库存和结算会回滚，记录保留。`, '作废流水', { type: 'warning' })
  try {
    await api.post(`/ledger/entries/${e.id}/void`)
    ElMessage.success('已作废')
  } finally {
    emit('changed')
  }
}
const who = (u: any) => u?.nickname || u?.username || ''
</script>

<template>
  <div v-for="e in rows" :key="e.id" class="ent">
    <div class="main" :class="{ void: e.voidedAt }">
      <div><el-tag size="small" :type="ENTRY_TYPE[e.type].tag">{{ ENTRY_TYPE[e.type].label }}</el-tag> <b>{{ partyText(e) }}</b> <span v-if="e.amount">{{ dollar(e.amount) }}</span></div>
      <div v-for="t in linesText(e)" :key="t">{{ t }}</div>
      <div class="muted">{{ fmtTime(e.createdAt) }} · {{ who(e.createdBy) }}{{ e.note ? ` · ${e.note}` : '' }}</div>
    </div>
    <span v-if="e.voidedAt" class="muted">{{ who(e.voidedBy) }} 已作废</span>
    <el-button v-else-if="voidable && canVoid(e)" size="small" @click="voidIt(e)">作废</el-button>
  </div>
</template>

<style scoped>
.ent { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 0; border-bottom: 1px solid #ebeef5; font-size: 14px; line-height: 1.7; }
.void { opacity: 0.5; text-decoration: line-through; }
.muted { color: #909399; font-size: 12px; white-space: normal; }
</style>
