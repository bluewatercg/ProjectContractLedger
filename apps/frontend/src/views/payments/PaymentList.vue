<template>
  <div class="page-container">
    <div class="page-header">
      <div>
        <h2 class="page-title">收款管理</h2>
        <p class="page-description">{{ kit.currentKit?.name }} · 本页已到账流水小计</p>
      </div>
      <div class="header-actions">
        <el-button @click="filters.unallocated = true; search()">待分配</el-button>
        <el-button type="primary" @click="router.push('/payments/create')">登记收款</el-button>
      </div>
    </div>
    <ReceiptSummary :amount="summary.amount" :totals="summary.totals" label="本页到账">
      <template #receipt>按实际到账日期统计</template>
      <template #contracts>含未关联发票的分配</template>
      <template #bills>已分配金额中的开票部分</template>
      <template #reminder>含部分分配的余额</template>
    </ReceiptSummary>
    <div class="ledger">
      <div class="filters">
          <el-tag v-if="filters.contractId" closable @close="filters.contractId = undefined; search()">合同：{{ filterLabel }}</el-tag>
          <el-input v-model="filters.keyword" clearable placeholder="付款方、收款编号或流水号" style="width: 230px" @keyup.enter="search" @clear="search" />
          <el-select v-model="filters.unallocated" clearable placeholder="全部分配状态" @change="search">
            <el-option label="待分配（含部分）" :value="true" />
          </el-select>
          <el-select v-model="filters.checkStatus" clearable placeholder="全部对账状态" @change="search">
            <el-option v-for="(label, key) in checks" :key="key" :value="key" :label="label" />
          </el-select>
          <InvoiceSelect :key="kit.currentKitId || 0" v-model="invoiceId" placeholder="发票筛选" width="160px" @change="(id: number | null) => { invoiceId = id; search() }" />
          <el-select v-model="filters.status" clearable placeholder="到账状态" @change="search">
            <el-option v-for="(label, key) in statusText" :key="key" :value="key" :label="label" />
          </el-select>
          <el-button type="primary" @click="search">查询</el-button>
          <el-button link type="primary" @click="reset">重置</el-button>
      </div>
      <el-table v-loading="loading" :data="payments" row-key="id">
        <el-table-column label="收款编号 / 日期" width="130">
          <template #default="{ row }">
            <el-link type="primary" @click="router.push(`/payments/${row.id}`)">PAY-{{ row.id }}</el-link>
            <small>{{ row.payment_date?.slice(0, 10) }}</small>
          </template>
        </el-table-column>
        <el-table-column label="付款方 / 流水号" min-width="165">
          <template #default="{ row }">{{ payerName(row, kit.currentKitId) }}<small>{{ row.reference_number || methods[row.payment_method] }}</small></template>
        </el-table-column>
        <el-table-column label="到账金额" min-width="135" align="right">
          <template #default="{ row }"><strong>{{ money(row.amount) }}</strong><small v-if="row.status !== 'completed'">{{ statusText[row.status] }}</small></template>
        </el-table-column>
        <el-table-column label="关联业务" min-width="190">
          <template #default="{ row }">
            <span v-if="!row.allocations?.length">未分配</span>
            <div v-for="(line, index) in row.allocations" :key="line.id ?? index">
              <el-link v-if="line.contract" type="primary" @click="router.push(`/contracts/${line.contract_id}`)">{{ contractLabel(line.contract) }}</el-link>
              <span v-else>合同信息缺失</span>
              <small>{{ line.invoice_id ? line.invoice?.invoice_number?.trim() || '发票编号缺失' : '未关联发票' }}</small>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="待分配" min-width="134" align="right">
          <template #default="{ row }">
            <strong :class="{ pending: row.remaining > 0 }">{{ money(row.remaining) }}</strong>
            <small v-if="row.remaining && row.reminder_date">{{ row.reminder_date.slice(0, 10) }} 提醒</small>
          </template>
        </el-table-column>
        <el-table-column label="核对状态" min-width="104">
          <template #default="{ row }"><CheckStatus :status="row.check_status" /></template>
        </el-table-column>
        <el-table-column label="操作" width="146" fixed="right">
          <template #default="{ row }">
            <div class="operations">
              <el-button link type="primary" @click="router.push(`/payments/${row.id}`)">查看</el-button>
              <el-button link type="primary" @click="router.push(`/payments/${row.id}/edit?allocate=1`)">分配</el-button>
              <el-button link type="primary" @click="router.push('/reconciliations')">核对</el-button>
              <el-button link @click="router.push(`/payments/${row.id}/edit`)">编辑</el-button>
              <el-button v-if="row.check_status === 'unchecked'" link type="danger" @click="remove(row.id)">删除</el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-model:current-page="page" :total="total" :page-size="20" layout="total, prev, pager, next" @current-change="load" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { paymentApi } from '@/api/payment'
