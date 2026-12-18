<template>
  <div class="not-found-container">
    <header class="ledger-brand"><img src="/ledger.svg" alt="">客户合同管理系统</header>
    <main>
      <div aria-label="404">4<span>0</span>4</div>
      <h1>找不到此页面</h1>
      <p>页面可能已移动或链接有误，请返回工作台继续操作。</p>
      <nav>
        <el-button @click="goBack"><el-icon><Back /></el-icon>返回上页</el-button>
        <el-button type="primary" @click="goHome"><el-icon><House /></el-icon>返回首页</el-button>
      </nav>
    </main>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()

const goHome = () => {
  router.push('/dashboard')
}

const goBack = () => {
  router.go(-1)
}
</script>

<style scoped>
.not-found-container { min-height: 100vh; display: grid; grid-template-rows: 68px 1fr; }
header { padding: 0 26px; background: white; border-bottom: 1px solid var(--color-border-base); }
main { display: grid; place-items: center; align-content: center; gap: 18px; padding: 24px; text-align: center; }
main div { font: 700 136px/1 Arial, sans-serif; letter-spacing: -7px; color: #e4dffe; }
main span { color: var(--color-primary); }
h1 { font-size: 25px; }
p { color: var(--color-text-secondary); }
nav { margin-top: 16px; }
.el-icon { margin-right: 7px; }
</style>
