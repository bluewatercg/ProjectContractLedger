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
      v-for="invoice in invoices"
      :key="invoice.id"
      :label="invoiceLabel(invoice)"
      :value="invoice.id"
    >
      <div class="invoice-option">
        <div class="invoice-number">{{ invoice.invoice_number }}</div>
        <div class="invoice-info">{{ invoiceInfo(invoice) }}</div>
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
      v-if="!loading && !hasMore && invoices.length === 0 && searchKeyword"
      :value="'no-data'"
      disabled
      style="text-align: center; color: #999;"
    >
      未找到相关发票
    </el-option>
  </el-select>
</template>

<script lang="ts">
import { invoiceApi } from '@/api'
import { shareLookup, useRemoteSelect } from './CustomerSelect.vue'

const lookupInvoice = shareLookup(id => invoiceApi.getInvoiceById(id))
</script>

<script setup lang="ts">
import { computed } from 'vue'
import type { Invoice } from '@/api/types'

// Props
interface Props {
  modelValue?: number | null
  placeholder?: string
  width?: string
  disabled?: boolean
  contractId?: number // 可选的合同ID筛选
  customerId?: number // 可选的客户ID筛选
  status?: string // 可选的状态筛选
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请选择发票',
  width: '100%',
  disabled: false
})


// Emits
const emit = defineEmits<{
  'update:modelValue': [value: number | null]
  'change': [value: number | null, invoice: Invoice | null]
}>()

const filters = () => ({
  contractId: props.contractId || undefined,
  customerId: props.customerId || undefined,
  status: props.status || undefined
})
const {
  kitId, scope, selectedValue, selected, resolving, options: invoices,
  loading, loadingMore, searchKeyword, hasMore, handleSearch, loadMore
} = useRemoteSelect<Invoice>(props, {
  lookup: lookupInvoice,
  filters,
  search: query => invoiceApi.getInvoices({ ...query, ...filters(), sortBy: 'created_at', sortOrder: 'DESC' }),
  matches: item => (!props.contractId || item.contract_id === props.contractId)
    && (!props.customerId || item.contract?.customer_id === props.customerId)
    && (!props.status || props.status.split(',').some(status => status.trim() === item.status)),
  inKit: (item, kit) => (item.contract?.kit_id == null || item.contract.kit_id === kit)
    && (item.contract?.customer?.kit_id == null || item.contract.customer.kit_id === kit)
})

const formatCurrency = new Intl.NumberFormat('zh-CN').format
function invoiceInfo(invoice: Invoice) {
  const date = invoice.issue_date ? new Date(invoice.issue_date).toLocaleDateString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit'
  }) : ''
  const amount = invoice.amount == null ? '' : `¥${formatCurrency(invoice.amount)}`
  return [invoice.contract?.customer?.name?.trim(), date, amount].filter(Boolean).join(' | ')
}

const invoiceLabel = (invoice: Invoice) => [invoice.invoice_number?.trim(), invoiceInfo(invoice)]
  .filter(Boolean).join(' | ') || '发票信息不可用'
const selectedLabel = computed(() => selected.value ? invoiceLabel(selected.value)
  : resolving.value ? '正在加载发票…' : '发票信息不可用')

function handleChange(value: number | null) {
  const invoice = invoices.value.find(item => item.id === value) || null
  if (props.disabled || !kitId.value || (value != null && !invoice)) return
  emit('update:modelValue', value ?? null)
  emit('change', value ?? null, invoice)
}
</script>

<style scoped>
.invoice-option {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.invoice-number {
  font-weight: 500;
  color: #333;
}

.invoice-info {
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
