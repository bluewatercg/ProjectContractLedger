<template>
  <el-dialog :model-value="true" :title="review ? '审批对账' : '核对收款'" :width="review ? 'min(560px, 96%)' : 'min(760px, 96%)'"
    :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" @close="close">
    <template v-if="review">
      <div class="line"><b>待审批核对记录</b><el-tag>{{ self ? '本人审批' : '指定审批人' }}</el-tag></div>
      <section class="summary">
        <div class="line">收款编号 <b>PAY-{{ first.id }}</b></div>
        <div class="line">实际付款方 <b>{{ first.payer_name?.trim() || '未登记' }}</b></div>
        <div v-if="first.links.length" class="line">合同客户 <b>{{ contractCustomers(first) || '未登记' }}</b></div>
        <div class="line">本笔金额 <strong>{{ money(first.amount) }}</strong></div>
        <div class="line">到账日 / 流水号 <b>{{ dateText(first.payment_date) }} / {{ first.reference_number || '—' }}</b></div>
        <div class="line">提交人 <b>{{ first.submitter?.trim() || '提交人姓名缺失' }}</b></div>
        <div v-if="first.check_notes" class="line">核对备注 <b>{{ first.check_notes }}</b></div>
        <div class="line">当前审批人 <b>{{ user?.full_name || user?.username }}{{ self ? '（本人）' : '' }}</b></div>
      </section>
      <el-form-item label="审批结果">
        <el-radio-group v-model="decision" :disabled="saving" aria-label="审批结果">
          <el-radio label="approve">通过</el-radio><el-radio label="return">退回</el-radio>
        </el-radio-group>
      </el-form-item>
    </template>
    <template v-else>
      <div class="line"><b>{{ invoice ? invoice.invoice_number?.trim() || '发票编号缺失' : `已选 ${rows.length} 笔收款` }}</b>
        <span>{{ rows.length === 1 ? checkParty(first) : '逐笔记录核对结果' }}</span>
      </div>
      <section class="summary amounts">
        <template v-if="invoice">
          <div>票面金额<strong>{{ money(invoice.total_amount) }}</strong></div>
          <div>本票已核对<strong>{{ money(invoice.checked || 0) }}</strong></div>
        </template>
        <div>本次核对 · {{ rows.length }} 笔<strong>{{ money(selectedTotal(rows)) }}</strong></div>
      </section>
      <el-table :data="entries" max-height="270" size="small">
        <el-table-column label="选择" width="58" align="center">
          <template #default="{ row }"><el-icon v-if="!row.selected" aria-label="本次不核对"><Lock /></el-icon>
            <el-checkbox v-else :model-value="true" disabled aria-label="已选" /></template>
        </el-table-column>
        <el-table-column label="收款编号" min-width="98">
          <template #default="{ row }">PAY-{{ row.id }}<div v-if="rows.length > 1 && row.selected">{{ checkParty(row) }}</div></template>
        </el-table-column>
        <el-table-column label="到账日" width="105"><template #default="{ row }">{{ dateText(row.payment_date) }}</template></el-table-column>
        <el-table-column label="流水号" min-width="120"><template #default="{ row }">{{ row.reference_number || '—' }}</template></el-table-column>
        <el-table-column label="金额（元）" align="right" min-width="120"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
        <el-table-column label="核对状态" width="100"><template #default="{ row }"><CheckStatus :status="row.check_status" /></template></el-table-column>
      </el-table>
      <p v-if="first.check_status === 'rejected'">上次退回：{{ first.review_notes || '未填写审批意见' }}</p>
    </template>
    <el-form label-position="top">
      <el-form-item :label="review ? '审批意见（选填）' : '备注（选填）'">
        <el-input type="textarea" v-model="notes" maxlength="500" show-word-limit :disabled="saving" />
      </el-form-item>
    </el-form>
    <el-alert type="info" :closable="false" show-icon :title="hint" />
    <template #footer>
      <el-button :disabled="saving" @click="close">取消</el-button>
      <el-button type="primary" :loading="saving" @click="confirm">{{ review ? '确认审批' : '提交核对' }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Lock } from '@element-plus/icons-vue'
import { reconciliationApi, type CheckPage, type CheckRow } from '@/api/reconciliation'
import { useAuthStore } from '@/stores/auth'
import { useKitStore } from '@/stores/kit'
import { cents, money } from '../payments/receipt'
import { checkParty, contractCustomers, dateText, selectedTotal } from './checks'
import CheckStatus from './CheckStatus.vue'

const props = defineProps<{ rows: CheckRow[]; settings: CheckPage }>()
const emit = defineEmits<{ close: []; refresh: [] }>()
const kit = useKitStore()
const kitId = kit.currentKitId
const user = useAuthStore().user
const first = props.rows[0]
const review = first.check_status === 'pending'
const self = first.submitted_by === user?.id
const saving = ref(false)
const decision = ref('approve')
const notes = ref('')
const invoice = computed(() => {
  const link = first.links[0]
  return link?.invoice_id && props.rows.every(r => r.links.length === 1 && r.links[0].invoice_id === link.invoice_id
    && cents(r.links[0].amount) === cents(r.amount)) ? link : null
})
const entries = computed(() => {
  const selected = new Set(props.rows.map(row => row.id))
  const other = invoice.value?.receipts?.filter(row => !selected.has(row.id) && ['approved', 'exempt'].includes(row.check_status)) || []
  return [...other, ...props.rows.map(row => ({ ...row, selected: true }))]
})
const hint = computed(() => review ? '以首位审批人的结果为准。审批不改变实际到账金额。'
  : props.settings.requiresApproval ? `提交后由 ${props.settings.approvers.join('、')} 中任一人审批。其他流水不变。`
  : '本套账免审批，提交后直接生效。其他流水不变。')
function close() {
  if (!saving.value) emit('close')
}
async function confirm() {
  if (saving.value || !kitId || kitId !== kit.currentKitId) return
  saving.value = true
  try {
    if (review) {
      const { data } = await reconciliationApi.reviewCheck(first.id, {
        revision: first.revision, approved: decision.value === 'approve', notes: notes.value,
      })
      if (kitId === kit.currentKitId) ElMessage.success(data?.status === 'approved' ? '审批通过' : '已退回，可重新核对')
    } else {
      const items = props.rows.map(({ id, revision }) => ({ paymentId: id, revision }))
      const { data } = await reconciliationApi.submitChecks(items, notes.value)
      if (kitId === kit.currentKitId && data) ElMessage.success(`${data.count} 笔收款${data.status === 'pending' ? '已提交审批' : '已核对'}`)
    }
  } catch {
    // 请求层展示错误；并发审批或更正后必须重新读取流水版本。
  } finally {
    saving.value = false
    if (kitId === kit.currentKitId) emit('refresh')
  }
}
</script>

<style scoped>
.line, .amounts { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; overflow-wrap: anywhere; }
.line + .line { margin-top: 12px; }
.summary { background: #f7f7ff; border-radius: 9px; padding: 18px; margin: 16px 0; }
.summary .line { display: grid; grid-template-columns: 7em minmax(0, 1fr); align-items: start; }
.summary .line > * { text-align: right; white-space: pre-line; }
.amounts > div { min-width: 0; }
b, strong { color: var(--color-text-primary); }
strong { display: block; font-size: 19px; font-variant-numeric: tabular-nums; }
.amounts strong { margin-top: 6px; }
.amounts div:last-child strong { color: var(--color-primary); }
.el-form { margin-top: 18px; }
p { margin-top: 12px; overflow-wrap: anywhere; color: #a64516; }
</style>
