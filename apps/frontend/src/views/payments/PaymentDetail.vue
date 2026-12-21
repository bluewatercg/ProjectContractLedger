<template>
  <div v-loading="loading" class="page-container">
    <header class="page-header">
      <div>
        <h2 class="page-title">收款详情 <template v-if="payment">
          <el-tag :type="payment.status === 'completed' ? 'success' : 'info'">{{ statusText[payment.status || ''] }}</el-tag>
          <small>PAY-{{ payment.id }}</small>
        </template></h2>
        <p v-if="payment" class="page-description">{{ payerName(payment, kit.currentKitId) }} ／ 银行流水号 {{ payment.reference_number || '未填写流水号' }}</p>
      </div>
      <div class="header-actions">
        <el-button @click="router.back()">返回</el-button>
        <template v-if="payment">
          <el-button @click="router.push(`/payments/${id}/edit`)">编辑收款</el-button>
          <el-button type="primary" @click="allocate">调整分配</el-button>
        </template>
      </div>
    </header>
    <template v-if="payment">
      <ReceiptSummary :amount="payment.amount" :totals="totals">
        <template #receipt>{{ payment.payment_date?.slice(0, 10) }} · {{ methods[payment.payment_method] }}</template>
        <template #contracts>{{ payment.allocations?.length || 0 }} 行分配明细</template>
        <template #bills>{{ totals.invoiced ? '已关联发票' : '尚未关联发票' }}</template>
        <template #reminder>{{ totals.remaining > 0 ? (payment.reminder_date ? payment.reminder_date.slice(0, 10) + ' 提醒' : '未设置提醒') : totals.remaining === 0 ? '已全部分配' : '请调整分配金额' }}</template>
      </ReceiptSummary>
      <section class="sheet">
        <h3>关联明细</h3>
        <el-table :data="payment.allocations" empty-text="尚未分配到合同">
          <el-table-column label="合同 / 客户" min-width="180">
            <template #default="{ row }">
              <el-link v-if="row.contract" type="primary" @click="router.push(`/contracts/${row.contract_id}`)">{{ contractLabel(row.contract) }}</el-link>
              <span v-else>合同信息缺失</span>
              <small>{{ row.contract?.customer?.name?.trim() || '合同客户信息缺失' }}</small>
            </template>
          </el-table-column>
          <el-table-column label="关联发票" min-width="155">
            <template #default="{ row }">
              <el-link v-if="row.invoice_id && row.invoice?.invoice_number?.trim()" type="primary" @click="router.push(`/invoices/${row.invoice_id}`)">{{ row.invoice.invoice_number }}</el-link>
              <span v-else>{{ row.invoice_id ? '发票编号缺失' : '未关联发票' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="收款计划" min-width="130">
            <template #default="{ row }">{{ row.plan_id ? row.plan?.phase_name?.trim() || '计划名称缺失' : '未指定' }}</template>
          </el-table-column>
          <el-table-column label="分配金额" align="right" min-width="130">
            <template #default="{ row }">{{ money(row.amount) }}</template>
          </el-table-column>
          <el-table-column label="操作" fixed="right" width="166">
            <template #default="{ row }">
              <el-button v-if="row.invoice_id" link type="primary" @click="router.push(`/invoices/${row.invoice_id}`)">查看发票</el-button>
              <template v-else>
                <el-button link type="primary" @click="allocate">补选关联发票</el-button>
                <el-button link @click="router.push(`/invoices/create?contractId=${row.contract_id}`)">开票</el-button>
              </template>
            </template>
          </el-table-column>
        </el-table>
        <p class="reminder" v-if="totals.remaining > 0">待分配余额 {{ money(totals.remaining) }} · {{ payment.reminder_date?.slice(0, 10) || '未设置提醒' }}
          <el-button link type="primary" @click="allocate">修改提醒日期</el-button>
        </p>
      </section>
      <div class="columns">
        <section class="sheet">
          <h3>收款信息</h3>
          <el-descriptions :column="2">
            <el-descriptions-item label="实际付款方">{{ actualPayer(payment, kit.currentKitId) || '未登记' }}</el-descriptions-item>
            <el-descriptions-item label="所属套账">{{ kit.currentKit?.name }}</el-descriptions-item>
            <el-descriptions-item label="到账日期">{{ payment.payment_date?.slice(0, 10) }}</el-descriptions-item>
            <el-descriptions-item label="收款方式">{{ methods[payment.payment_method] }}</el-descriptions-item>
            <el-descriptions-item label="到账状态">{{ statusText[payment.status || ''] }}</el-descriptions-item>
            <el-descriptions-item label="核对状态">
              <CheckStatus :status="payment.check_status" />
              <el-button link type="primary" @click="router.push({ path: '/reconciliations', query: { paymentId: payment.id } })">前往核对</el-button>
            </el-descriptions-item>
            <el-descriptions-item label="登记时间">{{ payment.created_at }}</el-descriptions-item>
            <el-descriptions-item label="更新时间">{{ payment.updated_at }}</el-descriptions-item>
            <el-descriptions-item label="备注" :span="2">{{ payment.notes || '—' }}</el-descriptions-item>
          </el-descriptions>
        </section>
        <CheckHistory :payment-id="payment.id" />
      </div>
      <section v-if="payment.history?.length" class="sheet">
        <h3>修改记录</h3>
        <el-table :data="payment.history">
          <el-table-column prop="created_at" label="修改时间" min-width="180" />
          <el-table-column label="操作人" min-width="130">
            <template #default="{ row }">{{ row.changed_by_name?.trim() || '操作人姓名缺失' }}</template>
          </el-table-column>
          <el-table-column label="修改前到账" align="right" min-width="120">
            <template #default="{ row }">{{ money(row.previous_data.amount) }}</template>
          </el-table-column>
          <el-table-column label="修改前已分配" align="right" min-width="140">
            <template #default="{ row }">{{ money(allocationTotals(row.previous_data.amount, row.previous_data.allocations).allocated) }}</template>
          </el-table-column>
          <el-table-column prop="reason" label="说明" min-width="180" />
        </el-table>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { paymentApi } from '@/api/payment'
import type { Payment } from '@/api/types'
import { useKitStore } from '@/stores/kit'
import CheckHistory from '@/views/reconciliations/CheckHistory.vue'
import ReceiptSummary from './ReceiptSummary.vue'
import CheckStatus from '@/views/reconciliations/CheckStatus.vue'
import { actualPayer, allocationTotals, contractLabel, methods, money, payerName, statusText } from './receipt'

const router = useRouter()
const kit = useKitStore()
const id = Number(useRoute().params.id)
const payment = ref<Payment>()
const loading = ref(false)
const totals = computed(() => allocationTotals(payment.value?.amount || 0, payment.value?.allocations || []))
const allocate = () => router.push(`/payments/${id}/edit?allocate=1`)
watch(() => kit.currentKitId, async kitId => {
  payment.value = undefined
  if (!kitId) return
  loading.value = true
  try {
    const { data } = await paymentApi.getPaymentById(id)
    if (kit.currentKitId === kitId) payment.value = data
  } catch {
    ElMessage.error('无法加载收款详情')
  } finally {
    loading.value = false
  }
}, { immediate: true })
</script>

<style scoped>
.page-container { min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.page-header, .page-title, .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.page-header .el-button { margin: 0; }
.page-description { margin: 6px 0 0; color: var(--color-text-secondary); font-size: 14px; }
:deep(.el-table .cell) { white-space: normal; overflow-wrap: anywhere; word-break: normal; }
.sheet { padding: 20px; min-width: 0; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
.columns { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 18px; margin: 18px 0; }
h3 { margin: 0 0 18px; font-size: 16px; }
small { display: block; color: var(--color-text-secondary); font-size: 13px; font-weight: 400; }
.reminder { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; padding: 12px; background: #fff8eb; color: #995e10; margin: 14px 0 0; font-size: 14px; }
:deep(.el-descriptions__table) { table-layout: fixed; }
@media (max-width: 960px) { .columns { grid-template-columns: minmax(0, 1fr); } }
</style>
