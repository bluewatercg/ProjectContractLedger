<template>
  <div class="report-stats">
    <div>期间到账<strong>{{ money(s.totalAmount) }}</strong><small>按实际到账日统计</small></div>
    <div>收款记录<strong>{{ s.totalCount + ' 笔' }}</strong><small>不含待处理或失败记录</small></div>
    <div>平均每笔<strong>{{ money(s.averageAmount) }}</strong><small>期间到账 ÷ 笔数</small></div>
    <div>仍待分配<strong>{{ money(s.unallocatedAmount) }}</strong><small>计入实际到账</small></div>
  </div>
  <ReportTable title="到账趋势" count-label="到账笔数" amount-label="实际到账" distribution-title="收款方式 · 按笔数" method
    :summary="s" :trend="data.trend" :distribution="data.methodDistribution" :printing="printing" />
  <el-button v-if="!printing" link type="primary" @click="emit('open', 'receipts')">回款流水 →</el-button>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { PaymentReportData } from '@/api/types'
import ReportTable from '@/components/ReportTable.vue'
import { formatAmount } from '@/utils/export'
const props = defineProps<{ data: PaymentReportData; printing?: boolean }>()
const s = computed(() => props.data.summary)
const emit = defineEmits<{ open: [key: 'receipts'] }>()
const money = (amount: number) => `¥${formatAmount(amount)}`
</script>
