import type { Contract, Customer } from '@/api/types'

export function contractLabel(contract?: Pick<Contract, 'title' | 'contract_number'> | null) {
  return [contract?.title?.trim(), contract?.contract_number?.trim()].filter(Boolean).join(' · ') || '合同信息不可用'
}

export function matchesRecord(
  record: { id: number; kit_id?: number } | null | undefined,
  id: number,
  kitId: number | null | undefined
) {
  return !!record && record.id === id && (record.kit_id == null || record.kit_id === kitId)
}

export function customerName(contract: Contract, customer: Customer | null | undefined = contract.customer) {
  return matchesRecord(customer, contract.customer_id, contract.kit_id) ? customer?.name?.trim() : undefined
}
