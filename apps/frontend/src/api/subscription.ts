import { apiClient } from './config'
import type {
  ApiResponse, Subscription as BaseSubscription, CreateSubscriptionDto as BaseCreate,
  SubscriptionType, PaginationQuery, PaginationResult, SubscriptionRenewalAttachment,
  SubscriptionRenewalRecord as BaseRenewal
} from './types'

type WithReminder<T> = Omit<T, 'reminder_mode'> & {
  reminder_mode: 'none' | 'once' | 'daily'
  remind_days_after: number
}
export type Subscription = WithReminder<BaseSubscription>
export type CreateSubscriptionDto = WithReminder<BaseCreate>
export type UpdateSubscriptionDto = Partial<CreateSubscriptionDto> & { previous_expiry_date?: string | null }
export type SubscriptionRenewalRecord = WithReminder<BaseRenewal> & {
  previous_expiry_date: string | null
  new_expiry_date: string | null
  renewal_period_value: number | null
  renewal_period_unit: Subscription['renewal_period_unit'] | null
}
export type RenewalInput = Partial<Pick<SubscriptionRenewalRecord,
  'previous_expiry_date' | 'new_expiry_date' | 'renewal_period_value' | 'renewal_period_unit' |
  'renewal_date' | 'next_reminder_date' | 'remind_days_before' | 'remind_days_after' |
  'reminder_mode' | 'fee' | 'renewal_method' | 'remarks' | 'status'>>

export const subscriptionApi = {
  getSubscriptionTypes(): Promise<ApiResponse<SubscriptionType[]>> {
    return apiClient.get('/subscriptions/types').then(res => res.data)
  },

  getSubscriptions(params: PaginationQuery & { 
    search?: string, 
    status?: string,
    typeId?: number
  }): Promise<ApiResponse<PaginationResult<Subscription>>> {
    return apiClient.get('/subscriptions', { params }).then(res => res.data)
  },

  getSubscription(id: number): Promise<ApiResponse<Subscription>> {
    return apiClient.get(`/subscriptions/${id}`).then(res => res.data)
  },

  createSubscription(data: CreateSubscriptionDto): Promise<ApiResponse<Subscription>> {
    return apiClient.post('/subscriptions', data).then(res => res.data)
  },

  updateSubscription(id: number, data: UpdateSubscriptionDto): Promise<ApiResponse<Subscription>> {
    return apiClient.put(`/subscriptions/${id}`, data).then(res => res.data)
  },

  disableSubscription(id: number): Promise<ApiResponse> {
    return apiClient.put(`/subscriptions/${id}/disable`).then(res => res.data)
  },

  enableSubscription(id: number): Promise<ApiResponse> {
    return apiClient.put(`/subscriptions/${id}/enable`).then(res => res.data)
  },

  getRenewalRecords(id: number): Promise<ApiResponse<SubscriptionRenewalRecord[]>> {
    return apiClient.get(`/subscriptions/${id}/renewal-records`).then(res => res.data)
  },

  getRenewalRecord(recordId: number): Promise<ApiResponse<SubscriptionRenewalRecord>> {
    return apiClient.get(`/subscriptions/renewal-records/${recordId}`).then(res => res.data)
  },

  createRenewalRecord(id: number, data: RenewalInput): Promise<ApiResponse<SubscriptionRenewalRecord>> {
    return apiClient.post(`/subscriptions/${id}/renewal-records`, data).then(res => res.data)
  },

  updateRenewalRecord(recordId: number, data: RenewalInput): Promise<ApiResponse<SubscriptionRenewalRecord>> {
    return apiClient.put(`/subscriptions/renewal-records/${recordId}`, data).then(res => res.data)
  },

  deleteRenewalRecord(recordId: number): Promise<ApiResponse> {
    return apiClient.delete(`/subscriptions/renewal-records/${recordId}`).then(res => res.data)
  },

  getRenewalLogs(id: number): Promise<ApiResponse<SubscriptionRenewalRecord[]>> {
    return apiClient.get(`/subscriptions/${id}/renewal-records`).then(res => res.data)
  },

  deleteRenewalLog(id: number, renewalLogId: number): Promise<ApiResponse> {
    return apiClient.delete(`/subscriptions/${id}/renewal-logs/${renewalLogId}`).then(res => res.data)
  },

  renewSubscription(id: number, data: RenewalInput): Promise<ApiResponse<Subscription>> {
    return apiClient.post(`/subscriptions/${id}/renew`, data).then(res => res.data)
  },

  getRenewalRecordAttachments(recordId: number): Promise<ApiResponse<SubscriptionRenewalAttachment[]>> {
    return apiClient.get(`/subscriptions/renewal-records/${recordId}/attachments`).then(res => res.data)
  },

  uploadAttachment(recordId: number, attachmentType: 'contract' | 'invoice', formData: FormData): Promise<ApiResponse<SubscriptionRenewalAttachment>> {
    return apiClient.post(`/subscriptions/renewal-records/${recordId}/attachments`, formData, {
      params: { attachment_type: attachmentType }
    }).then(res => res.data)
  },

  previewAttachment(attachmentId: number): Promise<Blob> {
    return apiClient
      .get(`/subscriptions/attachments/${attachmentId}/preview`, {
        responseType: 'blob',
      })
      .then(res => res.data)
  },

  deleteRenewalAttachment(attachmentId: number): Promise<ApiResponse> {
    return apiClient.delete(`/subscriptions/attachments/${attachmentId}`).then(res => res.data)
  }
}