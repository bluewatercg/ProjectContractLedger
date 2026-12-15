import type { Customer } from '@/api/types'

export const cooperationOptions = {
  active: { label: '履约中', type: 'success', hint: '当前有正在履约的合同' },
  pending: { label: '待生效', type: 'primary', hint: '正式合同尚未到开始日期' },
  expired: { label: '已到期待处理', type: 'warning', hint: '合同已过到期日，仍标记为执行中' },
  conflict: { label: '日期状态冲突', type: 'danger', hint: '请核对合同日期和状态' },
  draft_pending: { label: '有草稿待处理', type: 'warning', hint: '曾有正式合同，目前有草稿待处理' },
  inactive: { label: '历史合作', type: 'info', hint: '有历史合作记录，暂无履约中合同' },
  dormant: { label: '长期未合作', type: 'info', hint: '最后一份正式合同到期已超过一年' },
  none: { label: '未合作', type: 'info', hint: '暂无正式合同，草稿和已取消合同不计入合作' }
} as const

export function cooperation(customer: Customer) {
  return cooperationOptions[customer.cooperation_status ?? (customer.status === 'active' ? 'active' : 'none')]
}