import { contractApi } from '@/api/contract'
import type { Payment } from '@/api/types'
import { useKitStore } from '@/stores/kit'
import InvoiceSelect from '@/components/InvoiceSelect.vue'
import ReceiptSummary from './ReceiptSummary.vue'
import CheckStatus from '@/views/reconciliations/CheckStatus.vue'
import { allocationTotals, cents, checks, contractLabel, methods, money, payerName, statusText } from './receipt'

const router = useRouter()
const { query } = useRoute()
const kit = useKitStore()
const loading = ref(false)
const payments = ref<(Payment & { remaining: number })[]>([])
const page = ref(1)
const total = ref(0)
const invoiceId = ref<number | null>(Number(query.invoiceId) || null)
const filters = ref<Parameters<typeof paymentApi.getPayments>[0]>({
  status: typeof query.status === 'string' ? query.status : undefined,
  contractId: Number(query.contractId) || undefined,
  unallocated: query.unallocated === 'true' || undefined
})
const filterLabel = ref('正在加载合同…')
watch(() => filters.value.contractId, async (id, _, onCleanup) => {
  const kitId = kit.currentKitId
  if (!id || !kitId) return
  let stale = false
  onCleanup(() => { stale = true })
  try {
    const { data } = await contractApi.getContractById(id)
    if (stale || kit.currentKitId !== kitId) return
    filterLabel.value = data?.id === id && (data.kit_id == null || data.kit_id === kitId)
      ? contractLabel(data) : '合同信息缺失'
  } catch {
    if (!stale) filterLabel.value = '合同信息加载失败'
  }
}, { immediate: true })
const summary = computed(() => {
  const settled = payments.value.filter(p => p.status === 'completed')
  const amount = settled.reduce((sum, p) => sum + cents(p.amount), 0) / 100
  return { amount, totals: allocationTotals(amount, settled.flatMap(p => p.allocations)) }
})
let version = 0
async function load() {
  const request = ++version
  payments.value = []
  if (!kit.currentKitId) {
    loading.value = false
    return
  }
  loading.value = true
  try {
    const { data } = await paymentApi.getPayments({ ...filters.value, invoiceId: invoiceId.value || undefined,
      page: page.value, limit: 20, sortBy: 'payment_date', sortOrder: 'DESC' })
    if (request !== version || !data) return
    payments.value = data.items.map(p => ({ ...p, remaining: p.unallocated_amount ?? allocationTotals(p.amount, p.allocations).remaining }))
    total.value = data.total
  } catch {
    if (request === version) ElMessage.error('无法加载收款列表')
  } finally {
    if (request === version) loading.value = false
  }
}
function search() {
  page.value = 1
  load()
}
function reset() {
  invoiceId.value = null
  filters.value = {}
  total.value = 0
  search()
}
async function remove(id: number) {
  const current = kit.currentKitId
  const confirmed = await ElMessageBox.confirm(`确定删除 PAY-${id} 及其全部分配？`, '删除收款', { type: 'warning' }).then(() => true, () => false)
  if (!confirmed || !current || current !== kit.currentKitId) return
  const result = await paymentApi.deletePayment(id)
  if (result.success) {
    ElMessage.success('收款已删除')
    if (payments.value.length === 1 && page.value > 1) page.value--
    load()
  } else ElMessage.error(result.message || '删除失败')
}
watch(() => kit.currentKitId, reset)
load()
</script>

<style scoped>
.page-container { min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.page-header, .page-title, .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.page-header .el-button { margin: 0; }
.page-description { margin: 6px 0 0; color: var(--color-text-secondary); font-size: 14px; }
:deep(.el-table .cell) { white-space: normal; overflow-wrap: anywhere; word-break: normal; }
.ledger { padding: 18px 20px; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
.filters, .operations { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; }
.filters { margin-bottom: 16px; }
.filters > * { max-width: 100%; }
.filters .el-tag { height: auto; white-space: normal; padding-block: 5px; }
.filters :deep(.el-tag__content) { min-width: 0; }
.filters :deep(.el-select) { width: 144px; }
.filters .el-button, .operations .el-button { margin: 0; }
.operations { gap: 4px 8px; }
.el-table { font-size: 13px; }
small { display: block; margin-top: 4px; color: var(--color-text-secondary); }
.pending { color: #a96107; }
.el-pagination { justify-content: safe flex-end; margin-top: 18px; overflow-x: auto; }
.el-pagination :deep(.el-pagination__total) { margin-right: auto; }
</style>
