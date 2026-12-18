<template>
  <section :class="`${kind}-report`">
    <form class="report-filter" @submit.prevent="load">
      <label>{{ dateLabel }}
        <el-date-picker v-model="dates" type="daterange" range-separator="至" start-placeholder="开始日期" end-placeholder="结束日期" value-format="YYYY-MM-DD" :shortcuts="shortcuts" />
      </label>
      <div class="group-by-filter">
        <label :for="`group-${kind}`" class="sr-only">时间维度</label>
        <el-select :id="`group-${kind}`" v-model="groupBy">
          <el-option v-for="(label, key) in groups" :key="key" :label="label" :value="key" />
        </el-select>
      </div>
      <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <span v-if="!dirty" class="kit-name">{{ kit.currentKit?.name }}</span>
      <div class="actions">
        <el-button :disabled="locked" @click="print = true">打印</el-button>
        <el-dropdown :disabled="locked" @command="download">
          <el-button type="primary" :disabled="locked" :loading="exporting">导出报表</el-button>
          <template #dropdown><el-dropdown-menu>
            <el-dropdown-item v-for="(name, key) in formats" :key="key" :command="key">{{ name }}</el-dropdown-item>
          </el-dropdown-menu></template>
        </el-dropdown>
      </div>
    </form>
    <el-alert show-icon v-if="error || dirty" :type="error ? 'error' : 'warning'" :closable="false" :title="error || `条件已修改，请重新查询。上次查询：${range}。重新查询后可打印或导出。`" />
    <div v-if="result || loading" v-loading="loading" :class="{ stale: dirty }">
      <component v-if="result" :is="views[kind]" :data="result" @open="forward" />
      <p class="basis">{{ range }} · 单位：元　{{ note }}</p>
    </div>
    <PrintPreview v-if="!locked && print" v-model="print" :report-title="title" :date-range="range">
      <p>单位：元　{{ note }}</p>
      <component v-if="result" :is="views[kind]" :data="result" printing />
    </PrintPreview>
    <el-dialog v-model="failed" title="报表导出失败" width="min(92vw, 500px)">
      <strong class="failure">未生成 {{ formats[attempt] }} 文件</strong>
      <p>{{ failure }}　本次没有下载文件。筛选条件已保留，可重试或更换格式。</p>
      <div class="export-scope"><b>报表</b><span>{{ title }} · {{ kit.currentKit?.name }}</span><b>范围</b><span>{{ range }}</span></div>
      <label for="retry-format">导出格式</label>
      <el-select id="retry-format" v-model="retryFormat" aria-label="导出格式">
        <el-option v-for="(name, key) in formats" :key="key" :label="name" :value="key" />
      </el-select>
      <template #footer>
        <el-button @click="failed = false">取消</el-button>
        <el-button type="primary" :disabled="locked" @click="download(retryFormat)">重新导出</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch, onUnmounted, type Component } from 'vue'
import { useKitStore } from '@/stores/kit'
import { reportApi } from '@/api/report'
import type { ExportReportDto, ReportQueryParams } from '@/api/types'
import { exportReport } from '@/utils/export'
import PrintPreview from './PrintPreview.vue'
import ContractReport from '@/views/reports/ContractReport.vue'
import InvoiceReport from '@/views/reports/InvoiceReport.vue'
import PaymentReport from '@/views/reports/PaymentReport.vue'
import ReconciliationReport from '@/views/reports/ReconciliationReport.vue'
import FinancialSummary from '@/views/reports/FinancialSummary.vue'

