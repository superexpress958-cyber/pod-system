<script setup lang="ts">
/** 平台账号在建用户/角色时选择：账户类型 + 所属工厂/商户 */
import { onMounted, ref } from 'vue'
import { api, ACCOUNT_TYPE_LABEL, type AccountType } from '../../api'

const model = defineModel<{ accountType: AccountType; factoryId?: number; merchantId?: number }>({ required: true })
defineProps<{ disabled?: boolean }>()
const opts = ref<{ factories: any[]; merchants: any[] }>({ factories: [], merchants: [] })
onMounted(async () => (opts.value = await api.get('/orgs/options')))
</script>

<template>
  <el-form-item label="账户类型">
    <el-radio-group v-model="model.accountType" :disabled="disabled">
      <el-radio-button v-for="(l, k) in ACCOUNT_TYPE_LABEL" :key="k" :value="k">{{ l }}</el-radio-button>
    </el-radio-group>
  </el-form-item>
  <el-form-item v-if="model.accountType === 'FACTORY'" label="所属工厂">
    <el-select v-model="model.factoryId" :disabled="disabled" placeholder="选择工厂">
      <el-option v-for="f in opts.factories" :key="f.id" :label="f.name" :value="f.id" />
    </el-select>
  </el-form-item>
  <el-form-item v-if="model.accountType === 'MERCHANT'" label="所属商户">
    <el-select v-model="model.merchantId" :disabled="disabled" filterable placeholder="选择商户">
      <el-option v-for="m in opts.merchants" :key="m.id" :label="m.name" :value="m.id" />
    </el-select>
  </el-form-item>
</template>
