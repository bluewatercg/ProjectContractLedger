import { PaymentAllocationDto } from '../interface';
import { cents } from './invoice-summary';

export function positiveAmount(value: unknown, label = '支付金额'): number {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
    !/^\d{1,13}(?:\.\d{1,2})?$/.test(String(value)) || Number(value) <= 0) {
    throw new Error(label + '必须大于零且最多保留两位小数');
  }
  return Number(value);
}

export function receiptDate(value: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value) {
    throw new Error('请填写有效日期');
  }
  return value;
}

export function receiptId(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) <= 0) throw new Error('关联编号无效');
  return Number(value);
}

export function allocationRows(input: PaymentAllocationDto[], amount: number) {
  if (!Array.isArray(input)) throw new Error('分配明细格式不正确');
  let remaining = cents(amount);
  return input.map(row => {
    if (!row) throw new Error('分配明细不能为空');
    const part = positiveAmount(row.amount, '分配金额');
    remaining -= cents(part);
    if (remaining < 0) throw new Error('分配合计超过到账金额');
    return {
      contract_id: receiptId(row.contract_id),
      invoice_id: row.invoice_id == null ? null : receiptId(row.invoice_id),
      plan_id: row.plan_id == null ? null : receiptId(row.plan_id),
      amount: part,
    };
  });
}
