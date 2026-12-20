<template>
  <div class="simple-pdf-preview-page">
    <div class="preview-header">
      <h3>{{ attachmentType === 'invoice' ? '发票附件' : '合同附件' }} · PDF 预览</h3>
      <el-button @click="closePreview" type="primary">
        关闭预览
      </el-button>
    </div>
    
    <div v-if="!attachmentId" class="error-container">
      <p>未提供有效的附件 ID。</p>
      <el-button type="primary" @click="closePreview">返回</el-button>
    </div>
    <div v-else-if="kitStore.isLoading || !kitStore.currentKitId" class="error-container" role="status">
      <p>{{ kitStore.unavailableMessage }}</p>
      <el-button v-if="!kitStore.isLoading" type="primary" @click="authStore.initializeAuth">重新加载</el-button>
    </div>
    <SimplePdfViewer
      v-else
      :key="`${kitStore.currentKitId}:${attachmentType}:${attachmentId}`"
      :attachment-id="attachmentId"
      :attachment-type="attachmentType"
      class="preview-content"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SimplePdfViewer from '@/components/SimplePdfViewer.vue'
import { useAuthStore } from '@/stores/auth'
import { useKitStore } from '@/stores/kit'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const kitStore = useKitStore()
const attachmentId = computed(() => {
  const value = route.query.attachmentId
  const id = typeof value === 'string' ? Number(value) : NaN
  return Number.isSafeInteger(id) && id > 0 ? id : null
})
const attachmentType = computed(() => route.query.type === 'invoice' ? 'invoice' : 'contract')

const closePreview = () => {
  if (window.opener) {
    window.close()
    return
  }
  if (router.options.history.state.back) {
    router.back()
    return
  }
  router.replace(attachmentType.value === 'invoice' ? '/invoices' : '/contracts')
}
</script>

<style scoped>
.simple-pdf-preview-page {
  width: 100vw;
  height: 100vh;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  background-color: #e9edf5;
}

.preview-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 24px;
  background-color: white;
  border-bottom: 1px solid #e4e7ed;
  flex-wrap: wrap;
  gap: 10px;
}

.preview-header h3 {
  margin: 0;
  color: var(--color-text-primary);
  font-size: 18px;
  font-weight: 600;
}

.preview-content {
  flex: 1;
  min-height: 0;
  width: 100%;
  border-radius: 0;
  box-shadow: none;
}

.error-container {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  flex: 1;
  gap: 16px;
  font-size: 1.2rem;
  color: #888;
}
</style>