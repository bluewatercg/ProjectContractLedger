<template>
  <el-select
    :key="scope"
    :model-value="selectedValue"
    :disabled="disabled || !kitId"
    :placeholder="placeholder"
    :style="{ width: width }"
    filterable
    remote
    reserve-keyword
    :remote-method="handleSearch"
    :loading="loading"
    clearable
    @change="handleChange"
  >
    <template #label><span :title="selectedLabel">{{ selectedLabel }}</span></template>
    <el-option
      v-for="customer in customers"
      :key="customer.id"
      :label="customerLabel(customer)"
      :value="customer.id"
    >
      <div class="customer-option">
        <div class="customer-name">{{ customerLabel(customer) }}</div>
        <div class="customer-info">{{ customer.contact_person }} | {{ customer.phone }}</div>
      </div>
    </el-option>
    
    <!-- 加载更多指示器 -->
    <el-option
      v-if="hasMore"
      :value="'loading'"
      disabled
      style="text-align: center; color: #999;"
    >
      <div @click.stop="loadMore" style="cursor: pointer; padding: 8px;">
        <el-icon v-if="loadingMore"><Loading /></el-icon>
        <span v-else>点击加载更多...</span>
      </div>
    </el-option>
    
    <!-- 无数据提示 -->
    <el-option
      v-if="!loading && !hasMore && customers.length === 0 && searchKeyword"
      :value="'no-data'"
      disabled
      style="text-align: center; color: #999;"
    >
      未找到相关客户
    </el-option>
  </el-select>
</template>

<script lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { customerApi } from '@/api'
import { useKitStore } from '@/stores/kit'
import type { ApiResponse, PaginationQuery, PaginationResult } from '@/api/types'

// 同一套账的多行回填只共享在途请求，不长期缓存详情。
export function shareLookup<T>(load: (id: number) => Promise<T>) {
  const pending = new Map<string, Promise<T>>()
  return (kitId: number, id: number) => {
    const key = `${kitId}:${id}`
    const request = pending.get(key)
    if (request) return request
    const result = load(id).finally(() => pending.delete(key))
    pending.set(key, result)
    return result
  }
}

export function useRemoteSelect<T extends { id: number; kit_id?: number }>(
  props: { modelValue?: number | null; disabled: boolean },
  source: {
    lookup: (kitId: number, id: number) => Promise<ApiResponse<T>>
    search: (query: PaginationQuery & { search: string }) => Promise<ApiResponse<PaginationResult<T>>>
    filters: () => object
    initial?: () => T | null | undefined
    inKit?: (item: T, kitId: number) => boolean
    matches?: (item: T) => boolean
  }
) {
  const store = useKitStore()
  const kitId = computed(() => store.currentKitId)
  const scope = computed(() => JSON.stringify([kitId.value, source.filters()]))
  const selectedValue = computed(() => props.modelValue || null)
  const selected = shallowRef<T | null>(null)
  const options = shallowRef<T[]>([])
  const resolving = ref(false)
  const loading = ref(false)
  const loadingMore = ref(false)
  const searchKeyword = ref('')
  const hasMore = ref(false)
  let page = 0
  let request = 0

  const inKit = (item: T, id: number) => (item.kit_id == null || item.kit_id === id)
    && (!source.inKit || source.inKit(item, id))

  watch(scope, () => {
    request++
    options.value = []
    searchKeyword.value = ''
    loading.value = loadingMore.value = hasMore.value = false
  })

  const initialKit = kitId.value
  watch([kitId, selectedValue, () => source.initial?.()], async ([kit, id, initial], [previousKit], onCleanup) => {
    resolving.value = false
    if (kit !== previousKit || selected.value?.id !== id) selected.value = null
    if (!kit || !id) return
    if (initial && initial.id === id && (initial.kit_id != null || initialKit === kit) && inKit(initial, kit)) {
      selected.value = initial
      return
    }
    if (selected.value) return
    const option = options.value.find(item => item.id === id)
    if (option) {
      selected.value = option
      return
    }
    let current = true
    onCleanup(() => { current = false })
    resolving.value = true
    try {
      const { success, data } = await source.lookup(kit, id)
      if (current && success && data && data.id === id && inKit(data, kit)) selected.value = data
    } catch (error) {
      if (current) console.error('Failed to load selected item:', error)
    } finally {
      if (current) resolving.value = false
    }
  }, { immediate: true })

  async function fetchPage(keyword: string, nextPage: number) {
    const kit = kitId.value
    if (!kit || props.disabled) return
    const token = ++request
    loading.value = nextPage === 1
    loadingMore.value = !loading.value
    if (loading.value) {
      options.value = []
      hasMore.value = false
      searchKeyword.value = keyword
    }
    try {
      const { success, data } = await source.search({ page: nextPage, limit: 10, search: keyword.trim() })
      if (token !== request || !success || !data) return
      const items = data.items.filter(item => inKit(item, kit) && (!source.matches || source.matches(item)))
      options.value = nextPage === 1 ? items : options.value.concat(items)
      if (selectedValue.value && !selected.value) {
        selected.value = items.find(item => item.id === selectedValue.value) ?? null
      }
      page = nextPage
      hasMore.value = page < data.totalPages
    } catch (error) {
      if (token === request) console.error('Failed to load options:', error)
    } finally {
      if (token === request) loading.value = loadingMore.value = false
    }
  }

  function handleSearch(keyword: string) {
    return fetchPage(keyword, 1)
  }

  function loadMore() {
    if (hasMore.value && !loadingMore.value) return fetchPage(searchKeyword.value, page + 1)
  }

  return { kitId, scope, selectedValue, selected, resolving, options, loading, loadingMore, searchKeyword, hasMore, handleSearch, loadMore }
}

