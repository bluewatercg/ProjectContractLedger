import { it } from 'node:test'
import { deepStrictEqual, strictEqual, throws } from 'node:assert'
import type { Payment } from '@/api/types'
import { allocationOptions, allocationTotals, preparePayment, linkTarget, receiptFields, validatePlan, actualPayer, payerName } from './receipt.ts'

const original: Payment = {
  id: 12, amount: 10, payment_date: '2026-10-01 12:23:00', payment_method: 'cash',
  payer_customer_id: 9, revision: 3, check_status: 'approved',
  allocations: [{ contract_id: 4, amount: 4 }, { contract_id: 5, amount: 6, plan_id: 8 }]
}
const fields = receiptFields(original)
const row = { contract_id: 4, amount: 0.1 }

it('labels legacy contract customers without inferring a payer from the first allocation', () => {
  const allocations = ['甲公司', '甲公司', '乙公司'].map((name, i) => ({
    contract_id: i + 1, amount: 1, contract: { customer_id: i + 1, customer: { name } }
  })) as Payment['allocations']
  const legacy = { ...original, payer_customer_id: null, allocations }
  strictEqual(actualPayer(legacy), undefined)
  strictEqual(payerName(legacy), '合同客户：甲公司、乙公司')
  strictEqual(payerName({ ...legacy, payer_customer_id: 3 }), '乙公司')
  strictEqual(payerName({ ...legacy, payer_name: ' 代付单位 ' }), '代付单位')
  strictEqual(payerName({ ...legacy, allocations: [] }), '付款方未登记')
})

it('does not borrow another payer or a customer from another kit when the payer is unavailable', () => {
  const payer = { id: 9, kit_id: 2, name: '其他套账公司' }
  const payment = {
    ...original, payer_customer: payer,
    allocations: [{ contract_id: 4, amount: 10, contract: { id: 4, kit_id: 2, customer_id: 9, customer: payer } }]
  } as Payment
  strictEqual(actualPayer(payment, 1), '付款方名称缺失')
  strictEqual(payerName({ ...payment, payer_customer_id: null }, 1), '付款方未登记')
  strictEqual(payerName({ ...payment, payer_customer_id: 8 }, 2), '付款方名称缺失')
  strictEqual(actualPayer(payment, 2), '其他套账公司')
})

it('registers a manual payer without creating a contract, invoice or customer', () => {
  const dto = preparePayment({ ...fields, payer_customer_id: null, payer_name: ' 甲 ' }, [], '2026-11-11')
  strictEqual(dto.payer_name, '甲')
  strictEqual(dto.reminder_date, '2026-11-11')
  deepStrictEqual(dto.allocations, [])
  throws(() => preparePayment({ ...fields, payer_customer_id: null, payer_name: '  ' }, [], null), /付款方/)
})

it('compares the sum of all allocations in cents and clears a spent reminder', () => {
  const split = [row, { contract_id: 2, amount: 0.2, invoice_id: 7 }]
  strictEqual(allocationTotals(0.3, split).remaining, 0)
  strictEqual(preparePayment({ ...fields, amount: 0.3 }, split, '2026-11-11').reminder_date, null)
  throws(() => preparePayment({ ...fields, amount: 0.29 }, split, null), /超过/)
  for (const amount of [NaN, Infinity, -1, 0, 0.001]) {
    throws(() => preparePayment(fields, [{ ...row, amount }], null), /金额/)
  }
  throws(() => preparePayment(fields, [{ ...row, contract_id: 0 }], null), /合同/)
})

it('reuses an unbilled contract allocation instead of spending the same money twice', () => {
  const rows = linkTarget(original.allocations, 5, 7)
  deepStrictEqual(rows, [{ contract_id: 4, amount: 4 }, { contract_id: 5, amount: 6, plan_id: 8, invoice_id: 7 }])
  deepStrictEqual(linkTarget(rows, 5, 7), rows)
  deepStrictEqual(preparePayment(fields, rows, null, original), { revision: 3, allocations: rows, reminder_date: null })
  strictEqual(original.allocations[1].invoice_id, undefined)
})

it('adds a new contract without guessing an amount or a phase, and keeps all other allocations', () => {
  const rows = linkTarget(original.allocations, 6)
  deepStrictEqual(rows.slice(0, 2), original.allocations)
  strictEqual(rows[2].plan_id, undefined)
  strictEqual(rows[2].invoice_id, undefined)
  throws(() => preparePayment(fields, rows, null, original), /第 3 行分配金额/)
  const split = Array.from({ length: 100 }, () => ({ contract_id: 6, amount: 0.1 }))
  strictEqual(allocationTotals(10, split).remaining, 0)
  throws(() => preparePayment(fields, [...split, { contract_id: 6, amount: 0.01 }], null), /超过/)
})

it('sends only changed receipt fields and requires a reason for protected corrections', () => {
  for (const check_status of ['approved', 'exempt', 'pending'] as const) {
    const payment = { ...original, check_status }
    const changed = { ...fields, amount: 11 }
    throws(() => preparePayment(changed, [row], null, payment, '  '), /更正说明/)
    deepStrictEqual(preparePayment(changed, [row], null, payment, ' 金额有误 '), {
      amount: 11, revision: 3, correction_reason: '金额有误', reminder_date: null, allocations: [row]
    })
  }
})

it('does not allow reducing a plan below receipts already linked', () => {
  const plan = { phase_name: '一期', planned_amount: 1, due_date: '2026-10-01' }
  strictEqual(validatePlan(plan, 1), '')
  strictEqual(Boolean(validatePlan(plan, 1.01)), true)
  strictEqual(Boolean(validatePlan({ ...plan, phase_name: ' ' }, 0)), true)
})

it('only offers active invoices and plans for the selected kit and contract', () => {
  const bill = { id: 1, kit_id: 1, contract_id: 4, status: 'sent', invoice_number: 'INV-1' }
  const plan = { id: 3, kit_id: 1, contract_id: 4, phase_name: '首期', planned_amount: 100, received_amount: 0, due_date: '2027-01-01' }
  const choices = allocationOptions(1, 4, [bill, { ...bill, id: 2, kit_id: 2 }, { ...bill, id: 3, contract_id: 5 },
    { ...bill, id: 4, status: 'cancelled' }, { ...bill, id: 5, status: 'draft' }],
    [plan, { ...plan, id: 4, kit_id: 2 }, { ...plan, id: 5, contract_id: 5 }])
  deepStrictEqual(choices, { invoices: [bill], plans: [plan] })
})

it('preserves third-party payer when creating and sends no payer or date for a reminder-only edit', () => {
  const created = preparePayment(fields, [row], null)
  strictEqual(created.payer_customer_id, 9)
  strictEqual(created.payer_name, null)
  const payment = { ...original, allocations: [row] }
  deepStrictEqual(preparePayment(fields, [row], '2027-01-02', payment), {
    revision: 3, allocations: [row], reminder_date: '2027-01-02'
  })
  throws(() => preparePayment(fields, [row], null, { ...payment, revision: 0 }), /版本/)
})
