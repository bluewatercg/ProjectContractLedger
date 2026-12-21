<template>
  <div v-loading="loading" class="page-container detail">
    <div class="page-header">
      <div>
        <h2 class="page-title">{{ isPayment ? '对账详情' : '历史对账单' }}
          <CheckStatus v-if="row" :status="row.check_status" />
          <el-tag v-else-if="record" type="info">只读</el-tag>
        </h2>
        <p v-if="row" class="page-description">{{ checkParty(row) }} · PAY-{{ row.id }}</p>
      </div>
      <div class="buttons">
        <el-button @click="router.push(isPayment ? '/reconciliations' : '/reconciliations?view=legacy')">返回</el-button>
        <template v-if="row">
          <el-button v-if="canSubmit(row)" type="primary" @click="open = true">{{ row.check_status === 'rejected' ? '重新提交' : '核对' }}</el-button>
          <el-button v-else-if="row.check_status === 'pending' && result?.canApprove" type="primary" @click="open = true">审批</el-button>
          <el-button v-else-if="canCorrect(row)" @click="router.push(`/payments/${row.id}/edit`)">更正收款</el-button>
        </template>
      </div>
    </div>
    <template v-if="row && result">
      <section class="overview panel">
        <div>本笔到账<strong>{{ money(row.amount) }}</strong><router-link :to="`/payments/${row.id}`">PAY-{{ row.id }} · {{ methods[row.payment_method] }}</router-link></div>
        <div>到账日期<strong>{{ dateText(row.payment_date) }}</strong>已到账</div>
        <div>审批情况<strong>{{ approvalText(row) }}</strong>{{ row.check_status === 'pending' ? `指定审批人：${result.approvers.join('、')}` : row.submitter ? `提交人：${row.submitter}` : '尚未提交' }}</div>
        <div>关联发票待收<strong>{{ invoices.length ? money(unpaid) : '—' }}</strong>{{ invoices.length ? `共 ${invoices.length} 张发票` : '未关联发票' }}</div>
      </section>
      <div class="columns">
        <section class="panel summary">
          <h3>本笔核对 <router-link :to="`/payments/${row.id}`">查看收款</router-link></h3>
          <dl>
            <div><dt>实际付款方</dt><dd>{{ row.payer_name?.trim() || '未登记' }}</dd></div>
            <div><dt>合同客户</dt><dd>{{ contractCustomers(row) || (row.links.length ? '未登记' : '未关联合同') }}</dd></div>
            <div><dt>银行流水号</dt><dd>{{ row.reference_number || '未登记' }}</dd></div>
            <div><dt>提交人</dt><dd>{{ row.submitter?.trim() || (row.check_status === 'unchecked' ? '尚未提交' : '提交人姓名缺失') }}</dd></div>
            <div v-if="row.notes"><dt>收款备注</dt><dd>{{ row.notes }}</dd></div>
            <div v-if="row.check_notes"><dt>核对备注</dt><dd>{{ row.check_notes }}</dd></div>
            <div v-if="row.review_notes"><dt>审批意见</dt><dd>{{ row.review_notes }}</dd></div>
          </dl>
          <el-alert type="info" :closable="false" show-icon title="只核对本笔到账，未收金额不算核对差异。" />
        </section>
        <CheckHistory :payment-id="row.id" :revision="row.revision" />
      </div>
      <section class="panel summary">
        <h3>对应合同与发票</h3>
        <el-table :data="row.links" empty-text="尚未关联合同或发票，仍可核对本笔到账">
          <el-table-column label="合同 / 客户" min-width="180">
            <template #default="{ row: link }">
              <router-link :to="`/contracts/${link.contract_id}`">{{ checkContract(link) }}</router-link>
              <div v-if="link.title?.trim()">{{ link.contract_number }}</div>
              <small>{{ link.customer_name?.trim() || '合同客户信息缺失' }}</small>
            </template>
          </el-table-column>
          <el-table-column label="发票编号" min-width="115"><template #default="{ row: link }"><router-link v-if="link.invoice_id" :to="`/invoices/${link.invoice_id}`">{{ link.invoice_number?.trim() || '发票编号缺失' }}</router-link><span v-else>未关联发票</span></template></el-table-column>
          <el-table-column label="本笔分配（元）" min-width="136" align="right"><template #default="{ row: link }">{{ money(link.amount) }}</template></el-table-column>
          <el-table-column label="票面金额（元）" min-width="136" align="right"><template #default="{ row: link }">{{ link.invoice_id ? money(link.total_amount) : '—' }}</template></el-table-column>
          <el-table-column label="累计到账（元）" min-width="136" align="right"><template #default="{ row: link }">{{ link.invoice_id ? money(link.received || 0) : '—' }}</template></el-table-column>
          <el-table-column label="已核对（元）" min-width="130" align="right"><template #default="{ row: link }">{{ link.invoice_id ? money(link.checked || 0) : '—' }}</template></el-table-column>
          <el-table-column label="待收（元）" min-width="120" align="right"><template #default="{ row: link }">{{ link.invoice_id ? money(outstanding(link)) : '—' }}</template></el-table-column>
          <el-table-column label="收款情况" min-width="110"><template #default="{ row: link }">{{ !link.invoice_id ? '—' : outstanding(link) ? '部分收款' : '已结清' }}</template></el-table-column>
        </el-table>
      </section>
      <CheckDialog v-if="open" :rows="[row]" :settings="result" @close="open = false" @refresh="load" />
    </template>
    <section v-else-if="record" class="panel summary">
      <el-alert type="info" :closable="false" title="以下为原对账单快照，历史差异不计入逐笔核对。" />
      <el-descriptions :column="2" border>
        <el-descriptions-item label="对账单号">{{ record.reconciliation_number }}</el-descriptions-item>
        <el-descriptions-item label="发票号码">{{ record.invoice?.invoice_number || '—' }}</el-descriptions-item>
        <el-descriptions-item label="原对账状态">{{ legacyStatus[record.status] }}</el-descriptions-item>
        <el-descriptions-item label="原审批状态">{{ legacyApproval[record.approval_status] }}</el-descriptions-item>
        <el-descriptions-item label="票面金额">{{ money(record.invoice_amount) }}</el-descriptions-item>
        <el-descriptions-item label="已收金额">{{ money(record.paid_amount) }}</el-descriptions-item>
        <el-descriptions-item label="原差异金额">{{ money(record.difference_amount) }}</el-descriptions-item>
        <el-descriptions-item label="原差异原因">{{ record.difference_reason || '—' }}</el-descriptions-item>
        <el-descriptions-item label="对账人">{{ record.reconciledByUser?.full_name || record.reconciledByUser?.username || '—' }} · {{ dateText(record.reconciled_at, true) }}</el-descriptions-item>
        <el-descriptions-item label="审批人">{{ record.approvedByUser?.full_name || record.approvedByUser?.username || '—' }} · {{ dateText(record.approved_at, true) }}</el-descriptions-item>
        <el-descriptions-item label="备注">{{ record.notes || '—' }}</el-descriptions-item>
      </el-descriptions>
      <h3>原对账明细</h3>
      <el-table :data="record.details || []">
        <el-table-column label="收款编号"><template #default="{ row: item }">PAY-{{ item.payment_id }}</template></el-table-column>
        <el-table-column label="收款日期"><template #default="{ row: item }">{{ dateText(item.payment_date) }}</template></el-table-column>
        <el-table-column label="金额（元）" align="right"><template #default="{ row: item }">{{ money(item.payment_amount) }}</template></el-table-column>
        <el-table-column label="收款方式"><template #default="{ row: item }">{{ methods[item.payment_method] || item.payment_method }}</template></el-table-column>
        <el-table-column label="流水号" prop="reference_number" />
        <el-table-column label="匹配情况"><template #default="{ row: item }">{{ item.is_matched ? '已匹配' : '未匹配' }}</template></el-table-column>
        <el-table-column label="备注" prop="notes" />
      </el-table>
    </section>
    <el-empty v-else-if="!loading" :description="failed ? '读取失败，请重试' : '当前套账中没有这条记录'">
      <el-button v-if="failed" @click="load">重新加载</el-button>
    </el-empty>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useKitStore } from '@/stores/kit'
