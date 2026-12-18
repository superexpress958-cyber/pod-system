<script setup lang="ts">
/** 订单详情抽屉（商户 / 平台 / 工厂共用） */
import { ref, watch } from 'vue'
import { api } from '../../api'
import { ORDER_STATUS, PRODUCE_STATUS, dueInfo, fmtTime, money } from '../../utils/format'

const props = defineProps<{ id: number | null }>()
const emit = defineEmits<{ close: [] }>()
const o = ref<any>(null)
watch(() => props.id, async (id) => { o.value = id ? await api.get(`/orders/${id}`) : null }, { immediate: true })
const designs = (it: any) => (Array.isArray(it.designs) ? it.designs : [])
</script>

<template>
  <el-drawer :model-value="!!id" size="720px" :title="o ? '订单 ' + o.orderNo : '订单详情'" @close="emit('close')">
    <template v-if="o">
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="状态"><el-tag :type="ORDER_STATUS[o.status]?.type">{{ ORDER_STATUS[o.status]?.label }}</el-tag></el-descriptions-item>
        <el-descriptions-item label="金额">{{ money(o.amount) }}</el-descriptions-item>
        <el-descriptions-item label="商户">{{ o.merchant?.name }}</el-descriptions-item>
        <el-descriptions-item label="工厂">{{ o.factory?.name || '—' }}</el-descriptions-item>
        <el-descriptions-item label="平台 / 店铺">{{ o.platform }} / {{ o.shop?.name || '—' }}</el-descriptions-item>
        <el-descriptions-item label="平台订单号">{{ o.externalNo || '—' }}</el-descriptions-item>
        <el-descriptions-item label="下单时间">{{ fmtTime(o.createdAt) }}</el-descriptions-item>
        <el-descriptions-item label="付款时间">{{ fmtTime(o.paidAt) }}</el-descriptions-item>
        <el-descriptions-item label="生产截止"><el-tag size="small" :type="dueInfo(o.dueAt, ['SHIPPED','CANCELLED'].includes(o.status)).type">{{ dueInfo(o.dueAt, ['SHIPPED','CANCELLED'].includes(o.status)).text }}</el-tag></el-descriptions-item>
        <el-descriptions-item label="发货时间">{{ fmtTime(o.shippedAt) }}</el-descriptions-item>
        <el-descriptions-item label="物流">{{ o.logisticsChannel || '—' }} {{ o.trackingNo || '' }}</el-descriptions-item>
        <el-descriptions-item label="备注">{{ o.remark || '—' }}</el-descriptions-item>
        <el-descriptions-item label="收件人" :span="2">
          {{ o.recipient }} {{ o.phone }}<br />{{ o.address1 }} {{ o.address2 }}, {{ o.city }}, {{ o.state }} {{ o.postcode }}, {{ o.country }}
        </el-descriptions-item>
      </el-descriptions>

      <h4>商品</h4>
      <el-table :data="o.items" border size="small">
        <el-table-column label="图" width="80"><template #default="{ row }"><el-image v-if="row.previewUrl" :src="row.previewUrl" style="width:60px;height:60px" fit="contain" :preview-src-list="designs(row).map((d:any)=>d.previewUrl).filter(Boolean)" preview-teleported /></template></el-table-column>
        <el-table-column label="产品"><template #default="{ row }">{{ row.productName }}<div class="muted">{{ row.sku }}</div></template></el-table-column>
        <el-table-column label="颜色/尺码" width="130"><template #default="{ row }">{{ row.colorName }} / {{ row.sizeName }}</template></el-table-column>
        <el-table-column prop="quantity" label="数量" width="60" />
        <el-table-column label="单价" width="80"><template #default="{ row }">{{ money(row.unitPrice) }}</template></el-table-column>
        <el-table-column label="生产稿" width="110"><template #default="{ row }"><div v-for="d in designs(row)" :key="d.surfaceName"><a v-if="d.printFileUrl" :href="d.printFileUrl" target="_blank">{{ d.surfaceName }}</a></div></template></el-table-column>
      </el-table>

      <template v-if="o.produceItems?.length">
        <h4>生产件（每件一个条码）</h4>
        <el-table :data="o.produceItems" border size="small">
          <el-table-column prop="barcode" label="条码" width="170" />
          <el-table-column label="状态" width="90"><template #default="{ row }"><el-tag size="small" :type="PRODUCE_STATUS[row.status]?.type">{{ PRODUCE_STATUS[row.status]?.label }}</el-tag></template></el-table-column>
          <el-table-column label="生产计划"><template #default="{ row }">{{ row.plan ? row.plan.name + '（' + row.plan.batchNo + '）' : '—' }}</template></el-table-column>
          <el-table-column label="补货" width="60"><template #default="{ row }">{{ row.isReplenish ? '是' : '' }}</template></el-table-column>
          <el-table-column label="发货时间" width="160"><template #default="{ row }">{{ fmtTime(row.shippedAt) }}</template></el-table-column>
        </el-table>
      </template>
    </template>
  </el-drawer>
</template>

<style scoped>
.muted { color: #909399; font-size: 12px; }
h4 { margin: 16px 0 8px; }
</style>
