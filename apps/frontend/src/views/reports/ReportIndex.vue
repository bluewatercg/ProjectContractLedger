<template>
  <div class="report-index" :key="kit.currentKitId ?? 0">
    <header class="report-head">
      <h1>报表中心</h1>
      <el-radio-group v-model="group" aria-label="报表分组">
        <el-radio-button value="summary">汇总报表</el-radio-button>
        <el-radio-button value="operations">经营报表</el-radio-button>
      </el-radio-group>
      <span v-if="kit.currentKitId">{{ kit.currentKit?.name }}</span>
      <template v-else><el-button disabled>打印</el-button><el-button disabled>导出报表</el-button></template>
    </header>
    <el-tabs v-if="group === 'summary'" v-model="summary">
      <el-tab-pane v-for="item in summaries" :key="item.kind" :label="item.title" :name="item.kind">
        <ReportFilter v-if="selected && summary === item.kind" :key="item.kind" :kind="item.kind" :title="item.title" :date-label="item.date" :note="item.note" @open="open" />
      </el-tab-pane>
    </el-tabs>
    <el-tabs v-else v-model="kind">
      <el-tab-pane v-for="(item, key) in reports" :key="key" :name="key" :label="item.label">
        <OperationsReport v-if="selected && kind === key" :key="key" :kind="key" @open="open" />
      </el-tab-pane>
    </el-tabs>
    <section v-if="!selected" class="choose-kit">
      <h2>请选择具体套账</h2>
      <p>报表按单个套账统计。选择后再查看、打印或导出。</p>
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

const kit = useKitStore()
const selected = computed(() => Number.isSafeInteger(kit.currentKitId) && Number(kit.currentKitId) > 0)
const choice = ref<number>()
const group = ref('summary')
const summary = ref<ExportReportDto['reportType']>('contract')
const kind = ref<ReportKind>('ledger')
const summaries = [
  { kind: 'contract', title: '合同报表', date: '合同开始日', note: '按合同开始日统计有效合同，不含草稿和已取消合同。' },
  { kind: 'invoice', title: '发票报表', date: '开票日', note: '按开票日筛选有效发票。累计已收只含分配到这些发票的已完成收款，含跨期到账。超收不抵扣其他发票欠款。' },
  { kind: 'payment', title: '收款报表', date: '到账日', note: '按到账日统计已完成的收款，含无票、未分配款。同一笔分配给多份合同也只计一次。' },
  { kind: 'reconciliation', title: '对账报表', date: '到账日', note: '按到账日统计已完成收款的当前核对状态。免审计入已核对，驳回计入待核对，待审批不计入已核对。' },
  { kind: 'financial', title: '财务汇总', date: '日期范围', note: '合同按开始日，发票按开票日，收款与对账按到账日。期间到账含无票及未分配款，发票累计已收仅计分配至所选发票的金额。' }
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
.report-index { --el-color-primary: #543bf5; --el-color-primary-light-9: #f3f1ff; color: var(--el-text-color-primary); font-variant-numeric: tabular-nums; min-width: 0; }
.report-head, .choose-kit { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.report-head { margin-bottom: 18px; }
h1 { font-size: 24px; margin: 0; }
.report-head > span { margin-left: auto; font-size: 14px; }
.choose-kit { padding: 80px 14px; justify-content: center; background: var(--el-bg-color); text-align: center; }
.choose-kit h2, .choose-kit p { width: 100%; margin: 0; }
:deep(.el-tabs__header) { margin: 0; padding: 8px 18px 0; background: var(--el-bg-color); border-radius: 12px 12px 0 0; }
:deep(.el-tabs__nav-wrap::after) { height: 1px; }
:deep(.el-tabs__item) { height: 50px; font-weight: 600; }
:deep(.el-tabs__content) { overflow: visible; }
:deep(.report-stats) { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); margin: 16px 0; background: var(--el-bg-color); border-radius: 12px; border: 1px solid var(--el-border-color-lighter); overflow: hidden; }
:deep(.report-stats > div) { padding: 22px; display: grid; gap: 10px; border-left: 1px solid var(--el-border-color-lighter); font-size: 14px; }
:deep(.report-stats > div:first-child) { background: linear-gradient(115deg,var(--el-bg-color),var(--el-color-primary-light-9)); color: var(--el-color-primary); }
:deep(.report-stats strong) { font-size: clamp(18px,1.55vw,26px); overflow-wrap: anywhere; }
:deep(.report-stats > div:nth-child(3) strong) { color: #008165; }
:deep(.report-stats small) { color: var(--el-text-color-regular); }
:deep(.stale) { opacity: .58; }
@media(max-width: 1024px) { :deep(.report-stats) { grid-template-columns: repeat(2,minmax(0,1fr)); } :deep(.report-stats > div) { padding: 14px; } }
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
