<template>
  <section v-if="report" class="operations">
    <form class="filters" @submit.prevent="load">
      <ReportDates :dates="period.dates" :label="report.date" @change="period.dates = $event" @pick="pick" />
      <el-input v-for="(label, field) in filterNames" :key="field" v-model="filters[field]" :placeholder="label" :aria-label="label" clearable />
      <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <span v-if="!dirty" class="kit-name">{{ kit.currentKit?.name }}</span>
      <div class="actions">
        <el-button :disabled="locked" @click="printing = true">打印</el-button>
        <el-button type="primary" :disabled="locked" @click="download">导出全部 CSV</el-button>
      </div>
    </form>
    <el-alert show-icon v-if="error || dirty" :title="error || `条件已修改，请重新查询。上次查询：${scope}。重新查询后可打印或导出。`" :type="error ? 'error' : 'warning'" :closable="false" />
    <div :class="{ stale: dirty }">
      <div v-if="kind === 'aging'" class="report-stats">
        <div v-for="item in aging" :key="item.label">{{ item.label }}<strong>¥{{ display(item.value, true) }}</strong><small>{{ item.hint }}</small></div>
      </div>
      <section class="sheet">
      <header><strong>{{ report.label }}{{ kind === 'aging' ? '明细' : '' }}</strong><span>{{ scope.slice(report.label.length + 3) }}</span></header>
      <div v-loading="loading" class="grid">
        <table>
          <thead><tr><th v-for="c in columns" :key="c.key" :style="{ minWidth: c.money ? '108px' : c.width >= 178 ? '152px' : '98px' }" :class="[c.key, { numeric: c.money }]">{{ c.key === 'paymentId' ? '收款编号 / 日期' : c.key === 'payer' ? '实际付款方 / 流水号' : c.key === 'contractNumber' ? '合同编号 / 名称' : c.label }}</th></tr></thead>
          <tbody>
            <tr v-for="(row, i) in visible" :key="i">
              <td v-for="c in columns" :key="c.key" :class="[c.key, { numeric: c.money, late: ['overdue','over90','unallocated'].includes(c.key) && Number(row[c.key]) > 0 }]">
                <router-link v-if="c.link && row[c.link[1]]" :to="`/${c.link[0]}/${row[c.link[1]]}`" target="_blank" rel="noopener">{{ reportValue(row, c.key) || (c.key === 'contractNumber' ? '查看合同' : '查看发票') }}</router-link>
                <span v-else-if="c.key === 'status'" class="status-pill">{{ display(row[c.key], false) }}</span>
                <template v-else-if="c.key === 'payer'">
                  {{ receiptParty(row) }}
                  <small>{{ row.reference?.toString().trim() || row.method || '流水号未登记' }}</small>
                </template>
                <template v-else>{{ display(row[c.key], c.money) }}</template>
                <small v-if="c.key === 'contractNumber' && row.title">{{ row.title }}</small>
                <small v-if="c.key === 'customer' && row.category">{{ row.category }}</small>
                <small v-if="c.key === 'paymentId'">{{ row.paidDate }}</small>
              </td>
            </tr>
          </tbody>
          <tfoot v-if="rows.length"><tr><td v-for="(value, index) in totals" :key="index" :class="[columns[index]?.key, { numeric: index > 0 }]">{{ value }}</td></tr></tfoot>
        </table>
        <el-empty v-if="!rows.length && !loading && !error" description="没有符合条件的记录" />
      </div>
      <footer>
        <span>共 {{ rows.length }} 条</span>
        <el-button v-if="kind === 'aging'" link type="primary" @click="emit('open', 'followup')">催收跟进 →</el-button>
        <router-link v-if="kind === 'receipts'" to="/payments">收款管理 →</router-link>
        <el-pagination v-model:current-page="page" v-model:page-size="size" :page-sizes="[20,50,100]" :total="rows.length" layout="sizes, prev, pager, next" @size-change="page = 1" />
      </footer>
      </section>
    </div>
    <PrintPreview v-if="!locked && printing" v-model="printing" :report-title="report.label" :date-range="scope">
      <table class="print-grid"><thead><tr><th v-for="c in columns" :key="c.key">{{ c.label }}</th></tr></thead>
        <tbody><tr v-for="(row, i) in rows" :key="i"><td v-for="c in columns" :key="c.key">{{ display(reportValue(row, c.key), c.money) }}</td></tr></tbody>
        <tfoot><tr><td v-for="(value, i) in totals" :key="i">{{ value }}</td></tr></tfoot>
      </table>
    </PrintPreview>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { operationsApi, type Filters, type ReportKind, type Row } from '@/api/operations'
