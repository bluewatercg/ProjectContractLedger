<template>
  <div class="report-index" :key="kit.currentKitId ?? 0">
    <header class="report-head">
      <h1>报表中心</h1>
      <el-radio-group v-model="group" aria-label="报表分组">
        <el-radio-button value="summary">汇总报表</el-radio-button>
        <el-radio-button value="operations">经营报表</el-radio-button>
      </el-radio-group>
      <div v-if="!selected" class="actions"><el-button disabled>打印</el-button><el-button type="primary" disabled>导出报表</el-button></div>
    </header>
    <el-tabs v-if="group === 'summary'" v-model="summary">
      <el-tab-pane v-for="item in summaries" :key="item.kind" :label="item.title" :name="item.kind">
        <ReportFilter v-if="selected && summary === item.kind" :key="item.kind" :kind="item.kind" :title="item.title"
          :date-label="item.date" :note="item.note" :initial-period="period" @applied="period = $event" @open="open" />
      </el-tab-pane>
    </el-tabs>
    <el-tabs v-else v-model="kind">
      <el-tab-pane v-for="(item, key) in reports" :key="key" :name="key" :label="item.label">
        <OperationsReport v-if="selected && kind === key" :key="key" :kind="key"
          :initial-period="period" @applied="period = $event" @open="open" />
      </el-tab-pane>
    </el-tabs>
    <section v-if="!selected" class="choose-kit">
      <h2>请选择具体套账</h2>
      <p>{{ group === 'operations' ? '经营' : '汇总' }}报表按单个套账统计。选择后再查看、打印或导出。</p>
      <el-select v-model="choice" placeholder="请选择套账" aria-label="套账" style="max-width: 248px">
        <el-option v-for="item in kit.kits" :key="item.id" :label="item.name" :value="item.id" />
      </el-select>
      <el-button type="primary" :disabled="!choice" @click="choice && kit.switchKit(choice)">选择套账</el-button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useKitStore } from '@/stores/kit'
import type { ReportKind } from '@/api/operations'
import type { ExportReportDto } from '@/api/types'
import ReportFilter from '@/components/ReportFilter.vue'
import OperationsReport from './OperationsReport.vue'
import { reports } from './operations'
import { reportPeriod } from './period'

const kit = useKitStore()
const selected = computed(() => Number.isSafeInteger(kit.currentKitId) && Number(kit.currentKitId) > 0)
const choice = ref<number>()
const group = ref('summary')
const period = ref(reportPeriod())
const summary = ref<ExportReportDto['reportType']>('financial')
const kind = ref<ReportKind>('ledger')
const summaries = [
  { kind: 'financial', title: '财务汇总', date: '日期范围', note: '合同按开始日，发票按开票日，收款与对账按到账日。期间到账含无票及未分配款，发票累计已收仅计分配至所选发票的金额。' },
  { kind: 'contract', title: '合同报表', date: '合同开始日', note: '按合同开始日统计有效合同，不含草稿和已取消合同。' },
  { kind: 'invoice', title: '发票报表', date: '开票日', note: '按开票日筛选有效发票。累计已收只含分配到这些发票的已完成收款，含跨期到账。超收不抵扣其他发票欠款。' },
  { kind: 'payment', title: '收款报表', date: '到账日', note: '按到账日统计已完成的收款，含无票、未分配款。同一笔分配给多份合同也只计一次。' },
  { kind: 'reconciliation', title: '对账报表', date: '到账日', note: '按到账日统计已完成收款的当前核对状态。免审计入已核对，驳回计入待核对，待审批不计入已核对。' },
] as const
function open(target: ReportKind | ExportReportDto['reportType']) {
  if (target in reports) {
    group.value = 'operations'
    kind.value = target as ReportKind
  } else {
    group.value = 'summary'
    summary.value = target as ExportReportDto['reportType']
  }
}
</script>

