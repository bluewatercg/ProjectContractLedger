<template>
  <div class="pdf-preview-page">
    <div class="deprecated-notice">
      <h3>PDF 预览链接无效</h3>
      <p>请从合同或发票附件中重新打开预览。</p>
      <el-button type="primary" @click="router.replace('/dashboard')">
        返回工作台
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()

// 自动重定向到新的预览页面
onMounted(() => {
  // 如果有附件ID参数，转换并重定向
  const urlParam = route.query.url
  if (typeof urlParam === 'string') {
    const match = urlParam.match(/(?:^|[?&])attachmentId=(\d+)(?:&|$)/)
    if (match && Number(match[1]) > 0) {
      const typeMatch = urlParam.match(/(?:^|[?&])type=(contract|invoice)(?:&|$)/)
      router.replace({
        path: '/simple-pdf-preview',
        query: { attachmentId: match[1], ...(typeMatch ? { type: typeMatch[1] } : {}) },
      })
      return
    }
  }
  
  // 如果无法解析，显示错误信息
  console.warn('Unable to parse PDF preview URL, showing deprecated notice')
})
</script>

<style scoped>
.pdf-preview-page {
  width: 100vw;
  height: 100vh;
  margin: 0;
  padding: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  background-color: #f5f7fb;
}

.deprecated-notice {
  text-align: center;
  padding: 40px;
  max-width: 400px;
}

.deprecated-notice h3 {
  color: var(--color-text-primary);
  margin-bottom: 16px;
}

.deprecated-notice p {
  color: var(--color-text-secondary);
  margin: 0;
}
.deprecated-notice .el-button {
  margin-top: 20px;
}
</style>