import { useKitStore } from '@/stores/kit'
import { columnsFor, display, reportCsv, reports, reportValue } from './operations'
import PrintPreview from '@/components/PrintPreview.vue'
import { downloadFile, formatPercentage } from '@/utils/export'
import ReportDates from './ReportDates.vue'
import { reportPeriod, type ReportPeriod } from './period'
const emit = defineEmits<{ open: [key: 'followup']; applied: [period: ReportPeriod] }>()
const printing = ref(false)
const props = defineProps<{ kind: ReportKind | null; initialPeriod: ReportPeriod }>()
const kit = useKitStore()
const report = computed(() => props.kind && reports[props.kind])
const columns = computed(() => props.kind ? columnsFor(props.kind) : [])
const filterNames = { customer: '客户', contract: '合同编号或名称', owner: '负责人', category: '业务类别' }
const filters = ref<Filters>({})
const period = ref({ ...props.initialPeriod })
const query = computed(() => {
  const params: Filters = { startDate: period.value.dates?.[0], endDate: period.value.dates?.[1] }
  for (const field of Object.keys(filterNames) as (keyof typeof filterNames)[]) {
    params[field] = filters.value[field]?.trim() || undefined
  }
  return params
})
const dirty = ref(false)
const scope = ref('')
const error = ref('')
const loading = ref(false)
const rows = shallowRef<Row[]>([])
const page = ref(1), size = ref(20)
const locked = computed(() => !kit.currentKitId || !rows.value.length || dirty.value || loading.value || !!error.value)
const visible = computed(() => rows.value.slice((page.value - 1) * size.value, page.value * size.value))
const sum = (key: string) => rows.value.reduce((total, row) => total + Number(row[key] ?? 0), 0)
const totals = computed(() => columns.value.map((c, index) => {
  if (!index) return '全部合计'
  return c.money || c.key === 'count' ? display(sum(c.key), c.money) : ''
}))
const aging = computed(() => {
  const all = sum('outstanding'), notDue = sum('notDue'), over90 = sum('over90')
  const share = (amount: number) => `占比 ${formatPercentage(amount * 100 / (all || 1))}`
  return [
    { label: '当前应收余额', value: all, hint: `${sum('count')} 张未结清发票` },
    { label: '未到期', value: notDue, hint: share(notDue) },
    { label: '逾期总额', value: all - notDue, hint: share(all - notDue) },
    { label: '逾期 91 天及以上', value: over90, hint: share(over90) }
  ]
})
let request = 0
watch(query, () => {
  request++
  dirty.value = !!scope.value
  printing.value = loading.value = false
}, { flush: 'sync' })
function receiptParty(row: Row) {
  const payer = row.payer?.toString().trim()
  if (payer) return payer
  const customer = row.customer?.toString().trim()
  return customer ? `合同客户：${customer}` : '付款方未登记'
}

