<template>
  <div class="report-stats">
    <div>期间收款<strong>{{ s.totalCount + ' 笔' }}</strong><small>按到账日选择流水</small></div>
    <div>已核对<strong>{{ s.checkedCount + ' 笔' }}</strong><small>{{ share(s.checkedCount) }}</small></div>
    <div>待审批<strong>{{ s.pendingCount + ' 笔' }}</strong><small>已提交，等待审批</small></div>
    <div>待核对<strong>{{ s.uncheckedCount + ' 笔' }}</strong><small>含已驳回流水</small></div>
  </div>
  <ReportTable title="收款与核对进度" count-label="到账" amount-label="到账" distribution-title="当前核对状态 · 按笔数" checks
    :summary="s" :trend="data.trend" :distribution="data.statusDistribution" :printing="printing" />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { ReconciliationReportData } from '@/api/types'
import ReportTable from '@/components/ReportTable.vue'
import { formatPercentage } from '@/utils/export'
const props = defineProps<{ data: ReconciliationReportData; printing?: boolean }>()
const s = computed(() => props.data.summary)
const share = (count: number) => `占比 ${formatPercentage(count * 100 / (s.value.totalCount || 1))}`
</script>
