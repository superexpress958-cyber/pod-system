<script setup lang="ts">
import { computed } from 'vue'
import { useAuth } from '../stores/auth'

const auth = useAuth()
/** 各端控制台的指标卡（参考原系统）。数据接口会在订单/生产模块完成后接入。 */
const cards = computed(() => ({
  PLATFORM: ['订单待编辑', '待付款', '搁置中', '生产停滞', '运单生成失败', '物流更新停滞', '今日营业额', '本周营业额'],
  FACTORY: ['待确认', '生产中', '即将逾期', '已逾期', '待同步稿件', '稿件同步异常', '今日接单', '今日发货'],
  MERCHANT: ['订单待编辑', '待付款', '搁置中', '生产停滞', '运单异常', '店铺数量', '今日营业额', '本周营业额'],
})[auth.profile!.accountType])
</script>

<template>
  <div class="page">
    <el-row :gutter="12">
      <el-col v-for="c in cards" :key="c" :xs="12" :sm="8" :md="6">
        <div class="card stat"><div class="label">{{ c }}</div><div class="value">—</div></div>
      </el-col>
    </el-row>
    <el-alert style="margin-top: 12px" type="info" :closable="false" title="指标会在订单和生产模块上线后显示真实数据" />
  </div>
</template>

<style scoped>
.stat { margin-bottom: 12px; }
.label { color: #909399; font-size: 13px; }
.value { font-size: 26px; font-weight: 600; margin-top: 6px; }
</style>
