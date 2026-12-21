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
      v-for="contract in contracts"
      :key="contract.id"
      :label="contractLabel(contract)"
      :value="contract.id"
    >
      <div class="contract-option">
        <div class="contract-title">{{ contract.title }}</div>
        <div class="contract-info">{{ contract.contract_number }} | ¥{{ formatCurrency(contract.total_amount) }}</div>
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
      v-if="!loading && !hasMore && contracts.length === 0 && searchKeyword"
      :value="'no-data'"
      disabled
      style="text-align: center; color: #999;"
    >
      未找到相关合同
    </el-option>
  </el-select>
</template>

<script lang="ts">
import { contractApi } from '@/api'
import { shareLookup, useRemoteSelect } from './CustomerSelect.vue'

const lookupContract = shareLookup(id => contractApi.getContractById(id))
</script>

<script setup lang="ts">
import { computed, watch } from 'vue'
import type { Contract } from '@/api/types'

// Props
interface Props {
  modelValue?: number | null
  placeholder?: string
  width?: string
  disabled?: boolean
  customerId?: number // 可选的客户ID筛选
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请选择合同',
  width: '100%',
  disabled: false
})


// Emits
const emit = defineEmits<{
  'update:modelValue': [value: number | null]
  'change': [value: number | null, contract: Contract | null]
}>()

const filters = () => ({ customerId: props.customerId || undefined })
const {
  kitId, scope, selectedValue, selected, resolving, options: contracts,
  loading, loadingMore, searchKeyword, hasMore, handleSearch, loadMore
} = useRemoteSelect<Contract>(props, {
  lookup: lookupContract,
  filters,
  search: query => contractApi.getContracts({ ...query, ...filters(), sortBy: 'created_at', sortOrder: 'DESC' }),
  matches: item => !props.customerId || item.customer_id === props.customerId,
  inKit: (item, kit) => item.customer?.kit_id == null || item.customer.kit_id === kit
})

const formatCurrency = new Intl.NumberFormat('zh-CN').format
const contractLabel = (contract: Contract) => [contract.title?.trim(), contract.contract_number?.trim()]
  .filter(Boolean).join(' | ') || '合同信息不可用'
const selectedLabel = computed(() => {
  const contract = selected.value
  if (!contract) return resolving.value ? '正在加载合同…' : '合同信息不可用'
  if (props.customerId && contract.customer_id && contract.customer_id !== props.customerId) return '合同与客户不匹配'
  return contractLabel(contract)
})

// 仅在切换客户后确认原合同归属不符时清空；回填和查询失败不改变关联。
let verifyCustomer = false
watch([kitId, selectedValue, () => props.customerId, selected],
  ([kit, id, customer, contract], [oldKit, oldId, oldCustomer]) => {
    if (kit !== oldKit || id !== oldId) verifyCustomer = false
    else if (customer !== oldCustomer) verifyCustomer = !!customer
    if (!verifyCustomer || !contract || contract.id !== id || !contract.customer_id) return
    verifyCustomer = false
    if (contract.customer_id !== customer) {
      emit('update:modelValue', null)
      emit('change', null, null)
    }
  })

function handleChange(value: number | null) {
  const contract = contracts.value.find(item => item.id === value) || null
  if (props.disabled || !kitId.value || (value != null && !contract)) return
  emit('update:modelValue', value ?? null)
  emit('change', value ?? null, contract)
}
</script>

<style scoped>
.contract-option {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.contract-title {
  font-weight: 500;
  color: #333;
}

.contract-info {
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
