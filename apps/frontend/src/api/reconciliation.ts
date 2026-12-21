import apiClient from './config'
import type { ApiResponse, PaymentCheckStatus, Reconciliation } from './types'

export interface CheckStats {
  total: number
  checked: number
  pending: number
  unchecked: number
  thisYear: number
}

export interface InvoiceShare {
  id: number
  payment_date: string
  reference_number?: string
  amount: number
  check_status: PaymentCheckStatus
}

export interface CheckLink {
  contract_id: number
  contract_number: string
  title: string
  business_category_name: string | null
  customer_name: string | null
  invoice_id: number | null
  invoice_number: string | null
  total_amount: number
  bad_debt_amount: number
  amount: number
  received?: number
  checked?: number
  receipts?: InvoiceShare[]
}

export interface CheckRow extends InvoiceShare {
  revision: number
  payment_method: string
  payer_name: string | null
  notes: string | null
  links: CheckLink[]
  check_id: number | null
  submitted_by: number | null
  submitter: string | null
  reviewed_by: number | null
  reviewer: string | null
  check_notes: string | null
  review_notes: string | null
}

export interface CheckPage {
  items: CheckRow[]
  total: number
  requiresApproval: boolean
  canApprove: boolean
  approvers: string[]
}

export interface CheckHistoryItem {
  id: number
  amount: number
  payment_date: string | null
  reference_number: string | null
  status: Exclude<PaymentCheckStatus, 'unchecked'>
  submitted_by: number | null
  submitter: string | null
  submitted_at: string
  notes: string | null
  reviewed_by: number | null
  reviewer: string | null
  reviewed_at: string | null
  review_notes: string | null
  revoked_by: number | null
  revoker: string | null
  revoked_at: string | null
  revoke_reason: string | null
  legacy_reconciliation_id: number | null
}

const base = '/reconciliations'
export const reconciliationApi = {
  listChecks(params: {
    page?: number; pageSize?: number; keyword?: string; status?: string
    approval?: string; method?: string; paymentId?: number
  }): Promise<ApiResponse<CheckPage>> {
    return apiClient.get(`${base}/checks/list`, { params }).then(res => res.data)
  },
  getStats(): Promise<ApiResponse<CheckStats>> {
    return apiClient.get(`${base}/stats/summary`).then(res => res.data)
  },
  getHistory(id: number): Promise<ApiResponse<CheckHistoryItem[]>> {
    return apiClient.get(`${base}/checks/${id}/history`).then(res => res.data)
  },
  submitChecks(items: { paymentId: number; revision: number }[], notes: string): Promise<ApiResponse<{
    count: number; status: 'pending' | 'exempt'
  }>> {
    return apiClient.post(`${base}/checks`, { items, notes }).then(res => res.data)
  },
  reviewCheck(id: number, data: { approved: boolean; revision: number; notes: string }): Promise<ApiResponse<{
    status: 'approved' | 'rejected'
  }>> {
    return apiClient.put(`${base}/checks/${id}/review`, data).then(res => res.data)
  },
  getReconciliations(params: { page: number; pageSize: number }): Promise<ApiResponse<{
    items: Reconciliation[]; total: number
  }>> {
    return apiClient.get(base, { params }).then(res => res.data)
  },
  getReconciliationById(id: number): Promise<ApiResponse<Reconciliation>> {
    return apiClient.get(`${base}/${id}`).then(res => res.data)
  },
}
