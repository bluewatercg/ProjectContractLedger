import { Repository } from 'typeorm';
import { Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Contract } from '../entity/contract.entity';
import { businessDay } from '../utils/contract-lifecycle';
import { cents } from '../utils/invoice-summary';

interface Filters {
  kind: string;
  startDate?: string;
  endDate?: string;
  customer?: string;
  contract?: string;
  owner?: string;
  category?: string;
}
type Row = Record<string, string | number | null>;
const dates: Record<string, string> = {
  ledger: 'c.start_date',
  renewals: 'c.end_date',
  aging: 'i.issue_date',
  followup: 'i.issue_date',
  receipts: 'p.payment_date',
  plans: 'a.planned_invoice_date',
};
const labels: Record<string, string> = {
  active: '执行中',
  draft: '草稿',
  completed: '已完成',
  expired_non_renewed: '到期不续签',
  cancelled: '已取消',
  pending: '待开票',
  partial_invoiced: '部分开票',
  invoiced: '已开票',
  bad_debt: '坏账',
  bank_transfer: '银行转账',
  check: '支票',
  cash: '现金',
  credit_card: '信用卡',
  other: '其他',
};
const day = (x: string | Date) =>
  x instanceof Date ? businessDay(x) : x?.slice(0, 10) || null;
const days = (end: string, start: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 86400000);
function bucket(late: number | null) {
  if (late === null) return '到期日未知';
  if (late <= 0) return '未逾期';
  return late <= 30
    ? '1–30 天'
    : late <= 60
    ? '31–60 天'
    : late <= 90
    ? '61–90 天'
    : '90 天以上';
}

export class OperationsInputError extends Error {}

@Provide()
export class OperationsReportService {
  @InjectEntityModel(Contract)
  contractRepository: Repository<Contract>;

