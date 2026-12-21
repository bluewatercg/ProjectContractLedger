<template>
  <div v-loading="loading" class="page-container">
    <header class="page-header">
      <div>
        <h2 class="page-title">{{ allocating ? '分配收款' : id ? '编辑收款' : '登记收款' }}<el-tag v-if="allocating" :type="totals.remaining ? 'warning' : 'success'">{{ totals.remaining < 0 ? '超额分配' : !totals.remaining ? '已分配' : totals.allocated ? '部分分配' : '待分配' }}</el-tag>
          <small v-if="original">PAY-{{ id }}</small>
        </h2>
        <p v-if="original && !error" class="page-description">{{ payerName(original, kitId) }} ／ 银行流水号 {{ original.reference_number || '—' }} · {{ checks[original.check_status] }}</p>
        <p v-else class="page-description">先记下实际到账，合同和发票可以后补。</p>
      </div>
      <el-button @click="router.back()">返回</el-button>
    </header>
    <el-alert v-if="error" type="error" :closable="false" :title="error" />
    <el-form v-else-if="ready" :key="kitId" :disabled="saving" label-position="top" @submit.prevent>
      <ReceiptSummary v-if="allocating" :amount="form.amount" :totals="totals">
        <template #receipt>{{ form.payment_date?.slice(0, 10) }} · {{ methods[form.payment_method] }}</template>
        <template #contracts>{{ rows?.length || 0 }} 行分配明细</template>
        <template #bills>{{ totals.invoiced ? '已关联发票' : '尚未关联发票' }}</template>
        <template #reminder>{{ totals.remaining > 0 ? (reminder ? reminder.slice(0, 10) + ' 提醒' : '未设置提醒') : totals.remaining === 0 ? '已全部分配' : '请调整分配金额' }}</template>
      </ReceiptSummary>
      <div class="workspace" :class="{ registration: !allocating }">
        <div class="sheet">
          <div v-if="!allocating" class="panel">
            <h3>到账信息</h3>
            <div class="grid">
              <el-form-item label="实际付款方" required>
                <el-radio-group v-model="payerMode">
                  <el-radio label="manual">手工输入</el-radio>
                  <el-radio label="customer">客户</el-radio>
                  <el-radio label="agent">其他公司代付</el-radio>
                </el-radio-group>
                <el-input v-if="payerMode === 'manual'" v-model="manualName" placeholder="直接输入付款方名称，无需建档" maxlength="200" />
                <CustomerSelect v-else-if="payerMode === 'agent'" key="agent" v-model="agentId" placeholder="请选择代付公司" />
                <CustomerSelect v-else key="customer" v-model="customerId" placeholder="请选择付款客户" />
              </el-form-item>
              <el-form-item label="到账金额（元）" required>
                <el-input-number :model-value="form.amount || undefined" :controls="false" :precision="2" :min="0" placeholder="请输入实际到账金额" @update:model-value="form.amount = $event || 0" />
              </el-form-item>
              <el-form-item label="到账日期" required>
                <el-date-picker v-model="form.payment_date" value-format="YYYY-MM-DD" placeholder="请选择到账日期" />
              </el-form-item>
              <el-form-item label="收款方式" required>
                <el-select v-model="form.payment_method">
                  <el-option v-for="(text, value) in methods" :key="value" :value="value" :label="text" />
                </el-select>
              </el-form-item>
              <el-form-item label="银行流水号"><el-input v-model="form.reference_number" maxlength="100" /></el-form-item>
              <el-form-item label="备注"><el-input v-model="form.notes" maxlength="500" /></el-form-item>
            </div>
            <template v-if="correction">
              <el-alert title="更正到账信息将撤销原核对或审批，需重新核对。仅调整分配和提醒日期不影响核对。" type="warning" :closable="false" />
              <el-form-item label="更正说明" required>
                <el-input v-model="reason" type="textarea" maxlength="500" placeholder="请说明本次更正的原因" />
              </el-form-item>
            </template>
          </div>
          <section class="panel">
            <div class="spread">
              <h3>分配明细 <small v-if="!allocating">（选填）</small></h3>
              <el-button type="primary" plain @click="add()">{{ rows.length ? '添加一行' : '添加分配' }}</el-button>
            </div>
            <p v-if="!rows.length" class="empty">尚未分配。签约后可关联多份合同，开票后可在原分配行补选发票。</p>
            <el-table v-else :data="rows" row-key="key" class="allocations">
              <el-table-column type="index" label="序号" width="60" />
              <el-table-column label="合同" min-width="210">
                <template #default="{ row }">
                  <ContractSelect :model-value="row.contract_id || null" @change="(id: number | null) => selectContract(row, id)" />
                  <small>{{ choices[row.contract_id]?.contract.contract_number }}</small>
                </template>
              </el-table-column>
              <el-table-column label="发票（选填）" min-width="170">
                <template #default="{ row }">
                  <el-select v-model="row.invoice_id" clearable filterable :disabled="!choices[row.contract_id]" placeholder="暂不关联发票">
                    <el-option v-if="row.invoice_id && !choices[row.contract_id]?.invoices.some(bill => bill.id === row.invoice_id)" :value="row.invoice_id" label="原发票不可用，请重新选择" disabled />
                    <el-option v-for="bill in choices[row.contract_id]?.invoices" :key="bill.id" :label="bill.invoice_number?.trim() || '发票编号缺失'" :value="bill.id" />
                  </el-select>
                </template>
              </el-table-column>
              <el-table-column label="收款计划（选填）" min-width="170">
                <template #default="{ row }">
                  <el-select v-model="row.plan_id" clearable filterable :disabled="!choices[row.contract_id]" placeholder="不选期次">
                    <el-option v-if="row.plan_id && !choices[row.contract_id]?.plans.some(plan => plan.id === row.plan_id)" :value="row.plan_id" label="原计划不可用，请重新选择" disabled />
                    <el-option v-for="plan in choices[row.contract_id]?.plans" :key="plan.id" :value="plan.id" :label="`${plan.phase_name?.trim() || '计划名称缺失'} · ${plan.due_date}`" />
                  </el-select>
                </template>
              </el-table-column>
              <el-table-column label="本次分配（元）" width="190">
                <template #default="{ row }">
                  <el-input-number :model-value="row.amount || undefined" :controls="false" :precision="2" :min="0" placeholder="分配金额" @update:model-value="row.amount = $event || 0" />
                </template>
              </el-table-column>
              <el-table-column label="操作" width="124" fixed="right">
                <template #default="{ row, $index }">
                  <el-button link type="primary" @click="add(row.contract_id)">拆分</el-button>
                  <el-button link type="danger" @click="rows.splice($index, 1)">移除</el-button>
                </template>
              </el-table-column>
            </el-table>
            <div v-if="rows.length" class="spread">
              <p>分配合计 {{ money(totals.allocated) }} · 补选发票或期次不会增加到账金额。</p>
              <el-button link type="danger" @click="rows = []">清空分配</el-button>
            </div>
          </section>
          <section class="panel">
            <h3 v-if="!allocating && totals.remaining > 0">待分配提醒</h3>
            <div class="grid">
              <div v-if="allocating || rows.length">
                <h3>分配进度</h3>
                <el-progress :percentage="progress" :status="totals.remaining < 0 ? 'exception' : undefined" />
                <p v-if="totals.remaining < 0" role="alert">分配合计超过到账金额 {{ money(-totals.remaining) }}</p>
                <p v-else>剩余 {{ money(totals.remaining) }} 可稍后分配</p>
              </div>
              <el-form-item v-if="totals.remaining > 0" :label="allocating ? '待分配提醒日期（选填）' : '提醒日期（选填）'">
                <el-date-picker v-model="reminder" value-format="YYYY-MM-DD" placeholder="不设置提醒" clearable />
                <small>到期仍有待分配余额时提醒。</small>
              </el-form-item>
            </div>
            <footer>
              <span v-if="allocating">{{ kitStore.currentKit?.name }}</span>
              <el-button @click="router.back()">取消</el-button>
              <el-button type="primary" :loading="saving" :disabled="totals.remaining < 0" @click="save">
                {{ correction ? '保存更正' : allocating ? '保存分配' : '保存收款' }}
              </el-button>
            </footer>
          </section>
        </div>
        <aside v-if="!allocating" class="sheet">
          <section class="panel">
            <h3>金额核对</h3>
            <p>本笔到账 <b>{{ money(form.amount || 0) }}</b></p>
            <p>已分配 <b class="assigned">{{ money(totals.allocated) }}</b></p>
            <p>{{ totals.remaining < 0 ? '超额分配' : '待分配' }} <b class="balance">{{ money(Math.abs(totals.remaining)) }}</b></p>
            <p>所属套账 <b>{{ kitStore.currentKit?.name }}</b></p>
          </section>
          <section class="panel">
            <h3>稍后补充关联</h3>
            <p>签约后，从收款详情选择合同，填入分配金额。</p>
            <p>开票后，在原分配行补选发票，无需重复登记。</p>
          </section>
        </aside>
      </div>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { contractApi, invoiceApi, paymentApi } from '@/api'
