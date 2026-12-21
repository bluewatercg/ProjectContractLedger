<template>
  <section v-if="!printing" class="report-stats" aria-label="所选期间合计">
    <div>合同总额<strong>{{ money(data.contracts.summary.totalAmount) }}</strong><small>按开始日 · {{ data.contracts.summary.totalCount }} 份有效合同</small></div>
    <div>开票金额<strong>{{ money(data.invoices.summary.totalAmount) }}</strong><small>按开票日 · {{ data.invoices.summary.totalCount }} 张有效发票</small></div>
    <div>实际到账<strong>{{ money(data.payments.summary.totalAmount) }}</strong><small>按到账日 · {{ data.payments.summary.totalCount }} 笔收款</small></div>
    <div>发票待收<strong>{{ money(data.invoices.summary.unpaidAmount) }}</strong><small>所选发票当前未收余额</small></div>
  </section>
  <ReportChart v-if="!printing" title="合同、开票与到账趋势（元）" :data="data.trend"
    :amount-series="series" :supported-types="['bar', 'line']" height="245px" />
  <table v-else class="periods">
    <thead><tr><th>统计周期</th><th v-for="item in series" :key="item.key">{{ item.name }}（元）</th></tr></thead>
    <tbody>
      <tr v-for="row in data.trend" :key="row.period">
        <td>{{ row.periodLabel }}</td><td v-for="item in series" :key="item.key">{{ formatAmount(row[item.key]) }}</td>
      </tr>
    </tbody>
  </table>
  <div class="modules">
    <article v-for="item in modules" :key="item.kind">
      <header><h3>{{ item.title }}</h3><el-button v-if="!printing" link type="primary" @click="emit('open', item.kind)">明细 →</el-button></header>
      <dl><template v-for="(value, label) in item.rows" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template></dl>
      <footer>{{ item.rate }}<strong>{{ formatPercentage(item.value) }}</strong></footer>
      <el-progress :percentage="Math.min(100, item.value)" :show-text="false" color="#543bf5" />
    </article>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { FinancialSummaryData } from '@/api/types'
import { formatAmount, formatPercentage } from '@/utils/export'
import ReportChart from '@/components/ReportChart.vue'

const series = [
  { key: 'contractAmount', name: '合同金额', color: '#543bf5' },
  { key: 'invoiceAmount', name: '开票金额', color: '#3287db' },
  { key: 'paymentAmount', name: '实际到账', color: '#008969' }
] as const
const props = defineProps<{ data: FinancialSummaryData; printing?: boolean }>()
const emit = defineEmits<{ open: [key: 'contract' | 'invoice' | 'payment' | 'reconciliation'] }>()
const money = (amount: number) => `¥${formatAmount(amount)}`
const modules = computed(() => {
  const { contracts: { summary: c }, invoices: { summary: i }, payments: { summary: p }, reconciliations: { summary: r }, financialHealth: h } = props.data
  return [
    { kind: 'contract', title: '合同 · 按开始日', rows: { 有效合同: `${c.totalCount} 份`, 合同总额: money(c.totalAmount), 履约中: c.activeCount, 已完成: c.completedCount }, rate: '履约中合同占比', value: h.activeRate },
    { kind: 'invoice', title: '发票 · 按开票日', rows: { 有效发票: `${i.totalCount} 张`, 含税总额: money(i.totalAmount), 所选发票累计已收: money(i.paidAmount), 发票待收: money(i.unpaidAmount), 超收: money(i.overpaidAmount) }, rate: '已开票回收率（不含超收）', value: h.collectionEfficiency },
    { kind: 'payment', title: '收款 · 按到账日', rows: { 实际到账: money(p.totalAmount), 已分配到合同: money(p.allocatedAmount), 其中暂未开票: money(p.uninvoicedAmount), 待分配: money(p.unallocatedAmount) }, rate: '合同分配进度', value: h.allocationRate },
    { kind: 'reconciliation', title: '对账 · 按到账日', rows: { 收款记录: `${r.totalCount} 笔`, 已核对: r.checkedCount, 待审批: r.pendingCount, 待核对: r.uncheckedCount }, rate: '已核对占比', value: h.checkedRate }
  ] as const
})
</script>
<style scoped>
.report-stats > div:nth-child(3) strong { color: var(--color-success); }
.report-stats > div:last-child strong { color: var(--color-danger); }
.periods { width: 100%; margin-bottom: 20px; border-collapse: collapse; }
.periods :is(td, th) { text-align: right; padding: 6px 10px; border-bottom: 1px solid var(--color-border-base); }
.periods :is(td, th):first-child { text-align: left; }
.modules { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 16px; }
article { background: var(--el-bg-color); border: 1px solid var(--color-border-base); border-radius: 14px; padding: 22px; display: flex; flex-direction: column; }
header,footer { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: space-between; }
h3 { margin: 0; font-size: 17px; }
dt { color: var(--color-text-secondary); }
dl { display: grid; grid-template-columns: auto auto; gap: 17px; margin: 24px 0; font-size: 14px; }
dd { margin: 0; text-align: right; font-weight: 600; overflow-wrap: anywhere; }
footer { border-top: 1px solid var(--el-border-color-light); margin: auto 0 12px; padding-top: 16px; }
@media(max-width: 800px) { .modules { grid-template-columns: 1fr; } }
</style>
