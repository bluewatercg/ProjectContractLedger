import type { TagProps } from 'element-plus'

export const getStatusType = (status: string) => {
  const statusMap: Record<string, TagProps['type']> = {
    draft: 'info',
    active: 'success',
    pending: 'info',
    expired: 'warning',
    conflict: 'danger',
    completed: 'primary',
    cancelled: 'danger',
    expired_non_renewed: 'danger',
  }
  return statusMap[status] || 'info'
}

export const getStatusText = (status: string) => {
  const statusMap: Record<string, string> = {
    draft: '草稿',
    active: '履约中',
    pending: '待生效',
    expired: '已到期',
    conflict: '日期待核对',
    completed: '已完成',
    cancelled: '已取消',
    expired_non_renewed: '已到期-不续签',
  }
  return statusMap[status] || status
}

export const getBillingStatusType = (status: string) => {
  const statusMap: Record<string, TagProps['type']> = {
    pending_invoice: 'warning',
    pending_payment: 'danger',
    partial_invoice: 'info',
    completed: 'success',
  }
  return statusMap[status] || 'info'
}
