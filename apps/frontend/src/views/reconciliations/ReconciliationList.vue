<template>
  <div class="page-container checks">
    <header class="page-header">
      <div>
        <h2 class="page-title">{{ legacy ? '历史对账单' : selecting ? '待核对收款' : '逐笔对账' }}
          <el-tag v-if="selecting" size="small">{{ total }} 笔</el-tag>
        </h2>
        <p class="page-description">{{ legacy ? '旧版对账单仅供查阅，不参与逐笔核对统计。' : selecting
          ? '只显示已到账、尚未提交或已退回的流水。' : '按到账流水核对；还有尾款未收，不影响已到账的款项。' }}</p>
      </div>
      <div class="buttons">
        <template v-if="!legacy && !selecting">
          <el-button text @click="switchView('legacy')">历史对账单</el-button>
          <el-button :icon="List" @click="switchView('select')">待核对收款</el-button>
          <el-button type="primary" :icon="Plus" @click="switchView('select')">选择收款</el-button>
        </template>
        <template v-else>
          <el-button :icon="Back" @click="switchView()">返回</el-button>
          <el-button v-if="selecting" type="primary" :disabled="!selected.length || loading" @click="dialog = selected">批量核对</el-button>
        </template>
      </div>
    </header>
    <el-alert v-if="!kit.currentKitId" title="请先选择套账" type="warning" :closable="false" />
    <template v-else>
      <section v-if="!legacy && !selecting" class="panel totals">
        <div><span><el-icon><Checked /></el-icon> 已核对</span><strong>{{ stats?.checked ?? '—' }} 笔</strong><small>含本人审批和免审批</small></div>
        <div><span>待核对</span><strong>{{ stats?.unchecked ?? '—' }} 笔</strong><small>含已退回、已收齐的尾款</small></div>
        <div><span>待审批</span><strong>{{ stats?.pending ?? '—' }} 笔</strong><small>指定审批人可处理</small></div>
        <div><span>本年收款</span><strong>{{ stats?.thisYear ?? '—' }} 笔</strong><small>按到账日统计</small></div>
      </section>
      <section class="panel body" v-loading="loading">
        <form v-if="!legacy" class="filters" @submit.prevent="search">
          <el-input v-model="filters.keyword" :prefix-icon="Search" clearable placeholder="收款编号、客户、流水号或发票" aria-label="搜索收款" />
          <el-select v-if="selecting" v-model="filters.method" placeholder="全部收款方式" clearable aria-label="收款方式">
            <el-option v-for="(label, key) in methods" :key="key" :value="key" :label="label" />
          </el-select>
          <template v-else>
            <el-select v-model="filters.status" placeholder="全部状态" clearable aria-label="核对状态">
              <el-option label="已核对" value="checked" /><el-option label="待核对" value="unchecked" />
              <el-option label="待审批" value="pending" /><el-option label="已退回" value="rejected" />
            </el-select>
            <el-select v-model="filters.approval" placeholder="全部审批方式" clearable aria-label="审批方式">
              <el-option label="本人审批" value="self" /><el-option label="他人审批" value="other" />
              <el-option label="免审批" value="exempt" />
            </el-select>
          </template>
          <el-button native-type="submit" type="primary">查询</el-button>
          <el-button link type="primary" @click="reset">重置</el-button>
          <small v-if="!selecting">最新到账优先</small>
        </form>
        <el-alert v-if="failed" type="error" title="加载失败，请重试" :closable="false">
          <el-button link type="primary" @click="load">重新加载</el-button>
        </el-alert>
        <el-table v-else-if="legacy" :data="records" empty-text="暂无历史对账单">
          <el-table-column label="原对账单号" min-width="180">
            <template #default="{ row }"><router-link :to="`/reconciliations/${row.id}`">{{ row.reconciliation_number }}</router-link></template>
          </el-table-column>
          <el-table-column label="发票号码" min-width="135"><template #default="{ row }">{{ row.invoice?.invoice_number || '—' }}</template></el-table-column>
          <el-table-column label="原收款金额（元）" min-width="150" align="right"><template #default="{ row }">{{ money(row.paid_amount) }}</template></el-table-column>
          <el-table-column label="原对账状态" width="120"><template #default="{ row }: { row: Reconciliation }">{{ legacyStatus[row.status] }}</template></el-table-column>
          <el-table-column label="原审批状态" width="120"><template #default="{ row }: { row: Reconciliation }">{{ legacyApproval[row.approval_status] }}</template></el-table-column>
          <el-table-column label="对账时间" min-width="165"><template #default="{ row }">{{ dateText(row.reconciled_at, true) }}</template></el-table-column>
          <el-table-column label="操作" width="80"><template #default="{ row }"><el-button link type="primary" @click="router.push(`/reconciliations/${row.id}`)">查看</el-button></template></el-table-column>
        </el-table>
        <el-table v-else :key="selecting ? 'select' : 'all'" :data="result?.items || []" row-key="id" empty-text="暂无符合条件的已到账收款"
          @selection-change="setSelection">
          <el-table-column v-if="selecting" type="selection" :selectable="canSubmit" width="48" />
          <el-table-column label="收款 / 日期" min-width="115">
            <template #default="{ row }"><router-link :to="`/payments/${row.id}`">PAY-{{ row.id }}</router-link><small>{{ dateText(row.payment_date) }}</small></template>
          </el-table-column>
          <el-table-column label="付款方 / 流水号" min-width="170">
            <template #default="{ row }">{{ checkParty(row) }}<small>{{ row.reference_number || methods[row.payment_method] }}</small></template>
          </el-table-column>
          <el-table-column label="到账金额（元）" min-width="134" align="right"><template #default="{ row }"><b>{{ money(row.amount) }}</b></template></el-table-column>
          <el-table-column :label="selecting ? '关联发票 / 合同' : '关联业务'" min-width="192">
            <template #default="{ row }">
              {{ selecting ? invoices(row) : contracts(row) }}<small>{{ selecting ? contracts(row) : invoices(row) }}</small>
            </template>
          </el-table-column>
          <el-table-column v-if="selecting" label="发票收款情况" min-width="145">
            <template #default="{ row }">
              <el-tag v-if="!row.links.length" type="info">未关联</el-tag>
              <el-tag v-else-if="row.links.length > 1">多笔分配</el-tag>
              <el-tag v-else-if="!row.links[0].invoice_id" type="info">未开票</el-tag>
              <el-tag v-else-if="outstanding(row.links[0])" type="warning">部分收款</el-tag>
              <el-tag v-else type="success">{{ isTail(row) ? '已收齐 · 尾款' : '已结清' }}</el-tag>
            </template>
          </el-table-column>
          <template v-else>
            <el-table-column label="核对状态" width="100"><template #default="{ row }"><CheckStatus :status="row.check_status" /></template></el-table-column>
            <el-table-column label="审批情况" min-width="110"><template #default="{ row }">{{ approvalText(row) }}</template></el-table-column>
          </template>
          <el-table-column label="操作" fixed="right" width="116">
            <template #default="{ row }">
              <el-button link type="primary" @click="router.push(`/reconciliations/${row.id}?payment=1`)">查看</el-button>
              <el-button v-if="canSubmit(row)" link type="primary" @click="dialog = [row]">{{ row.check_status === 'rejected' ? '重提' : '核对' }}</el-button>
              <el-button v-else-if="row.check_status === 'pending' && result?.canApprove" link type="primary" @click="dialog = [row]">审批</el-button>
              <el-button v-else-if="canCorrect(row)" link type="primary" @click="router.push(`/payments/${row.id}/edit`)">更正</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div v-if="selecting" class="selection">
          <span aria-live="polite">已选 {{ selected.length }} 笔，合计 {{ money(selectedTotal(selected)) }}</span>
          <el-button type="primary" plain :disabled="!selected.length || loading" @click="dialog = selected">核对所选</el-button>
        </div>
        <el-pagination v-if="!failed && (!selecting || total > pageSize)" :current-page="page" :page-size="pageSize" :total="total"
          :page-sizes="[7, 20, 50, 100]" :pager-count="5" layout="total, sizes, prev, pager, next"
          @current-change="changePage" @size-change="changeSize" />
      </section>
      <section v-for="link in selectedInvoices" :key="link.invoice_id!" class="panel progress">
        <div class="selection"><b>所选发票收款进度</b><router-link :to="`/invoices/${link.invoice_id}`">{{ link.invoice_number }} ›</router-link></div>
        <div class="totals">
          <div>票面金额<strong>{{ money(link.total_amount) }}</strong></div>
          <div>累计到账 · {{ link.receipts?.length || 0 }} 笔<strong>{{ money(link.received || 0) }}</strong></div>
          <div>已核对<strong>{{ money(link.checked || 0) }}</strong></div>
          <div>本次待核对分配金额<strong>{{ money(link.selected / 100) }}</strong></div>
        </div>
        <small>只核对所选收款，其他流水的审批结果不变。</small>
      </section>
      <CheckDialog v-if="dialog?.length && result" :rows="dialog" :settings="result" @close="dialog = null" @refresh="load" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Back, Checked, List, Plus, Search } from '@element-plus/icons-vue'
