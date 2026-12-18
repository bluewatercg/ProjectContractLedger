<template>
  <el-select :model-value="kit.currentKitId" :style="{ width }" disabled placeholder="暂无可用套账" aria-label="所属套账">
    <el-option v-if="kit.currentKit" :label="kit.currentKit.name" :value="kit.currentKit.id" />
  </el-select>
</template>

<script setup lang="ts">
import { watch } from 'vue'
import { useKitStore } from '@/stores/kit'

const props = defineProps<{ modelValue?: number | null; width?: string }>()
const emit = defineEmits<{ 'update:modelValue': [id: number] }>()
const kit = useKitStore()
watch(() => kit.currentKitId, id => {
  if (id && id !== props.modelValue) emit('update:modelValue', id)
}, { immediate: true })
</script>