  async report(
    kitId: number,
    filters: Filters
  ): Promise<{ today: string; rows: Row[] }> {
    const { kind, startDate, endDate } = filters;
    if (!Number.isSafeInteger(kitId) || kitId <= 0)
      throw new OperationsInputError('请选择单个套账');
    if (
      typeof kind !== 'string' ||
      !Object.prototype.hasOwnProperty.call(dates, kind)
    )
      throw new OperationsInputError('无效的报表类型');
    for (const date of [startDate, endDate]) {
      if (
        date &&
        (typeof date !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date)
      )
        throw new OperationsInputError('日期格式错误');
    }
    if (startDate && endDate && startDate > endDate)
      throw new OperationsInputError('开始日期不能晚于结束日期');
    const today = businessDay();
    const where = ['c.kit_id = ?'];
    const values: (number | string)[] = [kitId];
    if (startDate) {
      where.push(`DATE(${dates[kind]}) >= ?`);
      values.push(startDate);
    }
    if (endDate) {
      where.push(`DATE(${dates[kind]}) <= ?`);
      values.push(endDate);
    }
    for (const [term, fields] of [
      [filters.customer, ['u.name']],
      [filters.owner, ['c.project_owner']],
      [filters.contract, ['c.contract_number', 'c.title']],
      [filters.category, ['b.name']],
    ] as const) {
      if (!term) continue;
      if (typeof term !== 'string' || term.length > 255)
        throw new OperationsInputError('筛选条件格式错误');
      where.push(
        `(${fields
          .map(field => `INSTR(LOWER(${field}),LOWER(?)) > 0`)
          .join(' OR ')})`
      );
      fields.forEach(() => values.push(term.trim()));
    }
    let select = `c.id contractId,c.contract_number contractNumber,c.title,c.project_owner owner,u.name customer,b.name category,c.customer_id customerId,c.total_amount contractAmount,c.status contractStatus,c.start_date startDate,c.end_date endDate`;
    let from = `contracts c LEFT JOIN customers u ON u.id=c.customer_id AND u.kit_id=c.kit_id LEFT JOIN business_categories b ON b.id=c.business_category_id AND b.kit_id=c.kit_id`;
    if (kind === 'plans') {
      select += `,a.phase_name phase,a.planned_invoice_date plannedDate,a.planned_amount planned,a.actual_invoiced_amount billed,a.status planStatus`;
      from += ` JOIN contract_invoice_plan a ON a.contract_id=c.id AND a.kit_id=c.kit_id AND a.status <> 'cancelled'`;
    } else if (kind === 'renewals') {
      where.push("c.is_renewable=1 AND c.status NOT IN ('draft','cancelled')");
      select += `,c.renewal_confirmed_at confirmed,c.non_renewal_decided_at declined,EXISTS(SELECT 1 FROM contracts n WHERE n.kit_id=c.kit_id AND n.previous_contract_id=c.id AND n.status NOT IN ('draft','cancelled')) successor`;
    } else {
      select += `,i.id invoiceId,i.invoice_number invoiceNumber,i.total_amount gross,i.bad_debt_amount badDebt,i.issue_date issueDate,i.due_date dueDate,i.status invoiceStatus`;
      from += ` ${
        kind === 'ledger' ? 'LEFT' : ''
      } JOIN invoices i ON i.contract_id=c.id AND i.kit_id=c.kit_id AND i.status NOT IN ('draft','cancelled')`;
      if (kind === 'receipts') {
        select += `,p.id paymentId,p.amount paid,p.payment_date paidDate,p.payment_method method,p.reference_number refNo,r.id payerId,r.name payer`;
        from += ` JOIN payments p ON p.invoice_id=i.id AND p.kit_id=i.kit_id AND p.status='completed' LEFT JOIN customers r ON r.id=p.payer_customer_id AND r.kit_id=p.kit_id`;
      } else {
        select += `,(SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id=i.id AND p.kit_id=i.kit_id AND p.status='completed') paid`;
      }
    }
    const records = await this.contractRepository.query(
      `SELECT ${select} FROM ${from} WHERE ${where.join(' AND ')} ORDER BY ${
        dates[kind]
      } DESC,c.id DESC`,
      values
    );
    const rows: Row[] = [];
    const ledger = new Map<
      number,
      Row & {
        billed: number;
        received: number;
        outstanding: number;
        overdue: number;
        badDebt: number;
        overpaid: number;
        unbilled: number;
      }
    >();
    const followup = new Map<
      string,
      Row & {
        count: number;
        outstanding: number;
        overdue: number;
        oldestDue: string | null;
      }
    >();
    for (const record of records) {
      const {
        contractId,
        contractNumber,
        title,
        customer,
        owner,
        category,
        invoiceId,
        invoiceNumber,
      } = record;
      const common = {
        contractId,
        contractNumber,
        title,
        customer,
        owner,
        category,
      };
      const amount = cents(record.contractAmount);
      const end = day(record.endDate);
      const status = labels[record.contractStatus] || record.contractStatus;
      if (kind === 'renewals') {
        const decision = record.successor
          ? '已有后续合同'
          : record.declined || record.contractStatus === 'expired_non_renewed'
          ? '不续签'
          : record.confirmed
          ? '已确认续签'
          : '待跟进';
        rows.push({
          ...common,
          end,
          amount,
          status,
          daysLeft: end ? days(end, today) : null,
          decision,
        });
        continue;
      }
      if (kind === 'plans') {
        const planned = cents(record.planned),
          billed = cents(record.billed);
        rows.push({
          ...common,
          phase: record.phase,
          plannedDate: day(record.plannedDate),
          planned,
          billed,
          unbilled: Math.max(0, planned - billed),
          status: labels[record.planStatus],
        });
        continue;
      }
      const received = cents(record.paid);
      if (kind === 'receipts') {
        const paidDate = day(record.paidDate),
          reference = record.refNo?.trim();
        const bankGroup =
          record.method === 'bank_transfer' &&
          record.payerId &&
          paidDate &&
          reference
            ? JSON.stringify([paidDate, record.payerId, reference])
            : null;
        rows.push({
          ...common,
          invoiceId,
          invoiceNumber,
          paymentId: record.paymentId,
          payer: record.payer,
          method: labels[record.method],
          reference,
          paidDate,
          received,
          bankGroup,
        });
        continue;
      }
      const billed = cents(record.gross),
        badDebt = cents(record.badDebt);
      const outstanding = Math.max(0, billed - received - badDebt);
      const due = day(record.dueDate);
      const late = due ? days(today, due) : null;
      const overdue = (due ? late > 0 : record.invoiceStatus === 'overdue')
        ? outstanding
        : 0;
      if (kind === 'ledger') {
        let entry = ledger.get(contractId);
        if (!entry) {
          entry = {
            ...common,
            amount,
            start: day(record.startDate),
            end,
            status,
            billed: 0,
            unbilled: amount,
            received: 0,
            badDebt: 0,
            outstanding: 0,
            overdue: 0,
            overpaid: 0,
          };
          ledger.set(contractId, entry);
          rows.push(entry);
        }
        entry.billed += billed;
        entry.received += received;
        entry.outstanding += outstanding;
        entry.badDebt += badDebt;
        entry.overdue += overdue;
        entry.overpaid += Math.max(0, received - billed);
        entry.unbilled = Math.max(0, amount - entry.billed);
      } else if (outstanding && kind === 'aging') {
        rows.push({
          ...common,
          invoiceId,
          invoiceNumber,
          issue: day(record.issueDate),
          due,
          billed,
          received,
          badDebt,
          outstanding,
          daysLate: late === null ? null : Math.max(0, late),
          bucket: bucket(late),
        });
      } else if (outstanding) {
        const key = JSON.stringify([record.customerId, owner]);
        let group = followup.get(key);
        if (!group) {
          group = {
            customer,
            owner,
            count: 0,
            outstanding: 0,
            overdue: 0,
            oldestDue: null,
          };
          followup.set(key, group);
          rows.push(group);
        }
        group.count++;
        group.outstanding += outstanding;
        group.overdue += overdue;
        if (due && (!group.oldestDue || due < group.oldestDue))
          group.oldestDue = due;
      }
    }
    return { today, rows };
  }
}