import { paymentPlanApi } from '@/api/paymentPlan'
import type { Contract, Payment, PaymentAllocation } from '@/api/types'
import ContractSelect from '@/components/ContractSelect.vue'
import CustomerSelect from '@/components/CustomerSelect.vue'
import { useKitStore } from '@/stores/kit'
import ReceiptSummary from './ReceiptSummary.vue'
import { allocationOptions, allocationTotals, changedFields, checks, linkTarget, methods, money, payerName, preparePayment, protectedReceipt, receiptFields } from './receipt'

const route = useRoute()
const router = useRouter()
const kitStore = useKitStore()
const kitId = kitStore.currentKitId
const id = Number(route.params.id || 0)
const allocating = !!id && route.query.allocate === '1'
const original = ref<Payment>()
const form = ref(receiptFields())
const loading = ref(true)
const ready = ref(false)
const saving = ref(false)
const error = ref('')
const reason = ref('')
const reminder = ref<string | null>(null)
const payerMode = ref<'manual' | 'customer' | 'agent'>('manual')
const manualName = ref('')
const customerId = ref<number | null>(null)
const agentId = ref<number | null>(null)
const fields = computed(() => ({
  ...form.value,
  payer_name: payerMode.value === 'manual' ? manualName.value.trim() || null : null,
  payer_customer_id: payerMode.value === 'manual' ? null : payerMode.value === 'agent' ? agentId.value : customerId.value
}))
const correction = computed(() => original.value && protectedReceipt(original.value) && Object.keys(changedFields(fields.value, original.value)).length > 0)