import { reconciliationApi, type CheckLink, type CheckPage, type CheckRow, type CheckStats } from '@/api/reconciliation'
import type { Reconciliation } from '@/api/types'
import { useKitStore } from '@/stores/kit'
import { cents, methods, money } from '../payments/receipt'
import { approvalText, canCorrect, canSubmit, checkParty, dateText, legacyApproval, legacyStatus, outstanding, selectedTotal } from './checks'
import CheckDialog from './CheckDialog.vue'
import CheckStatus from './CheckStatus.vue'

const route = useRoute()
const router = useRouter()
const kit = useKitStore()
const selecting = computed(() => route.query.view === 'select')
const legacy = computed(() => route.query.view === 'legacy')
const initial = () => ({ keyword: '', method: '', status: '', approval: '' })
const filters = reactive(initial())
let applied = initial()
const page = ref(1)
const pageSize = ref(7)
const total = ref(0)
const failed = ref(false)
const loading = ref(false)
const result = ref<CheckPage>()
const stats = ref<CheckStats>()
const records = ref<Reconciliation[]>([])
const selected = ref<CheckRow[]>([])
const dialog = ref<CheckRow[] | null>(null)
const selectedInvoices = computed(() => {
  const grouped = new Map<number, CheckLink & { selected: number }>()
  for (const row of selected.value) {
    for (const link of row.links) {
      if (!link.invoice_id) continue
      const entry = grouped.get(link.invoice_id) || { ...link, selected: 0 }
      entry.selected += cents(link.amount)
      grouped.set(link.invoice_id, entry)
    }
  }
  return [...grouped.values()]
})
function contracts(row: CheckRow) {
  const labels = new Map<number, string>()
  for (const link of row.links) {
    labels.set(link.contract_id, `${link.title} · ${link.business_category_name || '未分类'}`)
  }
  return [...labels.values()].join('；') || '未关联'
}
function invoices(row: CheckRow) {
  const links = row.links.filter(link => link.invoice_id)
  return links.length > 1 ? `${links.length} 张发票` : links[0]?.invoice_number || '未关联发票'
}
function isTail(row: CheckRow) {
  const link = row.links[0]
  return (link.receipts?.length || 0) > 1 && link.receipts?.[link.receipts.length - 1].id === row.id
    && cents(link.received || 0) >= cents(link.total_amount)
    && cents(link.received || 0) - cents(link.amount) < cents(link.total_amount)
}
function setSelection(rows: CheckRow[]) { selected.value = rows }
function switchView(view?: string) { router.push({ path: '/reconciliations', query: { view } }) }
function changePage(value: number) { page.value = value; load() }
function changeSize(value: number) { pageSize.value = value; changePage(1) }
function search() {
  applied = { ...filters }
  if (route.query.paymentId) {
    router.replace({ query: { view: route.query.view } })
    return
  }
  changePage(1)
}
function reset() { Object.assign(filters, initial()); search() }
let sequence = 0
async function load() {
  const current = ++sequence
  dialog.value = null
  selected.value = []
  result.value = undefined
  records.value = []
  failed.value = false
  loading.value = false
  if (!kit.currentKitId) return
  const pagination = { page: page.value, pageSize: pageSize.value }
  loading.value = true
  try {
    if (legacy.value) {
      const { data } = await reconciliationApi.getReconciliations(pagination)
      if (current !== sequence || !data) return
      records.value = data.items
      total.value = data.total
    } else {
      const [list, summary] = await Promise.all([
        reconciliationApi.listChecks({ ...pagination, ...applied,
          paymentId: route.query.paymentId ? Number(route.query.paymentId) : undefined,
          status: selecting.value ? 'unchecked' : applied.status }),
        selecting.value ? undefined : reconciliationApi.getStats(),
      ])
      if (current !== sequence || !list.data) return
      result.value = list.data
      total.value = list.data.total
      stats.value = summary?.data
    }
    if (page.value > 1 && (page.value - 1) * pageSize.value >= total.value) changePage(1)
  } catch {
    if (current === sequence) failed.value = true
  } finally {
    if (current === sequence) loading.value = false
  }
}
watch([() => kit.currentKitId, () => route.query.view, () => route.query.paymentId], ([kitId, view, id], old) => {
  if (kitId !== old?.[0] || view !== old?.[1] || id) {
    applied = initial()
    Object.assign(filters, applied, { keyword: id ? `PAY-${id}` : '' })
  }
  total.value = 0
  stats.value = undefined
  changePage(1)
}, { immediate: true })
</script>