import { reconciliationApi, type CheckPage } from '@/api/reconciliation'
import type { Reconciliation } from '@/api/types'
import { cents, methods, money } from '../payments/receipt'
import { approvalText, canCorrect, canSubmit, checkContract, checkParty, contractCustomers, dateText, legacyApproval, legacyStatus, outstanding } from './checks'
import CheckDialog from './CheckDialog.vue'
import CheckHistory from './CheckHistory.vue'
import CheckStatus from './CheckStatus.vue'

const kit = useKitStore()
const route = useRoute()
const router = useRouter()
const isPayment = computed(() => route.query.payment === '1')
const record = ref<Reconciliation>()
const result = ref<CheckPage>()
const row = computed(() => result.value?.items[0])
const invoices = computed(() => row.value?.links.filter(link => link.invoice_id) || [])
const unpaid = computed(() => invoices.value.reduce((sum, link) => sum + cents(outstanding(link)), 0) / 100)
const open = ref(false)
const loading = ref(false)
const failed = ref(false)
let sequence = 0
async function load() {
  const current = ++sequence
  result.value = undefined
  record.value = undefined
  open.value = loading.value = failed.value = false
  const id = Number(route.params.id)
  if (!Number.isSafeInteger(id) || id <= 0 || !kit.currentKitId) return
  loading.value = true
  try {
    if (isPayment.value) {
      const { data } = await reconciliationApi.listChecks({ paymentId: id })
      if (sequence === current) result.value = data
    } else {
      const { data } = await reconciliationApi.getReconciliationById(id)
      if (sequence === current) record.value = data
    }
  } catch {
    if (sequence === current) failed.value = true
  } finally {
    if (sequence === current) loading.value = false
  }
}
watch([() => route.params.id, isPayment, () => kit.currentKitId], load, { immediate: true })
</script>