type Row = PaymentAllocation & { key: number }
let nextKey = 0
const rows = ref<Row[]>([])
const choices = ref<Record<number, { contract: Contract } & ReturnType<typeof allocationOptions>>>({})
const totals = computed(() => allocationTotals(form.value.amount, rows.value))
const progress = computed(() => form.value.amount ? Math.min(100, Math.round(totals.value.allocated / form.value.amount * 100)) : 0)

function add(contractId = 0) {
  rows.value.push({ key: ++nextKey, contract_id: contractId, amount: 0 })
}

async function loadChoices(contractId: number) {
  if (choices.value[contractId]) return
  const [detail, plans] = await Promise.all([contractApi.getContractById(contractId), paymentPlanApi.list(contractId)])
  const contract = detail.data
  if (!kitId || !contract || contract.id !== contractId || (contract.kit_id != null && contract.kit_id !== kitId) || !plans.data) {
    throw new Error('无法加载当前套账的合同和收款计划')
  }
  choices.value[contractId] = { contract, ...allocationOptions(kitId, contractId, contract.invoices || [], plans.data) }
}

async function selectContract(row: Row, contractId: number | null) {
  row.contract_id = contractId || 0
  row.invoice_id = null
  row.plan_id = null
  if (!contractId) return
  try {
    await loadChoices(contractId)
  } catch {
    if (row.contract_id === contractId) row.contract_id = 0
    ElMessage.error('加载分配选项失败，请重新选择合同')
  }
}

watch(() => kitStore.currentKitId, () => {
  error.value = '套账已切换，请返回收款列表后重新操作。'
})

onMounted(async () => {
  try {
    if (!kitId) throw new Error('请先选择套账')
    if (!Number.isSafeInteger(id) || id < 0 || (route.params.id && !id)) throw new Error('无效的收款编号')
    let allocations: PaymentAllocation[] = []
    if (id) {
      const { data } = await paymentApi.getPaymentById(id)
      if (!data || data.id !== id || !Array.isArray(data.allocations)) throw new Error('无法加载完整收款明细')
      original.value = data
      form.value = receiptFields(data)
      manualName.value = form.value.payer_name || ''
      reminder.value = data.reminder_date?.slice(0, 10) || null
      allocations = data.allocations
      if (data.payer_customer_id) {
        const customer = allocations[0]?.contract?.customer_id || data.invoice?.contract?.customer_id
        if (customer && customer !== data.payer_customer_id) {
          payerMode.value = 'agent'
          agentId.value = data.payer_customer_id
        } else {
          payerMode.value = 'customer'
          customerId.value = data.payer_customer_id
        }
      }
    }
    let contractId = Number(route.query.contractId)
    const invoiceId = Number(route.query.invoiceId)
    if (invoiceId && !contractId) contractId = (await invoiceApi.getInvoiceById(invoiceId)).data?.contract_id || 0
    if (route.query.contractId || route.query.invoiceId) {
      if (!contractId || (route.query.invoiceId && !invoiceId)) throw new Error('无法关联当前合同或发票')
      allocations = linkTarget(allocations, contractId, invoiceId || undefined)
    }
    await Promise.all([...new Set(allocations.map(row => row.contract_id))].map(loadChoices))
    if (invoiceId && !choices.value[contractId]?.invoices.some(i => i.id === invoiceId)) {
      throw new Error('发票不属于当前合同或不可收款')
    }
    rows.value = allocations.map(row => ({ ...row, key: ++nextKey, amount: Number(row.amount) }))
    if (!id && contractId) {
      payerMode.value = 'customer'
      customerId.value = choices.value[contractId].contract.customer_id
    }
    ready.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载收款失败'
  } finally {
    loading.value = false
  }
})