<style scoped>
.report-index { position: relative; min-width: 0; font-variant-numeric: tabular-nums; color: var(--color-text-primary); --el-border-radius-base: 8px; --el-component-size: 37px; }
.report-head, .choose-kit, :deep(.actions) { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.report-head { min-height: 42px; margin-bottom: 22px; }
h1 { margin: 0; font-size: 26px; }
.report-head .el-radio-group { padding: 4px; background: #e9edf5; border-radius: 10px; }
.report-head :deep(.el-radio-button .el-radio-button__inner) { border: 0; background: transparent; border-radius: 7px; box-shadow: none; padding: 9px 16px; }
.report-head :deep(.el-radio-button.is-active .el-radio-button__inner) { background: white; color: var(--color-primary); box-shadow: 0 1px 4px #233d601a; font-weight: 600; }
:deep(.actions) { margin-left: auto; }
:deep(.actions .el-button + .el-button), :deep(form .el-button + .el-button) { margin-left: 0; }
:deep(.el-tabs), :deep(.el-tabs__content), :deep(.el-tab-pane) { position: static; min-width: 0; overflow: visible; }
:deep(.el-tabs__header), .choose-kit, :deep(.report-filter), :deep(.filters) { background: var(--el-bg-color); border: 1px solid var(--color-border-base); }
:deep(.el-tabs__header) { margin: 0; padding: 0 22px; border-radius: 14px 14px 0 0; }
:deep(.el-tabs__nav-wrap::after) { display: none; }
:deep(.el-tabs__item) { height: 54px; font-weight: 600; }
:deep(.el-tabs__item:not(.is-active)) { color: var(--color-text-secondary); }
.choose-kit, :deep(.report-filter), :deep(.filters) { border-top: none; border-radius: 0 0 14px 14px; padding: 17px 20px; font-size: 14px; }
.choose-kit { padding: 100px 14px; justify-content: center; text-align: center; }
.choose-kit h2, .choose-kit p { width: 100%; margin: 0; }
.choose-kit p, :deep(.kit-name) { color: var(--color-text-secondary); }
:deep(.kit-name) { margin-left: auto; overflow-wrap: anywhere; }
:deep(.report-stats) { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); margin: 20px 0; gap: 16px; }
:deep(.report-stats > div) { padding: clamp(14px,1.4vw,22px); display: grid; align-content: start; gap: 9px; border: 1px solid var(--color-border-base); border-radius: 14px; background: var(--el-bg-color); font-size: 14px; overflow-wrap: anywhere; }
:deep(.report-stats > div:first-child) { background: linear-gradient(115deg,#faf9ff,#efecff); border-color: #e2ddfc; color: var(--color-primary); }
:deep(.report-stats strong) { font-size: clamp(18px,1.65vw,25px); letter-spacing: -.4px; }
:deep(.contract-report .report-stats > div:nth-child(3) strong), :deep(.invoice-report .report-stats > div:nth-child(3) strong), :deep(.reconciliation-report .report-stats > div:nth-child(2) strong) { color: #008165; }
:deep(.operations .report-stats > div:nth-child(n+3) strong), :deep(.invoice-report .report-stats > div:last-child strong) { color: #c44452; }
:deep(.report-stats small) { color: var(--color-text-secondary); font-size: 13px; }
:deep(.stale) { opacity: .65; }
@media screen and (min-width: 960px) { :deep(.actions) { position: absolute; top: 2px; right: 0; } }
@media(max-width: 1120px) { :deep(.report-stats) { grid-template-columns: repeat(2,minmax(0,1fr)); } }
@media(max-width: 520px) { :deep(.report-stats) { grid-template-columns: 1fr; } }
@media print { .report-index:not(:has(.print-preview-content)) { display: none; } }
</style>

<style>
@media print {
  body:has(.report-index .print-preview-content) :is(.report-head, .report-filter, .el-tabs__header, .filters, .el-dialog__header, .el-dialog__footer, .el-pagination) { display: none !important; }
  body:has(.report-index .print-preview-content) :is(.el-overlay, .el-overlay-dialog, .el-dialog, .layout-main, .el-tabs__content, .el-tab-pane, .report-index) { position: static !important; overflow: visible !important; height: auto !important; max-height: none !important; }
  .report-index:has(.print-preview-content) :is(.operations, .contract-report,.invoice-report,.payment-report,.reconciliation-report,.financial-report) > :not(:has(.print-preview-content)):not(.el-overlay) { display: none !important; }
  .report-index .print-preview-content { padding: 0 !important; }
}
</style>
