<script setup lang="ts">
import type { MenuItem } from '../api'
defineProps<{ items: MenuItem[] }>()
</script>

<template>
  <template v-for="m in items" :key="m.key">
    <el-sub-menu v-if="m.children" :index="m.key">
      <template #title>{{ m.title }}</template>
      <MenuTree :items="m.children" />
    </el-sub-menu>
    <el-menu-item v-else :index="m.path!">{{ m.title }}</el-menu-item>
  </template>
</template>
