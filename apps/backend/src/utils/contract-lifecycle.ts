import { Contract } from '../entity/contract.entity';

export function businessDay(date = new Date()): string {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

export function lifecycleSql(alias: string): string {
  return `CASE
    WHEN ${alias}.status = 'completed' AND DATE(${alias}.end_date) > :today THEN 'conflict'
    WHEN ${alias}.status <> 'active' THEN ${alias}.status
    WHEN DATE(${alias}.start_date) > :today THEN 'pending'
    WHEN DATE(${alias}.end_date) < :today THEN 'expired'
    ELSE 'active' END`;
}

export function lifecycleStatus(
  contract: Pick<Contract, 'status' | 'start_date' | 'end_date'>,
  today = businessDay()
): string {
  const start =
    contract.start_date && contract.start_date.toISOString().slice(0, 10);
  const end = contract.end_date && contract.end_date.toISOString().slice(0, 10);
  if (contract.status === 'completed' && end && end > today) return 'conflict';
  if (contract.status !== 'active') return contract.status;
  if (start && start > today) return 'pending';
  if (end && end < today) return 'expired';
  return 'active';
}