type Format = ExportReportDto['format']
const props = defineProps<{ kind: ExportReportDto['reportType']; title: string; dateLabel: string; note: string }>()
const emit = defineEmits<{ open: [key: 'contract' | 'invoice' | 'payment' | 'reconciliation' | 'receipts'] }>()
function forward(key: 'contract' | 'invoice' | 'payment' | 'reconciliation' | 'receipts') {
  emit('open', key)
}
const views: Record<ExportReportDto['reportType'], Component> = { contract: ContractReport, invoice: InvoiceReport, payment: PaymentReport, reconciliation: ReconciliationReport, financial: FinancialSummary }
const requests = { contract: reportApi.getContractReport, invoice: reportApi.getInvoiceReport, payment: reportApi.getPaymentReport, reconciliation: reportApi.getReconciliationReport, financial: reportApi.getFinancialSummary }
const formats = { excel: 'Excel (.xlsx)', pdf: 'PDF', csv: 'CSV' }
const groups = { day: '按日', month: '按月', quarter: '按季度', year: '按年' }
const shortcuts = ['本月', '本季度', '本年', '去年'].map((text, index) => ({ text, value: () => {
  const now = new Date(), year = now.getFullYear() - Number(index === 3)
  const month = index === 0 ? now.getMonth() : index === 1 ? Math.floor(now.getMonth() / 3) * 3 : 0
  return [new Date(year, month, 1), new Date(year, month + [1, 3, 12, 12][index], 0)]
} }))
const kit = useKitStore()
const dates = ref<string[] | null>(null)
const groupBy = ref<keyof typeof groups>('month')
const params = computed(() => ({ startDate: dates.value?.[0], endDate: dates.value?.[1], groupBy: groupBy.value }))
const applied = shallowRef<ReportQueryParams>()
const result = shallowRef<Awaited<ReturnType<(typeof requests)[keyof typeof requests]>>['data']>()
const loading = ref(false), dirty = ref(false), error = ref(''), print = ref(false)
const exporting = ref(false), failed = ref(false), failure = ref('')
const attempt = ref<Format>('excel'), retryFormat = ref<Format>('excel')
const locked = computed(() => !kit.currentKitId || !result.value || loading.value || exporting.value || dirty.value)
const range = computed(() => {
  const p = applied.value || params.value
  return `${props.dateLabel}：${p.startDate ? `${p.startDate} 至 ${p.endDate}（含首尾）` : '全部时间'} · ${groups[p.groupBy || 'month']}`
})
let version = 0
watch(params, () => {
  version++
  dirty.value = !!applied.value
  loading.value = print.value = failed.value = false
}, { flush: 'sync' })
onUnmounted(() => { version++ })
async function load() {
  const id = kit.currentKitId
  loading.value = false
  const current = ++version
  result.value = undefined
  applied.value = undefined
  error.value = ''
  dirty.value = print.value = failed.value = false
  if (!id) return
  loading.value = true
  const query = params.value
  try {
    const response = await requests[props.kind](query)
    if (current !== version || id !== kit.currentKitId) return
    if (!response.success || !response.data) throw new Error(response.message || '报表加载失败')
    applied.value = query
    result.value = response.data
  } catch (cause) {
    if (current === version) error.value = cause instanceof Error ? cause.message : '报表加载失败'
  } finally {
    if (current === version) loading.value = false
  }
}
watch(() => kit.currentKitId, load, { immediate: true })
function reset() {
  dates.value = null
  groupBy.value = 'month'
  load()
}
async function download(format: Format) {
  if (locked.value || !applied.value) return
  const current = version
  exporting.value = true
  failed.value = false
  attempt.value = format
  try {
    await exportReport(props.kind, format, applied.value, () => current === version)
  } catch (cause) {
    if (current !== version) return
    failure.value = cause instanceof Error ? cause.message : '导出失败'
    retryFormat.value = 'excel'
    failed.value = true
  } finally {
    exporting.value = false
  }
}
</script>

<style scoped>
.report-filter, label, .actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.report-filter :deep(.el-date-editor) { width: min(270px,100%); box-sizing: border-box; }
.group-by-filter { width: 150px; }
.sr-only { position: absolute; clip-path: inset(50%); }
.failure { color: var(--el-color-danger); font-size: 17px; }
.export-scope { display: grid; grid-template-columns: auto 1fr; gap: 12px; padding: 16px; margin: 16px 0; background: #f6f7fc; border-radius: 10px; overflow-wrap: anywhere; }
.export-scope span { text-align: right; }
.export-scope + label { margin-bottom: 8px; }
.financial-report .report-filter { margin-bottom: 20px; }
.basis { padding: 12px 16px; background: #edf2fc; border-radius: 10px; overflow-wrap: anywhere; }
.basis { font-size: 13px; color: var(--el-text-color-regular); line-height: 1.7; }
.el-alert { margin: 16px 0; }
label { min-width: 0; }
</style>
