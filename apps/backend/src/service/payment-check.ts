import { EntityManager, IsNull } from 'typeorm';
import { Payment } from '../entity/payment.entity';
import { PaymentCheck } from '../entity/payment-check.entity';
import { receiptId } from '../utils/receipt';

export function lockRows(manager: EntityManager) {
  return manager.connection.options.type === 'sqlite' ? '' : ' FOR UPDATE';
}

// 分配也会递增流水版本，但不撤销核对。以已锁定流水的当前有效记录为准。
export async function revokeCheck(
  manager: EntityManager,
  payment: Payment,
  userId: number,
  reason: string
): Promise<void> {
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) {
    throw new Error('请填写更正说明（最多 500 字）');
  }
  const result = await manager.update(PaymentCheck, {
    kit_id: payment.kit_id,
    payment_id: payment.id,
    status: payment.check_status as PaymentCheck['status'],
    revoked_at: IsNull(),
  }, {
    revoked_by: receiptId(userId), revoked_at: new Date(), revoke_reason: reason.trim(),
  });
  if (result.affected !== 1) throw new Error('核对记录已变更，请刷新后重试');
}
