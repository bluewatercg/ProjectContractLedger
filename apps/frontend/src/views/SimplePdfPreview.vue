<template>
  <div class="simple-pdf-preview-page">
    <div class="preview-header">
      <h3>{{ attachmentType === 'invoice' ? '发票附件' : '合同附件' }} · PDF 预览</h3>
      <el-button @click="closePreview" type="primary">
        关闭预览
      </el-button>
    </div>
    
    <SimplePdfViewer 
      v-if="attachmentId" 
      :attachment-id="attachmentId"
      :attachment-type="attachmentType"
      class="preview-content"
    />
    
    <div v-else class="error-container">
      <p>未提供有效的附件 ID。</p>
      <el-button type="primary" @click="closePreview">返回</el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SimplePdfViewer from '@/components/SimplePdfViewer.vue'

const route = useRoute()
const router = useRouter()
const attachmentId = ref<number | null>(null)
const attachmentType = ref<'contract' | 'invoice'>('contract')

onMounted(() => {
  const idFromQuery = route.query.attachmentId
  const typeFromQuery = route.query.type
  
  if (typeof idFromQuery === 'string' && idFromQuery) {
    const parsedId = Number(idFromQuery)
    if (Number.isInteger(parsedId) && parsedId > 0) {
      attachmentId.value = parsedId
    }
  }
  
  if (typeof typeFromQuery === 'string' && (typeFromQuery === 'contract' || typeFromQuery === 'invoice')) {
    attachmentType.value = typeFromQuery
  }
})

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