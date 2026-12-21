<template>
  <el-button type="primary" plain @click="open">关联已有流水</el-button>
  <el-dialog v-model="visible" title="关联已有收款" width="min(850px, 95vw)" append-to-body>
    <p><b>{{ props.contractLabel?.trim() || '合同信息缺失' }}</b> · 选择原收款后调整分配。已分配到本合同的款项可直接补选发票或期次，无需再次登记。</p>
    <div class="search">
      <el-input v-model="keyword" placeholder="付款方、PAY-编号或银行流水号" clearable @keyup.enter="search" @clear="search" />
      <el-button type="primary" @click="search">查询</el-button>
    </div>
    <el-table v-loading="loading" :data="items" max-height="380" empty-text="没有匹配的已到账流水">
      <el-table-column label="编号 / 付款方" min-width="160">
        <template #default="{ row }">PAY-{{ row.id }} · {{ payerName(row, kit.currentKitId) }}<br>{{ row.reference_number }}</template>
      </el-table-column>
      <el-table-column label="到账日期" width="120"><template #default="{ row }">{{ row.payment_date?.slice(0, 10) }}</template></el-table-column>
      <el-table-column label="到账金额" min-width="136" align="right"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
      <el-table-column label="本合同已分配" min-width="136" align="right"><template #default="{ row }">{{ money(row.assigned) }}</template></el-table-column>
      <el-table-column label="待分配" min-width="136" align="right"><template #default="{ row }">{{ money(row.remaining) }}</template></el-table-column>
      <el-table-column label="操作" width="108" fixed="right">
        <template #default="{ row }"><el-button link type="primary" @click="link(row.id)">{{ row.assigned ? '调整分配' : '选择流水' }}</el-button></template>
      </el-table-column>
    </el-table>
    <el-pagination v-model:current-page="page" :page-size="10" :total="total" layout="total, prev, pager, next" @current-change="load" />
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { paymentApi } from '@/api/payment'
import { useKitStore } from '@/stores/kit'
import type { Payment } from '@/api/types'
import { allocationTotals, money, payerName } from './receipt'

const props = defineProps<{ contractId: number; contractLabel?: string; invoiceId?: number }>()
const router = useRouter()
const kit = useKitStore()
const visible = ref(false)
const loading = ref(false)
const keyword = ref('')
const page = ref(1)
const total = ref(0)
const items = ref<(Payment & { assigned: number; remaining: number })[]>([])
let version = 0
watch(() => kit.currentKitId, () => {
  version++
  visible.value = false
  items.value = []
})
function open() {
  visible.value = true
  keyword.value = ''
  search()
}
function search() {
  page.value = 1
  load()
}
async function load() {
  const request = ++version
  items.value = []
  if (!kit.currentKitId) return
  loading.value = true
  try {
    const { data } = await paymentApi.getPayments({ keyword: keyword.value.trim(), status: 'completed', page: page.value, limit: 10 })
    if (request !== version || !data) return
    total.value = data.total
    items.value = data.items.map(p => ({ ...p,
      assigned: allocationTotals(p.amount, p.allocations.filter(a => a.contract_id === props.contractId)).allocated,
      remaining: allocationTotals(p.amount, p.allocations).remaining
    }))
  } catch {
    ElMessage.error('无法加载已有收款')
  } finally {
    if (request === version) loading.value = false
  }
}
function link(id: number) {
  router.push({ path: `/payments/${id}/edit`, query: { allocate: '1', contractId: props.contractId, invoiceId: props.invoiceId } })
}
</script>

<style scoped>
.search { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.search .el-input { flex: 1 1 210px; }
:deep(.el-table .cell) { overflow-wrap: anywhere; white-space: normal; }
.el-pagination { margin-top: 16px; overflow-x: auto; }
</style>