<style scoped>
.checks { font-variant-numeric: tabular-nums; color: var(--color-text-primary); }
.page-header, .selection, .buttons, .filters { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.page-header, .selection { justify-content: space-between; }
.page-header .el-button, .filters .el-button { margin: 0; }
.panel { border: 1px solid var(--color-border-base); border-radius: 14px; background: white; margin-bottom: 16px; overflow: hidden; }
.totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); font-size: 13px; color: var(--color-text-regular); }
.totals > div { padding: 20px; position: relative; overflow-wrap: anywhere; }
.totals > div + div::before { content: ''; position: absolute; inset: 20px auto 20px 0; border-left: 1px solid var(--color-border-base); }
.totals > div:first-child { background: radial-gradient(ellipse at 70% -30%, #f6f5ff 68%, #eeeaff 69%, white 96%); color: #543bf5; }
.totals strong { display: block; font-size: 23px; margin: 8px 0; color: var(--color-text-primary); }
.totals > div:nth-child(2) strong { color: #9f6100; }
.totals > div:nth-child(3) strong, .progress .totals > div:last-child strong { color: #543bf5; }
small { display: block; font-size: 12px; color: var(--color-text-secondary); margin-top: 4px; }
.filters { margin-bottom: 16px; }
.filters .el-input { width: 265px; max-width: 100%; }
.filters .el-select { width: 142px; }
.filters small { margin-left: auto; }
.body, .progress { padding: 18px 20px; }
.body .el-table { font-size: 13px; }
.body :deep(.el-table .cell) { white-space: normal; overflow-wrap: anywhere; word-break: normal; }
.checks { min-width: 0; overflow-wrap: anywhere; }
.page-title { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.el-pagination { overflow-x: auto; }
.body :deep(.el-table td.el-table__cell) { padding: 11px 0; }
.body :deep(.el-table th.el-table__cell) { background: var(--color-bg-page); }
.el-pagination { display: flex; justify-content: flex-end; flex-wrap: wrap; margin-top: 18px; gap: 5px; }
.el-pagination :deep(.el-pagination__total) { margin-right: auto; }
.body .selection { margin-top: 14px; color: var(--color-text-secondary); font-size: 13px; }
.progress .totals { margin: 14px 0; background: #f7f7ff; border-radius: 8px; }
.progress strong { font-size: 18px; }
.progress .totals > div:nth-child(2) strong { color: #087e68; }
a { color: #543bf5; text-decoration: none; }
a:hover { text-decoration: underline; }
@media (max-width: 820px) {
  .totals { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .totals > div, .body, .progress { padding: 12px; }
  .filters small { display: none; }
  .filters .el-input { width: 100%; }
  .filters .el-select { width: calc(50% - 5px); }
}
</style>
