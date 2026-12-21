import dayjs from 'dayjs'
import type { CheckRow, CheckLink } from '@/api/reconciliation'
import type { Reconciliation } from '@/api/types'
import { cents } from '../payments/receipt'

export const dateText = (date?: string | null, time = false) =>
  date ? dayjs(date).format(time ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD') : '—'

export function contractCustomers(row: CheckRow) {
  const names = new Set<string>()
  for (const link of row.links) {
    if (link.customer_name) names.add(link.customer_name)
  }
  return [...names].join('、')
}

export function checkParty(row: CheckRow) {
  const customers = contractCustomers(row)
  if (!row.payer_name) return customers ? `合同客户：${customers}` : '付款方未登记'
  return customers && customers !== row.payer_name
    ? `付款方：${row.payer_name} · 合同客户：${customers}` : row.payer_name
}

export const legacyStatus: Record<Reconciliation['status'], string> = {
  matched: '已匹配', unmatched: '未匹配', underpaid: '少付', overpaid: '多付', partial: '部分匹配',
}
export const legacyApproval = { pending: '待审批', approved: '已通过', rejected: '已拒绝' }
export const canSubmit = (row: CheckRow) => ['unchecked', 'rejected'].includes(row.check_status)
export const canCorrect = (row: CheckRow) => ['approved', 'exempt'].includes(row.check_status)
export const outstanding = (link: CheckLink) => Math.max(0,
  cents(link.total_amount) - cents(link.received || 0) - cents(link.bad_debt_amount || 0)) / 100
export const selectedTotal = (rows: CheckRow[]) => rows.reduce((sum, row) => sum + cents(row.amount), 0) / 100
export function approvalText(row: CheckRow) {
  if (row.check_status === 'exempt') return '免审批'
  if (row.check_status === 'pending') return '待审批'
  if (row.check_status === 'rejected') return `${row.reviewer || ''}退回`
  if (!row.reviewed_by) return '—'
  return row.submitted_by === row.reviewed_by ? '本人审批' : `${row.reviewer || '指定人员'}审批`
}
