<template>
  <div class="report-table">
    <section v-if="!printing" class="charts">
      <ReportChart :title="title" :data="trend" :chart-type="line ? 'line' : 'bar'" :supported-types="['bar', 'line']" :series-name="checks ? '到账' : amountLabel" :y-axis-key="checks ? 'count' : 'amount'" :checks="checks" height="245px" />
      <ReportChart :title="distributionTitle" :data="distribution" chart-type="pie" :supported-types="['pie','bar']" :x-axis-key="method ? 'methodLabel' : 'statusLabel'" y-axis-key="count" series-name="数量" height="245px" />
    </section>
    <section class="details">
      <h3>{{ checks ? '分期对账进度' : `${title}明细` }}</h3>
      <table>
        <thead><tr><th>统计周期</th><th>日期范围</th><th>{{ countLabel }}</th>
          <template v-if="checks"><th>已核对</th><th>待审批</th><th>待核对</th><th>已核对占比</th></template>
          <template v-else><th>{{ amountLabel }}（元）</th><th>金额占比</th></template>
        </tr></thead>
        <tbody>
          <tr v-for="item in trend" :key="item.period"><td>{{ item.periodLabel }}</td><td>{{ item.dateRange }}</td><td>{{ item.count }}</td>
            <template v-if="checks"><td>{{ item.checkedCount }}</td><td>{{ item.pendingCount }}</td><td>{{ item.uncheckedCount }}</td></template>
            <td v-else>{{ formatAmount(item.amount ?? 0) }}</td>
            <td><div class="share"><el-progress v-if="!printing" :show-text="false" :percentage="Math.max(0, Math.min(100, item.percentage ?? 0))" />{{ formatPercentage(item.percentage ?? 0) }}</div></td>
          </tr>
        </tbody>
        <tfoot v-if="trend.length"><tr><td>合计</td><td></td><td>{{ summary.totalCount }}</td>
          <template v-if="checks"><td>{{ summary.checkedCount }}</td><td>{{ summary.pendingCount }}</td><td>{{ summary.uncheckedCount }}</td></template>
          <td v-else>{{ formatAmount(summary.totalAmount ?? 0) }}</td>
          <td>{{ formatPercentage(checks ? (summary.checkedCount || 0) * 100 / (summary.totalCount || 1) : summary.totalAmount ? 100 : 0) }}</td>
        </tr></tfoot>
      </table>
      <el-empty v-if="!trend.length" description="暂无数据" />
      <template v-if="printing">
        <h3>{{ distributionTitle }}</h3>
        <table><thead><tr><th>类别</th><th>数量</th><th>数量占比</th></tr></thead><tbody>
          <tr v-for="item in distribution" :key="item.methodLabel || item.statusLabel"><td>{{ item.methodLabel || item.statusLabel }}</td><td>{{ item.count }}</td><td>{{ formatPercentage(item.percentage) }}</td></tr>
        </tbody></table>
      </template>
    </section>
  </div>
</template>
<script setup lang="ts">
import type { ReportDataItem } from '@/api/types'
import { formatAmount, formatPercentage } from '@/utils/export'
import ReportChart from './ReportChart.vue'
defineProps<{
  title: string; countLabel: string; amountLabel: string; distributionTitle: string
  summary: { totalCount: number; totalAmount?: number; checkedCount?: number; pendingCount?: number; uncheckedCount?: number }
  trend: ReportDataItem[]
  distribution: { methodLabel?: string; statusLabel?: string; percentage: number; count: number }[]
  method?: boolean; checks?: boolean; line?: boolean; printing?: boolean
}>()
</script>
<style scoped>
.charts { display: grid; grid-template-columns: minmax(0,1.1fr) minmax(0,1fr); gap: 16px; }
.share { display: flex; gap: 12px; align-items: center; justify-content: flex-end; }
.share .el-progress { flex: 1; min-width: 80px; }
.details { overflow: auto; border: 1px solid var(--color-border-base); border-radius: 14px; background: var(--el-bg-color); }
h3 { margin: 0; padding: 18px 22px; font-size: 17px; }
table { width: 100%; border-collapse: collapse; font-size: 14px; white-space: nowrap; }
th,td { text-align: right; padding: 13px 20px; border-bottom: 1px solid var(--el-border-color-lighter); }
th:nth-child(-n+2), td:nth-child(-n+2) { text-align: left; }
th,tfoot { background: var(--el-fill-color-light); font-weight: 600; }
@media(max-width: 1040px) { .charts { grid-template-columns: minmax(0,1fr); gap: 0; } }
@media print { .details { padding: 0; overflow: visible; } table { white-space: normal; font-size: 11px; } th,td { padding: 6px; } }
</style>
