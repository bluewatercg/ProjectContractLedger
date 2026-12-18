<template>
  <div class="report-stats">
    <div>有效发票总额<strong>{{ money(s.totalAmount) }}</strong><small>含税金额</small></div>
    <div>有效发票<strong>{{ s.totalCount + ' 张' }}</strong><small>排除草稿和作废</small></div>
    <div>所选发票累计已收<strong>{{ money(s.paidAmount) }}</strong><small>{{ `含跨期到账，超收 ${money(s.overpaidAmount)}` }}</small></div>
    <div>待收款<strong>{{ money(s.unpaidAmount) }}</strong><small>{{ `逾期 ${money(s.overdueAmount)}` }}</small></div>
  </div>
  <ReportTable title="发票趋势" count-label="发票数量" amount-label="发票金额" distribution-title="发票状态分布 · 按数量" line
    :summary="s" :trend="data.trend" :distribution="data.statusDistribution" :printing="printing" />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { InvoiceReportData } from '@/api/types'
import ReportTable from '@/components/ReportTable.vue'
import { formatAmount } from '@/utils/export'
const props = defineProps<{ data: InvoiceReportData; printing?: boolean }>()
const s = computed(() => props.data.summary)
const money = (amount: number) => `¥${formatAmount(amount)}`
</script>
