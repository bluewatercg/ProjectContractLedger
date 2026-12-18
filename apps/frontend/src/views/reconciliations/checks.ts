import dayjs from 'dayjs'
import type { CheckRow, CheckLink } from '@/api/reconciliation'
import type { Reconciliation } from '@/api/types'
import { cents } from '../payments/receipt'

export const dateText = (date?: string | null, time = false) =>
  date ? dayjs(date).format(time ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD') : '—'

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
