import { SelectQueryBuilder } from 'typeorm';
import { Invoice } from '../entity/invoice.entity';
import { businessDay } from './contract-lifecycle';

export const issuedInvoice = "invoice.status NOT IN ('cancelled', 'draft')";
export const completedReceipt =
  "payment.kit_id = invoice.kit_id AND payment.status = 'completed'";

export function cents(amount: number | string): number {
  return Math.round(Number(amount || 0) * 100);
}

export async function invoiceSummary(query: SelectQueryBuilder<Invoice>) {
  const rows = await query
    .leftJoin('invoice.payments', 'payment', completedReceipt)
    .select('invoice.total_amount', 'gross')
    .addSelect('invoice.bad_debt_amount', 'badDebt')
    .addSelect('invoice.due_date', 'due')
    .addSelect('invoice.status', 'status')
    .addSelect('SUM(payment.amount)', 'received')
    .groupBy('invoice.id')
    .getRawMany();
  const today = businessDay();
  let total = 0,
    paid = 0,
    unpaid = 0,
    overpaid = 0,
    overdue = 0;
  let paidCount = 0,
    overdueCount = 0;
  for (const row of rows) {
    const gross = cents(row.gross);
    const received = cents(row.received);
    const outstanding = Math.max(0, gross - received - cents(row.badDebt));
    total += gross;
    paid += received;
    unpaid += outstanding;
    overpaid += Math.max(0, received - gross);
    if (received >= gross) paidCount++;
    const due =
      row.due instanceof Date ? businessDay(row.due) : row.due?.slice(0, 10);
    if (outstanding && (due ? due < today : row.status === 'overdue')) {
      overdue += outstanding;
      overdueCount++;
    }
  }
  return {
    totalCount: rows.length,
    totalAmount: total / 100,
    paidCount,
    paidAmount: paid / 100,
    unpaidAmount: unpaid / 100,
    overpaidAmount: overpaid / 100,
    overdueCount,
    overdueAmount: overdue / 100,
  };
}
