import type { CreatePaymentDto, Payment, PaymentAllocation, PaymentPlan, UpdatePaymentDto } from '@/api/types'

export const methods: Record<string, string> = {
  bank_transfer: '银行转账', cash: '现金', check: '支票', credit_card: '信用卡', other: '其他'
}
export const checks = {
  unchecked: '待核对', pending: '待审批', approved: '已核对', exempt: '已核对（免审批）', rejected: '已驳回'
}
export const statusText: Record<string, string> = { completed: '已到账', failed: '失败', pending: '待处理' }
const currency = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const money = (amount: number) => `¥${currency.format(amount)}`
export const cents = (amount: number) => Math.round(amount * 100)
const validAmount = (amount: number) => Number.isFinite(amount) && amount > 0 && amount < 1e13 && cents(amount) / 100 === amount
export const protectedReceipt = (payment: Payment) => ['approved', 'exempt', 'pending'].includes(payment.check_status)

export function contractLabel(contract?: PaymentAllocation['contract']) {
  const title = contract?.title?.trim()
  const number = contract?.contract_number?.trim()
  return title && number ? `${title} · ${number}` : title || number || '合同信息缺失'
}

function customerName(contract: PaymentAllocation['contract'], kitId?: number | null, payerId?: number) {
  const customer = contract?.customer
  if (!contract || !customer || (payerId && contract.customer_id !== payerId)) return
  if (customer.id != null && customer.id !== contract.customer_id) return
  if (kitId && contract.kit_id != null && contract.kit_id !== kitId) return
  const expectedKit = kitId ?? contract.kit_id
  if (expectedKit && customer.kit_id != null && customer.kit_id !== expectedKit) return
  return customer.name?.trim()
}

export function actualPayer(payment: Payment, kitId?: number | null) {
  const name = payment.payer_name?.trim()
  if (name) return name
  const id = payment.payer_customer_id
  if (!id) return
  const payer = payment.payer_customer || payment.payerCustomer
  if (payer && (payer.id == null || payer.id === id) && (!kitId || payer.kit_id == null || payer.kit_id === kitId) && payer.name?.trim()) return payer.name.trim()
  for (const row of payment.allocations || []) {
    if (row.contract?.id != null && row.contract.id !== row.contract_id) continue
    const match = customerName(row.contract, kitId, id)
    if (match) return match
  }
  return customerName(payment.invoice?.contract, kitId, id) || '付款方名称缺失'
}

export function payerName(payment: Payment, kitId?: number | null) {
  const payer = actualPayer(payment, kitId)
  if (payer) return payer
  const customers = new Set<string>()
  for (const row of payment.allocations || []) {
    if (row.contract?.id != null && row.contract.id !== row.contract_id) continue
    const name = customerName(row.contract, kitId)
    if (name) customers.add(name)
  }
  const names = customers.size ? [...customers].join('、') : customerName(payment.invoice?.contract, kitId)
  return names ? `合同客户：${names}` : '付款方未登记'
}

export function allocationTotals(amount: number, rows: PaymentAllocation[]) {
  let allocated = 0
  let invoiced = 0
  for (const row of rows) {
    const value = cents(row.amount || 0)
    allocated += value
    if (row.invoice_id) invoiced += value
  }
  return { allocated: allocated / 100, invoiced: invoiced / 100, remaining: (cents(amount || 0) - allocated) / 100 }
}

export function receiptFields(payment?: Payment) {
  return {
    amount: Number(payment?.amount || 0),
    payment_date: payment?.payment_date?.slice(0, 10) || '',
    payment_method: payment?.payment_method || 'bank_transfer',
    payer_customer_id: payment?.payer_customer_id ?? null,
    payer_name: payment?.payer_customer_id ? null : payment?.payer_name?.trim() || null,
    reference_number: payment?.reference_number || '',
    notes: payment?.notes || ''
  }
}

