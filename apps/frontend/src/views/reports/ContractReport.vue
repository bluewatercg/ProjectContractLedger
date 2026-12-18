<template>
  <div class="report-stats">
    <div>合同总额<strong>{{ money(s.totalAmount) }}</strong><small>有效合同，不含草稿和已取消</small></div>
    <div>合同总数<strong>{{ s.totalCount + ' 份' }}</strong><small>按合同开始日统计</small></div>
    <div>履约中<strong>{{ s.activeCount + ' 份' }}</strong><small>{{ share(s.activeCount) }}</small></div>
    <div>已完成<strong>{{ s.completedCount + ' 份' }}</strong><small>{{ share(s.completedCount) }}</small></div>
  </div>
  <ReportTable title="合同趋势" count-label="合同数量" amount-label="合同金额" distribution-title="合同状态分布 · 按数量"
    :summary="s" :trend="data.trend" :distribution="data.statusDistribution" :printing="printing" />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { ContractReportData } from '@/api/types'
import ReportTable from '@/components/ReportTable.vue'
import { formatAmount, formatPercentage } from '@/utils/export'
const props = defineProps<{ data: ContractReportData; printing?: boolean }>()
const s = computed(() => props.data.summary)
const money = (amount: number) => `¥${formatAmount(amount)}`
const share = (count: number) => `占比 ${formatPercentage(count * 100 / (s.value.totalCount || 1))}`
</script>