async function save() {
  if (saving.value || !ready.value || error.value || !kitId || kitStore.currentKitId !== kitId) return
  if (payerMode.value === 'agent' && !agentId.value) return ElMessage.warning('请选择代付公司')
  for (const row of rows.value) {
    const options = choices.value[row.contract_id]
    if (!options) return ElMessage.warning('请为每一行选择当前套账的合同')
    if (row.invoice_id && !options.invoices.some(i => i.id === row.invoice_id)) return ElMessage.warning('请重新选择该合同的有效发票')
    if (row.plan_id && !options.plans.some(p => p.id === row.plan_id)) return ElMessage.warning('请重新选择该合同的收款计划')
  }
  try {
    saving.value = true
    const current = original.value
    const prepareSave = () => {
      if (current) {
        const dto = preparePayment(fields.value, rows.value, reminder.value, current, reason.value)
        return (confirm_overpayment = false) => paymentApi.updatePayment(current.id, { ...dto, confirm_overpayment })
      }
      const dto = preparePayment(fields.value, rows.value, reminder.value)
      return (confirm_overpayment = false) => paymentApi.createPayment({ ...dto, confirm_overpayment })
    }
    const persist = prepareSave()
    let response = await persist()
    if (!response.success && response.code === 409 && (!response.message || response.message.includes('超收'))) {
      const confirmed = await ElMessageBox.confirm(response.message || '本次收款将导致超收，是否继续？', '确认超收', {
        type: 'warning', confirmButtonText: '确认超收', cancelButtonText: '返回修改'
      }).then(() => true, () => false)
      if (!confirmed || error.value || kitStore.currentKitId !== kitId) return
      response = await persist(true)
    }
    if (!response.success) throw new Error(response.message || '收款保存失败')
    ElMessage.success(current ? '收款已更新' : '收款已登记')
    if (kitStore.currentKitId === kitId) router.replace(response.data ? `/payments/${response.data.id}` : '/payments')
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '收款保存失败')
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.page-container { min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.page-header, .page-title, .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.page-header .el-button { margin: 0; }
.page-description { margin: 6px 0 0; color: var(--color-text-secondary); font-size: 14px; }
:deep(.el-table .cell) { white-space: normal; overflow-wrap: anywhere; word-break: normal; }
.registration { display: grid; grid-template-columns: minmax(0, 1fr) minmax(270px, 29%); gap: 18px; align-items: start; }
.sheet { min-width: 0; background: white; border: 1px solid var(--color-border-base); border-radius: 14px; }
.panel { padding: 20px 24px; }
.panel + .panel { border-top: 1px solid var(--color-border-base); }
aside p { display: flex; gap: 10px; justify-content: space-between; margin: 14px 0 0; line-height: 1.7; }
aside b { max-width: 68%; text-align: right; font-size: 15px; color: var(--color-text-primary); }
.assigned { color: #008969; }
.balance { color: #a96107; }
@media (max-width: 1120px) { .registration { grid-template-columns: minmax(0, 1fr); } }
h3 { margin: 0 0 18px; font-size: 16px; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 24px; align-items: end; }
.spread, footer { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; justify-content: space-between; }
.spread h3 { margin: 0; }
.allocations, .empty { margin-top: 18px; }
.empty { padding: 20px; background: #faf9ff; border: 1px dashed #ccc5fc; border-radius: 8px; }
p, small, footer .el-button { margin: 0; }
footer span { color: var(--color-text-secondary); font-size: 13px; }
[role="alert"] { color: #bc3030; }
footer { justify-content: flex-end; border-top: 1px solid var(--color-border-base); padding-top: 18px; margin-top: 16px; }
footer .el-button { margin: 0; }
footer span { margin-right: auto; }
:deep(.el-input-number), :deep(.el-date-editor.el-input) { width: 100%; }
:deep(.el-radio-group) { margin-bottom: 6px; }
@media (max-width: 740px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
  .panel { padding: 14px; }
}
</style>