type Fields = ReturnType<typeof receiptFields>
export function changedFields(fields: Fields, payment: Payment): UpdatePaymentDto {
  const original = receiptFields(payment)
  const changes: UpdatePaymentDto = {}
  for (const key of Object.keys(original) as (keyof Fields)[]) {
    if (fields[key] !== original[key]) Object.assign(changes, { [key]: fields[key] })
  }
  return changes
}

export function linkTarget(rows: PaymentAllocation[], contractId: number, invoiceId?: number) {
  const updated = rows.map(row => ({ ...row }))
  if (updated.some(row => row.contract_id === contractId && (!invoiceId || row.invoice_id === invoiceId))) return updated
  const unbilled = updated.find(row => row.contract_id === contractId && !row.invoice_id)
  if (unbilled && invoiceId) unbilled.invoice_id = invoiceId
  else updated.push({ contract_id: contractId, invoice_id: invoiceId, amount: 0 })
  return updated
}

export function allocationOptions(kitId: number, contractId: number, invoices: Array<{
  id: number; kit_id?: number; contract_id: number; status: string; invoice_number: string
}>, plans: PaymentPlan[]) {
  return {
    invoices: invoices.filter(i => i.contract_id === contractId && (i.kit_id == null || i.kit_id === kitId) && !['draft', 'cancelled'].includes(i.status)),
    plans: plans.filter(p => p.contract_id === contractId && (p.kit_id == null || p.kit_id === kitId))
  }
}

export function preparePayment(fields: Fields, rows: PaymentAllocation[], reminder: string | null): CreatePaymentDto
export function preparePayment(fields: Fields, rows: PaymentAllocation[], reminder: string | null, payment: Payment, reason?: string): UpdatePaymentDto
export function preparePayment(fields: Fields, rows: PaymentAllocation[], reminder: string | null, payment?: Payment, reason = '') {
  const current = { ...fields, payer_name: fields.payer_name?.trim() || null }
  if (!validAmount(current.amount)) throw new Error('到账金额必须大于零，最多两位小数')
  if (!current.payment_date || !current.payment_method) throw new Error('请填写到账日期和收款方式')
  const changes = payment ? changedFields(current, payment) : current
  const correcting = !!payment && Object.keys(changes).length > 0
  if ((!payment || correcting) && !current.payer_customer_id && !current.payer_name) throw new Error('请填写实际付款方')
  const allocations = rows.map(({ contract_id, invoice_id, plan_id, amount }, index) => {
    if (!Number.isSafeInteger(contract_id) || contract_id <= 0) throw new Error(`第 ${index + 1} 行请选择合同`)
    if (!validAmount(amount)) throw new Error(`第 ${index + 1} 行分配金额必须大于零，最多两位小数`)
    return { contract_id, ...(invoice_id && { invoice_id }), ...(plan_id && { plan_id }), amount }
  })
  const { remaining } = allocationTotals(current.amount, allocations)
  if (remaining < 0) throw new Error('分配合计不能超过到账金额')
  const split = { allocations, reminder_date: remaining > 0 ? reminder || null : null }
  if (!payment) return { ...current, ...split }
  if (!Number.isSafeInteger(payment.revision) || payment.revision <= 0) throw new Error('缺少收款版本，请重新加载')
  const data: UpdatePaymentDto = { ...changes, ...split, revision: payment.revision }
  if (correcting && protectedReceipt(payment)) {
    if (!reason.trim()) throw new Error('请填写更正说明')
    data.correction_reason = reason.trim()
  }
  return data
}

export function validatePlan(plan: Pick<PaymentPlan, 'phase_name' | 'planned_amount' | 'due_date'>, received: number) {
  if (!plan.phase_name.trim()) return '请填写期次名称'
  if (!plan.due_date) return '请选择计划收款日期'
  if (!validAmount(plan.planned_amount)) return '计划金额必须大于零，最多两位小数'
  if (cents(plan.planned_amount) < cents(received)) return '计划金额不能小于已收金额'
  return ''
}
