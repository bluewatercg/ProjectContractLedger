<template>
  <el-select class="kit-switch" :model-value="store.currentKitId" :disabled="!store.kits.length"
    :loading="store.isLoading" aria-label="切换套账" :placeholder="store.unavailableMessage" @change="emit('change', $event)">
    <template #prefix><el-icon><Notebook /></el-icon></template>
    <template #label><span :title="currentLabel">{{ currentLabel }}</span></template>
    <el-option v-for="kit in store.kits" :key="kit.id" :label="kit.name || kit.code" :value="kit.id">
      {{ kit.name }} <small>{{ kit.code }}</small>
    </el-option>
  </el-select>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useKitStore } from '@/stores/kit'
const store = useKitStore()
const currentLabel = computed(() => [store.currentKit?.name, store.currentKit?.code].filter(Boolean).join(' | ') || '套账名称不可用')
const emit = defineEmits<{ change: [id: number] }>()
</script>

<style scoped>
.kit-switch { width: clamp(142px, 12vw, 190px); }
small { margin-left: 8px; color: var(--el-text-color-secondary); }
</style>