async function load() {
  const current = ++request
  const id = kit.currentKitId, kind = props.kind
  rows.value = []
  page.value = 1
  scope.value = error.value = ''
  dirty.value = loading.value = printing.value = false
  if (!kind || !id) return
  loading.value = true
  const params = query.value
  try {
    const { success, data, message } = await operationsApi.query(kind, params)
    if (current !== request || id !== kit.currentKitId) return
    if (!success || !data) throw new Error(message || '报表加载失败')
    rows.value = data.rows
    emit('applied', { ...period.value })
    const range = params.startDate ? `${params.startDate} 至 ${params.endDate}（含首尾）` : '全部时间'
    const conditions = (Object.keys(filterNames) as (keyof typeof filterNames)[]).filter(key => params[key]).map(key => `${filterNames[key]}：${params[key]}`)
    const note = { ledger: '合同累计已收含未开票分配，待收按发票计算', aging: '逐票按应收日计算逾期天数，无应收日归入未到期', receipts: '每笔已完成收款一行，含无票和未分配款；合同筛选展示整笔到账', plans: '按期次统计', renewals: '按到期日升序', followup: '按客户和负责人汇总当前未结清发票' }
    scope.value = [reports[kind].label, kit.currentKit?.name, `${reports[kind].date}：${range}`, ...conditions, `截至 ${data.today}`, '单位：元', note[kind]].join(' · ')
  } catch (cause) {
    if (current === request) error.value = cause instanceof Error ? cause.message : '报表加载失败，请重试'
  } finally {
    if (current === request) loading.value = false
  }
}
watch([() => props.kind, () => kit.currentKitId], load, { immediate: true })
function reset() {
  filters.value = {}
  pick(reportPeriod())
}
function pick(value: ReportPeriod) {
  period.value = value
  load()
}
function download() {
  if (!props.kind || locked.value) return
  try {
    const csv = reportCsv(props.kind, rows.value, scope.value)
    downloadFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${reports[props.kind].label}-${Date.now()}.csv`)
  } catch {
    error.value = '未能导出 CSV，请重新查询后重试。'
  }
}
</script>

<style scoped>
.operations { min-width: 0; color: var(--el-text-color-primary); }
footer, .filters, header, label { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; font-size: 14px; }
.filters .el-input { flex: 1 1 118px; max-width: 165px; }
.sheet { margin-top: 20px; background: var(--el-bg-color); border: 1px solid var(--color-border-base); border-radius: 14px; overflow: hidden; }
.el-alert { margin-top: 16px; }
header span { flex: 1 1 300px; text-align: right; line-height: 1.6; overflow-wrap: anywhere; }
.grid :is(.title, .category, .reference, .paidDate) { display: none; }
small { display: block; color: var(--color-text-secondary); margin-top: 4px; }
.status-pill { display: inline-block; padding: 4px 9px; border-radius: 20px; background: #efedff; color: var(--color-primary); font-size: 13px; }
header { padding: 16px 20px; font-size: 13px; color: var(--el-text-color-secondary); }
header strong { font-size: 17px; color: var(--el-text-color-primary); }

.grid { overflow: auto; max-height: max(340px, 57vh); }
table { border-spacing: 0; width: 100%; text-align: left; font-size: 14px; font-variant-numeric: tabular-nums; }
th, td { padding: 12px 10px; border-bottom: 1px solid var(--el-border-color-lighter); max-width: 320px; overflow-wrap: anywhere; background: var(--el-bg-color); }
tr > :first-child { position: sticky; left: 0; border-right: 1px solid var(--el-border-color); }
thead th, tfoot td { position: sticky; top: 0; background: #f5f7fc; z-index: 1; }
tfoot td { top: auto; bottom: 0; font-weight: 600; border-top: 1px solid #d8dff5; }
thead th:first-child, tfoot td:first-child { z-index: 2; }
tbody tr:hover td { background: var(--el-color-primary-light-9); }
.numeric { text-align: right; white-space: nowrap; }
.late { color: var(--el-color-danger-dark-2); font-weight: 600; }
a { color: var(--el-color-primary); text-underline-offset: 3px; }
.el-pagination { justify-content: flex-end; max-width: 100%; overflow-x: auto; }
footer { padding: 12px 18px; justify-content: space-between; }
.print-grid { table-layout: fixed; font-size: 10px; }
.print-grid td, .print-grid th { position: static; padding: 4px; text-align: right; }
label { min-width: 0; }
@media(max-width: 700px) { .grid tr > :first-child { position: static; } .filters .el-input { flex: 1 1 130px; } }
</style>