<style scoped>
.detail { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.page-header { margin: 0; flex-wrap: wrap; gap: 12px; }
.panel { background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
.page-title, .buttons { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.buttons .el-button { margin: 0; }
h3 { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
h3 a { font-size: 14px; font-weight: 400; }
.overview > div + div { border-left: 1px solid var(--color-border-base); }
.overview > div:last-child strong { color: #a96107; }
:deep(.el-table .cell) { white-space: normal; overflow-wrap: anywhere; word-break: normal; }
.summary { padding: 20px; min-width: 0; }
.overview { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); font-size: 13px; color: var(--color-text-secondary); overflow: hidden; }
.overview > div { padding: 22px; }
.overview > div:first-child { background: radial-gradient(ellipse at 70% -30%, #f6f5ff 68%, #eeeaff 69%, white 96%); }
strong { display: block; font-size: 21px; margin: 10px 0; color: var(--color-text-primary); }
.columns { display: grid; gap: 16px; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); }
h3 { margin: 0 0 18px; font-size: 16px; }
dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; margin-bottom: 20px; }
dt { color: var(--color-text-secondary); font-size: 13px; }
dd { margin: 6px 0 0; white-space: pre-line; }
a { color: #543bf5; text-decoration: none; }
.el-descriptions { margin: 18px 0; white-space: pre-line; }
@media (max-width: 860px) {
  .overview { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .overview > div { padding: 12px; }
  .columns { grid-template-columns: minmax(0, 1fr); }
  strong { font-size: 17px; }
}
</style>
