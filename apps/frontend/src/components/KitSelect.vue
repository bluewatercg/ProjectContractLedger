<template>
  <el-select :model-value="kit.currentKitId" :style="{ width }" disabled :placeholder="kit.unavailableMessage" aria-label="所属套账">
    <template #label><span :title="label">{{ label }}</span></template>
    <el-option v-if="kit.currentKit" :label="label" :value="kit.currentKit.id" />
  </el-select>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useKitStore } from '@/stores/kit'

const props = defineProps<{ modelValue?: number | null; width?: string }>()
const emit = defineEmits<{ 'update:modelValue': [id: number] }>()
const kit = useKitStore()
const label = computed(() => [kit.currentKit?.name, kit.currentKit?.code].filter(Boolean).join(' | ') || '套账名称不可用')
watch(() => kit.currentKitId, id => {
  if (id && id !== props.modelValue) emit('update:modelValue', id)
}, { immediate: true })
</script>
