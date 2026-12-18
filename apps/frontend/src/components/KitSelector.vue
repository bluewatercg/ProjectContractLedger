<template>
  <el-select class="kit-switch" :model-value="store.currentKitId" :disabled="!store.kits.length"
    :loading="store.isLoading" aria-label="切换套账" placeholder="暂无可用套账" @change="emit('change', $event)">
    <template #prefix><el-icon><Notebook /></el-icon></template>
    <el-option v-for="kit in store.kits" :key="kit.id" :label="kit.name" :value="kit.id">
      {{ kit.name }} <small>{{ kit.code }}</small>
    </el-option>
  </el-select>
</template>

<script setup lang="ts">
import { useKitStore } from '@/stores/kit'
const store = useKitStore()
const emit = defineEmits<{ change: [id: number] }>()
</script>

<style scoped>
.kit-switch { width: clamp(144px, 20vw, 220px); }
small { margin-left: 8px; color: var(--el-text-color-secondary); }
</style>
