<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { flattenMenus, useAuth } from '../stores/auth'
const route = useRoute()
const auth = useAuth()
const title = computed(() => flattenMenus(auth.profile!.menus)[route.path] || '页面')
</script>

<template>
  <div class="page"><el-empty :description="`「${title}」建设中，会在后续分期里补上`" /></div>
</template>
