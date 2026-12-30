<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { api, ACCOUNT_TYPE_LABEL } from '../api'
import { flattenMenus, useAuth } from '../stores/auth'
import MenuTree from './MenuTree.vue'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const p = computed(() => auth.profile!)
const titles = computed(() => flattenMenus(p.value.menus))
const tagType = computed(() => ({ PLATFORM: 'danger', FACTORY: 'warning', MERCHANT: 'success' } as const)[p.value.accountType])

function logout() {
  auth.logout()
  router.replace('/login')
}

// 手机上菜单收起，点按钮从左侧滑出
const drawer = ref(false)
watch(() => route.path, () => (drawer.value = false))

const pwdVisible = ref(false)
const pwd = reactive({ oldPassword: '', newPassword: '' })
async function changePassword() {
  await api.post('/auth/change-password', pwd)
  ElMessage.success('密码已修改')
  pwdVisible.value = false
}
</script>

<template>
  <el-container style="height: 100%">
    <el-aside width="220px" class="aside">
      <div class="logo">POD 生产系统</div>
      <el-scrollbar>
        <el-menu :default-active="route.path" router background-color="#1f2d3d" text-color="#bfcbd9" active-text-color="#fff">
          <MenuTree :items="p.menus" />
        </el-menu>
      </el-scrollbar>
    </el-aside>
    <el-drawer v-model="drawer" direction="ltr" size="240px" :with-header="false" body-class="drawer-menu">
      <el-menu :default-active="route.path" router background-color="#1f2d3d" text-color="#bfcbd9" active-text-color="#fff">
        <MenuTree :items="p.menus" />
      </el-menu>
    </el-drawer>
    <el-container class="content">
      <el-header class="header">
        <div class="left">
          <el-button class="menu-btn" @click="drawer = true">菜单</el-button>
          <el-tag class="acct" :type="tagType" effect="dark">{{ ACCOUNT_TYPE_LABEL[p.accountType] }}</el-tag>
          <span class="org">{{ p.orgName }}</span>
          <span class="title">{{ titles[route.path] }}</span>
        </div>
        <el-dropdown>
          <span class="user">{{ p.nickname || p.username }}<span class="role">（{{ p.roles.join('、') || '无角色' }}）</span></span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item @click="pwdVisible = true">修改密码</el-dropdown-item>
              <el-dropdown-item divided @click="logout">退出登录</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </el-header>
      <el-main style="padding: 0"><router-view /></el-main>
    </el-container>

    <el-dialog v-model="pwdVisible" title="修改密码" width="400px">
      <el-form label-width="80px">
        <el-form-item label="原密码"><el-input v-model="pwd.oldPassword" type="password" show-password /></el-form-item>
        <el-form-item label="新密码"><el-input v-model="pwd.newPassword" type="password" show-password placeholder="至少 6 位" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="pwdVisible = false">取消</el-button>
        <el-button type="primary" @click="changePassword">确定</el-button>
      </template>
    </el-dialog>
  </el-container>
</template>

<style scoped>
.aside { background: #1f2d3d; display: flex; flex-direction: column; }
.aside :deep(.el-menu) { border-right: none; }
.logo { color: #fff; font-weight: 600; font-size: 18px; padding: 18px 20px; }
.header { background: #fff; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #ebeef5; }
.org { margin: 0 12px 0 8px; font-weight: 600; }
.title { color: #909399; }
.user { cursor: pointer; }
.content { min-width: 0; }
.menu-btn { display: none; }
@media (max-width: 768px) {
  .aside, .acct, .role, .org { display: none; }
  .menu-btn { display: inline-flex; margin-right: 10px; }
  .header { padding: 0 12px; }
}
</style>
<style>
.drawer-menu { padding: 0 !important; background: #1f2d3d; }
.drawer-menu .el-menu { border-right: none; }
</style>
