<template>
  <div class="report-index" :key="kit.currentKitId ?? -1">
    <div class="page-header">
      <h1 class="page-title">报表中心</h1>
    </div>

    <el-tabs v-model="activeTab" :class="{ operating: kind }" type="card" @tab-change="handleTabChange">
      <el-tab-pane label="合同报表" name="contract" lazy>
        <ContractReport />
      </el-tab-pane>

      <el-tab-pane label="发票报表" name="invoice" lazy>
        <InvoiceReport />
      </el-tab-pane>

      <el-tab-pane label="支付报表" name="payment" lazy>
        <PaymentReport />
      </el-tab-pane>

      <el-tab-pane label="对账报表" name="reconciliation" lazy>
        <ReconciliationReport />
      </el-tab-pane>

      <el-tab-pane label="财务汇总" name="financial" lazy>
        <FinancialSummary />
      </el-tab-pane>
      <el-tab-pane v-for="(report, key) in reports" :key="key" :name="key" :label="report.label" lazy />
    </el-tabs>
    <OperationsReport v-show="kind" :kind="kind" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, nextTick } from 'vue'
import { useKitStore } from '@/stores/kit'
import type { ReportKind } from '@/api/operations'
import OperationsReport from './OperationsReport.vue'
import { reports } from './operations'
import ContractReport from './ContractReport.vue'
import InvoiceReport from './InvoiceReport.vue'
import PaymentReport from './PaymentReport.vue'
import ReconciliationReport from './ReconciliationReport.vue'
import FinancialSummary from './FinancialSummary.vue'

const kit = useKitStore()
const activeTab = ref('contract')
const kind = computed(() => activeTab.value in reports ? activeTab.value as ReportKind : null)

const handleTabChange = () => {
  nextTick(() => {
    window.dispatchEvent(new Event('resize'))
  })
}
</script>

<style scoped>
.report-index {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.page-header {
  margin-bottom: 20px;
}

:deep(.el-tabs) {
  flex: 1;
  display: flex;
  flex-direction: column;
}

:deep(.el-tabs__content) {
  flex: 1;
  overflow-y: auto;
}

:deep(.el-tab-pane) {
  height: 100%;
}

.report-index :deep(.el-tabs.operating) {
  flex: none;
}

.operating :deep(.el-tabs__content) {
  display: none;
}

@media (max-width: 767px) {
  :deep(.el-tabs__nav-scroll) {
    overflow-x: auto;
  }

  :deep(.el-tabs__nav) {
    white-space: nowrap;
  }
}
</style>
