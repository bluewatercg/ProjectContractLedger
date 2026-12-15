import apiClient from './config'
import type { ApiResponse } from './types'

export type ReportKind = 'ledger' | 'aging' | 'plans' | 'receipts' | 'renewals' | 'followup'
export type Row = Record<string, string | number | null>
export interface Filters {
  startDate?: string
  endDate?: string
  customer?: string
  contract?: string
  owner?: string
  category?: string
}

export const operationsApi = {
  async query(kind: ReportKind, filters: Filters): Promise<ApiResponse<{ today: string; rows: Row[] }>> {
    const response = await apiClient.get('/reports/operations', { params: { kind, ...filters } })
    return response.data
  }
}
