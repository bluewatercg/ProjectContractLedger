<template>
  <el-tree-select
    :key="kit.currentKitId ?? 0"
    v-model="selectedValue"
    node-key="id"
    :data="categories"
    :props="{ label: 'name', value: 'id', children: 'children' }"
    :placeholder="placeholder"
    :style="{ width: width }"
    clearable
    filterable
    :loading="loading"
    check-strictly
    :render-after-expand="false"
  >
    <template #label><span :title="selectedLabel">{{ selectedLabel }}</span></template>
  </el-tree-select>
</template>

<script lang="ts">
import { businessCategoryApi } from '@/api'

const pendingTrees = new Map<number, ReturnType<typeof businessCategoryApi.getTree>>()
</script>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useKitStore } from '@/stores/kit'
import type { BusinessCategory } from '@/api/types'

interface Props {
  modelValue?: number | null
  placeholder?: string
  width?: string
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请选择业务分类',
  width: '100%',
})

const emit = defineEmits<{
  'update:modelValue': [value: number | null]
  'change': [value: number | null, category: BusinessCategory | null]
}>()

const kit = useKitStore()
const selectedValue = computed({
  get: () => props.modelValue || null,
  set: value => emit('update:modelValue', value ?? null)
})
const categories = shallowRef<BusinessCategory[]>([])
const selected = computed(() => findCategoryById(categories.value, selectedValue.value))
const loading = ref(false)
const selectedLabel = computed(() => selected.value?.name?.trim()
  || (loading.value ? '正在加载分类…' : '分类名称不可用'))

defineExpose({ loading })

const findCategoryById = (list: BusinessCategory[], id: number | null): BusinessCategory | null => {
  if (!id) return null
  for (const cat of list) {
    if (cat.id === id) return cat
    if (cat.children) {
      const found = findCategoryById(cat.children, id)
      if (found) return found
    }
  }
  return null
}

watch([selectedValue, categories], ([value]) => {
  emit('change', value, selected.value)
})

function scopedTree(nodes: BusinessCategory[], kitId: number): BusinessCategory[] {
  return nodes.filter(node => node.kit_id == null || node.kit_id === kitId).map(node => ({
    ...node,
    disabled: node.status === 'disabled',
    children: node.children && scopedTree(node.children, kitId)
  }))
}

watch(() => kit.currentKitId, async (kitId, _, onCleanup) => {
  categories.value = []
  loading.value = !!kitId
  if (!kitId) return
  let current = true
  onCleanup(() => { current = false })
  try {
    let request = pendingTrees.get(kitId)
    if (!request) {
      request = businessCategoryApi.getTree().finally(() => pendingTrees.delete(kitId))
      pendingTrees.set(kitId, request)
    }
    const { success, data } = await request
    if (current && success && data) categories.value = scopedTree(data, kitId)
  } catch (error) {
    if (current) console.error('Failed to fetch business categories:', error)
  } finally {
    if (current) loading.value = false
  }
}, { immediate: true })
</script>