const lookupCustomer = shareLookup(id => customerApi.getCustomerById(id))
</script>

<script setup lang="ts">
import type { Customer } from '@/api/types'

// Props
interface Props {
  modelValue?: number | null
  initialCustomer?: Customer | null
  placeholder?: string
  width?: string
  disabled?: boolean
  onlyWithUnpaidInvoices?: boolean // 只显示有未完全收款发票的客户
  onlyWithActiveContracts?: boolean // 只显示有活跃合同的客户
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请选择客户',
  width: '100%',
  disabled: false,
  onlyWithUnpaidInvoices: false,
  onlyWithActiveContracts: false
})


// Emits
const emit = defineEmits<{
  'update:modelValue': [value: number | null]
  'change': [value: number | null, customer: Customer | null]
}>()

const filters = () => ({
  hasUnpaidInvoices: props.onlyWithUnpaidInvoices || undefined,
  hasActiveContracts: props.onlyWithActiveContracts || undefined
})
const {
  kitId, scope, selectedValue, selected, resolving, options: customers,
  loading, loadingMore, searchKeyword, hasMore, handleSearch, loadMore
} = useRemoteSelect<Customer>(props, {
  lookup: lookupCustomer,
  filters,
  search: query => customerApi.getCustomers({ ...query, ...filters(), sortBy: 'name', sortOrder: 'ASC' }),
  initial: () => props.initialCustomer?.name?.trim() ? props.initialCustomer : null
})

const customerLabel = (customer: Customer) => customer.name?.trim() || '客户名称不可用'
const selectedLabel = computed(() => selected.value ? customerLabel(selected.value)
  : resolving.value ? '正在加载客户…' : '客户名称不可用')

function handleChange(value: number | null) {
  const customer = customers.value.find(item => item.id === value) || null
  if (props.disabled || !kitId.value || (value != null && !customer)) return
  emit('update:modelValue', value ?? null)
  emit('change', value ?? null, customer)
}
</script>

<style scoped>
.customer-option {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.customer-name {
  font-weight: 500;
  color: #333;
}

.customer-info {
  font-size: 12px;
  color: #666;
}

:deep(.el-select-dropdown__item) {
  height: auto;
  padding: 8px 20px;
  line-height: 1.4;
}

:deep(.el-select-dropdown__item.is-disabled) {
  padding: 4px 20px;
}
</style>
