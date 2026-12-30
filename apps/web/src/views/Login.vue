<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '../stores/auth'

const form = reactive({ username: '', password: '' })
const loading = ref(false)
const auth = useAuth()
const router = useRouter()
const route = useRoute()

async function submit() {
  if (!form.username || !form.password) return
  loading.value = true
  try {
    await auth.login(form.username, form.password)
    // 计件员工（不看生产计划的）登录后直接进认领页面
    const home = auth.can('work-claim:view') && !auth.can('processing:view') ? '/piecework/claim' : '/dashboard'
    router.replace((route.query.redirect as string) || home)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-wrap">
    <div class="login-side">
      <h1>POD 生产系统</h1>
      <p>选品 · 设计 · 订单 · 生产 · 发货</p>
      <p class="sub">平台、工厂、商户统一登录，按账号权限进入各自工作台</p>
    </div>
    <div class="login-box">
      <h2>欢迎登录</h2>
      <el-form @submit.prevent="submit" label-position="top">
        <el-form-item label="账号"><el-input v-model="form.username" autocomplete="username" /></el-form-item>
        <el-form-item label="密码"><el-input v-model="form.password" type="password" show-password autocomplete="current-password" /></el-form-item>
        <el-button type="primary" native-type="submit" :loading="loading" style="width: 100%">登录</el-button>
      </el-form>
    </div>
  </div>
</template>

<style scoped>
.login-wrap { display: flex; height: 100%; }
.login-side { flex: 1; background: linear-gradient(135deg, #3b5bdb, #7048e8); color: #fff; display: flex; flex-direction: column; justify-content: center; padding: 0 8%; }
.login-side h1 { font-size: 36px; margin: 0 0 12px; }
.login-side p { font-size: 18px; margin: 4px 0; }
.login-side .sub { opacity: 0.8; font-size: 14px; }
.login-box { width: 420px; display: flex; flex-direction: column; justify-content: center; padding: 0 48px; background: #fff; }
@media (max-width: 800px) { .login-side { display: none; } .login-box { width: 100%; } }
</style>
