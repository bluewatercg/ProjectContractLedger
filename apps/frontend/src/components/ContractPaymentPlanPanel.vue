<template>
  <section v-loading="busy">
    <div class="toolbar">
      <h3>分期收款计划</h3>
      <el-button type="primary" @click="edit()">新增一期</el-button>
    </div>
    <div class="summary">
      <div>计划总额 · {{ plans.length }} 期<strong>{{ money(totals.planned) }}</strong></div>
      <div>已分配<strong>{{ money(totals.received) }}</strong></div>
      <div>计划待收<strong>{{ money(totals.remaining) }}</strong></div>
      <div>下期应收 {{ next?.due_date }}<strong>{{ next ? money(next.remaining) : '—' }}</strong></div>
    </div>
    <el-table :data="plans" empty-text="尚未设置收款计划">
      <el-table-column prop="phase_name" label="期次" min-width="160" />
      <el-table-column prop="due_date" label="约定收款日" width="130" />
      <el-table-column label="计划金额" align="right" min-width="142">
        <template #default="{ row }">{{ money(row.planned_amount) }}</template>
      </el-table-column>
      <el-table-column label="已收" align="right" min-width="142">
        <template #default="{ row }">{{ money(row.received_amount) }}</template>
      </el-table-column>
      <el-table-column label="待收" align="right" min-width="142">
        <template #default="{ row }">{{ money(row.remaining) }}</template>
      </el-table-column>
      <el-table-column label="收款状态" width="112">
        <template #default="{ row }">
          <el-tag v-if="!row.remaining" type="success">已收齐</el-tag>
          <el-tag v-else-if="row.due_date < today" type="danger">已逾期</el-tag>
          <el-tag v-else-if="row.due_date === today" type="warning">今日到期</el-tag>
          <el-tag v-else>{{ Number(row.received_amount) > 0 ? '部分收款' : '未到期' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="132" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="edit(row)">编辑</el-button>
          <el-button link type="danger" :disabled="Number(row.received_amount) > 0" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div class="toolbar">
      <p>关联已有流水后，在对应合同的分配行选择收款期次。已有收款的期次不可删除。</p>
      <LinkPayment :contract-id="contractId" :contract-label="contractLabel" />
    </div>
    <el-dialog v-model="visible" :title="current ? '编辑收款计划' : '新增收款计划'" width="min(460px, 95vw)" append-to-body :close-on-click-modal="false">
      <el-form label-position="top" :disabled="busy">
        <el-form-item label="期次名称" required>
          <el-input v-model="form.phase_name" maxlength="120" placeholder="如：首期进场款" />
        </el-form-item>
        <el-form-item label="约定收款日" required>
          <el-date-picker v-model="form.due_date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
        <el-form-item label="计划金额（元）" required>
          <el-input-number v-model="form.planned_amount" :controls="false" :precision="2" :min="0" style="width: 100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="busy" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import dayjs from 'dayjs'
import type { PaymentPlan } from '@/api/types'
import { paymentPlanApi } from '@/api/paymentPlan'
import { useKitStore } from '@/stores/kit'
import { cents, money, validatePlan } from '@/views/payments/receipt'
import LinkPayment from '@/views/payments/LinkPayment.vue'

const props = defineProps<{ contractId: number; contractLabel?: string }>()
const kit = useKitStore()
const kitId = kit.currentKitId
const today = dayjs().format('YYYY-MM-DD')
const busy = ref(false)
const visible = ref(false)
const current = ref<PaymentPlan>()
const form = ref({ phase_name: '', due_date: '', planned_amount: 0 })
const plans = ref<(PaymentPlan & { remaining: number })[]>([])
const next = computed(() => plans.value.find(p => p.remaining > 0))
const totals = computed(() => {
  let planned = 0, received = 0, remaining = 0
  for (const plan of plans.value) {
    planned += cents(plan.planned_amount)
    received += cents(plan.received_amount)
    remaining += cents(plan.remaining)
  }
  return { planned: planned / 100, received: received / 100, remaining: remaining / 100 }
})

async function load() {
  if (!kitId || kitId !== kit.currentKitId) return
  busy.value = true
  try {
    const { data } = await paymentPlanApi.list(props.contractId)
    plans.value = (data || []).filter(p => p.contract_id === props.contractId && (!p.kit_id || p.kit_id === kitId))
      .map(p => ({ ...p, due_date: p.due_date.slice(0, 10), remaining: Math.max(0, cents(p.planned_amount) - cents(p.received_amount)) / 100 }))
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
  } catch {
    ElMessage.error('收款计划加载失败，请刷新页面')
  } finally {
    busy.value = false
  }
}
function edit(plan?: PaymentPlan) {
  current.value = plan
  form.value = { phase_name: plan?.phase_name || '', due_date: plan?.due_date || '', planned_amount: Number(plan?.planned_amount || 0) }
  visible.value = true
}
async function save() {
  if (busy.value || !kitId || kitId !== kit.currentKitId) return
  const message = validatePlan(form.value, current.value?.received_amount || 0)
  if (message) return ElMessage.warning(message)
  busy.value = true
  try {
    const fields = { ...form.value, phase_name: form.value.phase_name.trim() }
    const result = current.value ? await paymentPlanApi.update(current.value.id, fields)
      : await paymentPlanApi.create({ ...fields, contract_id: props.contractId })
    if (!result.success) return ElMessage.error(result.message || '保存失败')
    visible.value = false
    ElMessage.success('收款计划已保存')
    await load()
  } finally {
    busy.value = false
  }
}
async function remove(plan: PaymentPlan) {
  const confirmed = await ElMessageBox.confirm(`删除收款计划“${plan.phase_name}”？`, '删除期次', { type: 'warning' }).then(() => true, () => false)
  if (!confirmed || busy.value || !kitId || kitId !== kit.currentKitId) return
  busy.value = true
  try {
    const result = await paymentPlanApi.remove(plan.id)
    if (!result.success) return ElMessage.error(result.message || '删除失败')
    ElMessage.success('收款计划已删除')
    await load()
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin: 14px 0; }
h3 { margin: 0; font-size: 16px; }
.summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 16px; padding: 20px; margin-bottom: 18px; border-radius: 10px; background: #f7f7ff; }
p, .summary { color: var(--color-text-secondary); font-size: 14px; }
strong { display: block; margin-top: 8px; font-size: 19px; color: var(--color-text-primary); overflow-wrap: anywhere; }
.summary div:last-child strong { color: var(--color-primary); }
.summary div:nth-child(2) strong { color: #008565; }
.summary div:nth-child(3) strong { color: #c46216; }
.toolbar p { margin: 0; flex: 1 1 280px; line-height: 1.6; }
</style>
