<template>
  <section class="operations">
    <el-alert v-if="!kit.currentKitId" title="请选择具体套账查看经营报表" type="info" :closable="false" />
    <template v-else-if="kind && report">
      <form class="filters" @submit.prevent="load">
        <label>{{ report.date }}（含首尾）
          <el-date-picker v-model="dates" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" range-separator="至" />
        </label>
        <el-input v-for="(label, field) in filterNames" :key="field" v-model="filters[field]" :placeholder="label" :aria-label="label" clearable />
        <div>
          <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
          <el-button @click="reset">重置</el-button>
        </div>
      </form>
      <header>
        <strong>{{ report.label }}</strong>
        <span v-if="today">截至 {{ today }} · {{ rows.length }} 条明细 · 单位：元</span>
        <span v-if="kind === 'aging'">仅列当前未结清发票</span>
        <span v-if="kind === 'receipts'">按银行流水分组，导出逐笔明细</span>
        <el-button :disabled="!rows.length || dirty" @click="download">导出全部 CSV</el-button>
      </header>
      <el-alert v-if="error || dirty" :title="error || '条件已修改，请查询后查看新结果'" :type="error ? 'error' : 'info'" :closable="false" />
      <div v-loading="loading" class="grid">
        <table>
          <thead><tr><th v-for="c in columns" :key="c.key" :style="{ minWidth: c.width + 'px' }" :class="{ numeric: c.money }">{{ c.label }}</th></tr></thead>
          <tbody v-for="(group, index) in visible" :key="index">
            <tr v-if="group.length > 1" class="subtotal">
              <th>分摊 {{ group.length }} 笔</th>
              <td class="numeric">{{ display(sum(group, 'received'), true) }}</td>
              <td :colspan="columns.length - 2">银行流水组：{{ group[0].bankGroup }}</td>
            </tr>
            <tr v-for="(row, i) in group" :key="i">
              <td v-for="c in columns" :key="c.key" :class="{ numeric: c.money, late: ['overdue', 'daysLate'].includes(c.key) && Number(row[c.key]) > 0 }">
                <router-link v-if="c.link && row[c.link[1]]" :to="`/${c.link[0]}/${row[c.link[1]]}`" target="_blank" rel="noopener">{{ row[c.key] || `#${row[c.link[1]]}` }}</router-link>
                <template v-else>{{ display(row[c.key], c.money) }}</template>
              </td>
            </tr>
          </tbody>
          <tfoot v-if="rows.length"><tr><td v-for="(value, index) in totals" :key="index" :class="{ numeric: index > 0 }">{{ value }}</td></tr></tfoot>
        </table>
        <el-empty v-if="!rows.length && !loading && !error" description="没有符合条件的记录" />
      </div>
      <el-pagination v-model:current-page="page" v-model:page-size="size" :page-sizes="[20, 50, 100]" :total="groups.length" layout="sizes, prev, pager, next, jumper" @size-change="page = 1" />
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { operationsApi, type Filters, type ReportKind, type Row } from '@/api/operations'
import { useKitStore } from '@/stores/kit'
import { columnsFor, display, groupReceipts, reportCsv, reports } from './operations'

const props = defineProps<{ kind: ReportKind | null }>()
const kit = useKitStore()
const report = computed(() => props.kind && reports[props.kind])
const columns = computed(() => props.kind ? columnsFor(props.kind) : [])
const filterNames = { customer: '客户', contract: '合同编号或名称', owner: '负责人', category: '业务类别' }
const filters = ref<Filters>({})
const dates = ref<string[] | null>(null)
const query = computed(() => {
  const params: Filters = { startDate: dates.value?.[0], endDate: dates.value?.[1] }
  for (const field of Object.keys(filterNames) as (keyof typeof filterNames)[]) {
    params[field] = filters.value[field]?.trim() || undefined
  }
  return params
})
const loaded = ref('')
const dirty = computed(() => !!loaded.value && loaded.value !== JSON.stringify(query.value))
const today = ref('')
const error = ref('')
const loading = ref(false)
const rows = shallowRef<Row[]>([])
const page = ref(1)
const size = ref(20)
const groups = computed(() => props.kind === 'receipts' ? groupReceipts(rows.value) : rows.value.map(row => [row]))
const visible = computed(() => groups.value.slice((page.value - 1) * size.value, page.value * size.value))
const sum = (items: Row[], key: string) => items.reduce((total, row) => total + Number(row[key] ?? 0), 0)
const totals = computed(() => columns.value.map((c, index) => {
  if (!index) return '全部合计'
  return c.money || c.key === 'count' ? display(sum(rows.value, c.key), c.money) : ''
}))

let request = 0
async function load() {
  const current = ++request
  const id = kit.currentKitId
  const kind = props.kind
  rows.value = []
  page.value = 1
  today.value = error.value = loaded.value = ''
  loading.value = false
  if (!kind || !id) return
  loading.value = true
  const params = query.value
  try {
    const { data, message } = await operationsApi.query(kind, params)
    if (current !== request || id !== kit.currentKitId) return
    if (!data) throw new Error(message || '报表加载失败')
    rows.value = data.rows
    today.value = data.today
    loaded.value = JSON.stringify(params)
  } catch (cause) {
    if (current === request) error.value = cause instanceof Error ? cause.message : '报表加载失败，请重试'
  } finally {
    if (current === request) loading.value = false
  }
}
watch(() => props.kind, load, { immediate: true })

function reset() {
  dates.value = null
  filters.value = {}
  load()
}

function download() {
  if (!props.kind || !kit.currentKitId || dirty.value || !rows.value.length) return
  const file = new Blob([reportCsv(props.kind, rows.value)], { type: 'text/csv;charset=utf-8' })
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(file)
  anchor.download = `${reports[props.kind].label}-${today.value}.csv`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}
</script>

<style scoped>
.operations { min-width: 0; color: var(--el-text-color-primary); }
.filters, header, label { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; font-size: 14px; }
.filters { background: var(--el-fill-color-light); padding: 14px; }
.filters .el-input { width: 155px; }
label :deep(.el-date-editor) { max-width: 265px; }
header { margin: 14px 0; color: var(--el-text-color-secondary); }
header strong { font-size: 17px; color: var(--el-text-color-primary); }
header .el-button { margin-left: auto; }
.grid { overflow: auto; max-height: max(340px, 57vh); border: 1px solid var(--el-border-color); }
table { border-spacing: 0; width: 100%; text-align: left; font-size: 14px; font-variant-numeric: tabular-nums; }
th, td { padding: 11px 14px; border-bottom: 1px solid var(--el-border-color-lighter); max-width: 320px; overflow-wrap: anywhere; background: var(--el-bg-color); }
tr > :first-child { position: sticky; left: 0; border-right: 1px solid var(--el-border-color); }
thead th, tfoot td { position: sticky; top: 0; background: var(--el-fill-color); z-index: 1; }
tfoot td { top: auto; bottom: 0; font-weight: 600; border-top: 2px solid var(--el-color-primary); }
thead th:first-child, tfoot td:first-child { z-index: 2; }
.subtotal > *, tbody tr:hover td { background: var(--el-color-primary-light-9); }
.numeric { text-align: right; white-space: nowrap; }
.late { color: var(--el-color-danger-dark-2); font-weight: 600; }
a { color: var(--el-color-primary); text-underline-offset: 3px; }
.el-pagination { justify-content: flex-end; margin-top: 14px; overflow-x: auto; }
</style>
