import apiClient from './config'
import type { ApiResponse, PaymentPlan } from './types'

type PlanFields = Pick<PaymentPlan, 'phase_name' | 'due_date' | 'planned_amount'>

export const paymentPlanApi = {
  list(contractId: number): Promise<ApiResponse<PaymentPlan[]>> {
    return apiClient.get('/payment-plans', { params: { contractId } }).then(res => res.data)
  },
  create(data: PlanFields & { contract_id: number }): Promise<ApiResponse<PaymentPlan>> {
    return apiClient.post('/payment-plans', data).then(res => res.data)
  },
  update(id: number, data: PlanFields): Promise<ApiResponse<PaymentPlan>> {
    return apiClient.put(`/payment-plans/${id}`, data).then(res => res.data)
  },
  remove(id: number): Promise<ApiResponse<void>> {
    return apiClient.delete(`/payment-plans/${id}`).then(res => res.data)
  }
}
