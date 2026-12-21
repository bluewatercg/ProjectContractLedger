import type { ApiResponse } from './types';
import apiClient from './config';

export interface ReminderItem {
  id: number;
  type: 'contract_renewal' | 'contract_fulfillment' | 'invoice_needed'
    | 'payment_collection' | 'payment_plan' | 'payment_unallocated'
    | 'payment_check' | 'subscription';
  category: 'fulfillment' | 'invoice' | 'payment' | 'unallocated' | 'check' | 'subscription';
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  targetId: number;
  targetType: 'contract' | 'invoice' | 'payment' | 'subscription';
  daysUntilDue?: number;
  amount?: number;
  customerName?: string;
  contractNumber?: string;
  contractTitle?: string;
  receiptContracts?: { customerName: string; contractNumber: string; contractTitle: string }[];
  invoiceNumber?: string;
  dueDate?: string;
  actionUrl?: string;
  occurrence?: string;
  progress?: RenewalCollectionProgress;
}

export interface ReminderSummary {
  total: number;
  high: number;
  medium: number;
  low: number;
  items: ReminderItem[];
  counts: Record<string, number>;
  page: number;
  limit: number;
  totalPages: number;
}

export interface RenewalCollectionProgress {
  receivedCount: number;
  receivedCents: number;
  invoicedCents: number;
  outstandingInvoiceCount: number;
  outstandingCents: number;
  uninvoicedPlanCount: number;
  uninvoicedPlanCents: number;
}

export const reminderApi = {
  previewRenewals() {
    return apiClient.get<ApiResponse<{ date: string; items: ReminderItem[] }>>('/wecom/preview').then(res => res.data);
  },
  getAllReminders(type?: string, page?: number, limit?: number) {
    return apiClient.get<ApiResponse<ReminderSummary>>('/reminders', { params: { type, page, limit } }).then(res => res.data);
  },
  getReminderCount(type?: string) {
    return apiClient.get<ApiResponse<{ count: number; type: string }>>('/reminders/count', { params: { type } }).then(res => res.data);
  },
  markAsHandled(id: number, type: string, occurrence?: string) {
    return apiClient.post<ApiResponse>(`/reminders/${id}/handled`, null, { params: { type, occurrence } }).then(res => res.data);
  },
};
