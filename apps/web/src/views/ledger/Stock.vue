<script setup lang="ts">
/** 库存：按客户看每个款式 × 颜色 × 尺码 */
import { computed, onMounted, ref } from 'vue'
import { swatch, useLedger } from './shared'

const { clients, active, loaded, load, styles, colorsOf, sizesOf, find, qty } = useLedger()
onMounted(load)
const sel = ref(0) // 0 = 全部客户
const val = (skuId: number, cid = sel.value) => (cid ? qty(cid, skuId) : clients.value.reduce((n, c) => n + qty(c.id, skuId), 0))
const totalOf = (cid: number) => active.value.reduce((n, s) => n + val(s.id, cid), 0)
const cell = (st: string, co: string, sz: string) => { const k = find(st, co, sz); return k ? val(k.id) : null }
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0)
const negs = computed(() => clients.value.flatMap((c) => active.value.filter((s) => qty(c.id, s.id) < 0).map((s) => `${c.name} ${s.style} ${s.color} ${s.size}：${qty(c.id, s.id)}`)))
</script>

<template>
  <div class="page">
    <div class="card" v-loading="!loaded">
      <div class="stats">
        <button v-for="c in [{ id: 0, name: '全部客户' }, ...clients]" :key="c.id" :class="{ on: sel === c.id }" @click="sel = c.id">{{ c.name }}<b>{{ totalOf(c.id) }}</b></button>
        <el-button style="align-self: center" @click="load">刷新</el-button>
      </div>
      <el-alert v-if="negs.length" type="warning" :closable="false" :title="`有 ${negs.length} 个 SKU 是负库存，通常是漏录入库或需要盘点`" :description="negs.slice(0, 8).join('；') + (negs.length > 8 ? '…' : '')" />
      <el-empty v-if="loaded && !active.length" description="还没有 SKU" />
      <div v-for="st in styles" :key="st">
        <h4>{{ st }} <span class="muted">{{ sum(colorsOf(st).flatMap((c) => sizesOf(st).map((s) => cell(st, c, s)))) }} 件</span></h4>
        <div class="scroll">
          <table>
            <thead><tr><th>颜色</th><th v-for="s in sizesOf(st)" :key="s">{{ s }}</th><th>合计</th></tr></thead>
            <tbody>
              <tr v-for="c in colorsOf(st)" :key="c">
                <td><span class="sw" :style="{ background: swatch(c) }" />{{ c }}</td>
                <td v-for="s in sizesOf(st)" :key="s" :class="{ neg: (cell(st, c, s) ?? 0) < 0, zero: !cell(st, c, s) }">{{ cell(st, c, s) ?? '' }}</td>
                <td><b>{{ sum(sizesOf(st).map((s) => cell(st, c, s))) }}</b></td>
              </tr>
            </tbody>
            <tfoot><tr><td>合计</td><td v-for="s in sizesOf(st)" :key="s">{{ sum(colorsOf(st).map((c) => cell(st, c, s))) }}</td><td></td></tr></tfoot>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stats { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
.stats button:not(.el-button) { border: 1px solid #dcdfe6; border-radius: 8px; background: #fff; padding: 10px 14px; text-align: left; cursor: pointer; font: inherit; font-size: 13px; color: #606266; min-width: 110px; }
.stats button.on { border-color: #409eff; box-shadow: inset 0 0 0 1px #409eff; }
.stats b { display: block; font-size: 20px; color: #303133; }
h4 { margin: 18px 0 8px; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 14px; font-variant-numeric: tabular-nums; }
th, td { padding: 8px 10px; text-align: right; border-bottom: 1px solid #ebeef5; white-space: nowrap; }
th { color: #909399; font-weight: 500; }
th:first-child, td:first-child { text-align: left; }
tfoot td { font-weight: 600; }
.zero { color: #c0c4cc; }
.neg { color: #f56c6c; background: #fef0f0; }
.sw { display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 1px solid #dcdfe6; margin-right: 6px; }
.muted { color: #909399; font-size: 13px; font-weight: 400; }
</style>
