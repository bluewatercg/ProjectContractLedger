import { Repository } from 'typeorm';
import { Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Contract } from '../entity/contract.entity';
import { businessDay } from '../utils/contract-lifecycle';
import { checkGroup, checkLabels, ReportInputError, validateReport } from './report.service';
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
function bucket(late: number) {
  if (late <= 0) return 'notDue';
  if (late <= 30) return 'days1To30';
  if (late <= 60) return 'days31To60';
  return late <= 90 ? 'days61To90' : 'over90';
}

@Provide()
export class OperationsReportService {
  @InjectEntityModel(Contract)
  contractRepository: Repository<Contract>;

  async report(
    kitId: number,
    filters: Filters
  ): Promise<{ today: string; rows: Row[] }> {
    const { kind, startDate, endDate } = filters;
    validateReport({ kitId, startDate, endDate });
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(dates, kind))
      throw new ReportInputError('无效的报表类型');
    const today = businessDay();
    const where = [kind === 'receipts'
      ? "p.kit_id = ? AND p.status='completed' AND (p.invoice_id IS NULL OR EXISTS (SELECT 1 FROM invoices legacy WHERE legacy.id=p.invoice_id AND legacy.kit_id=p.kit_id AND legacy.status<>'cancelled'))"
      : 'c.kit_id = ?'];
    const filtersWhere: string[] = [];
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
        throw new ReportInputError('筛选条件格式错误');
      filtersWhere.push(
        `(${fields
          .map(field => `INSTR(LOWER(${field}),LOWER(?)) > 0`)
          .join(' OR ')})`
      );
      fields.forEach(() => values.push(term.trim()));
    }
    const customers = ` LEFT JOIN customers u ON u.id=c.customer_id AND u.kit_id=c.kit_id LEFT JOIN business_categories b ON b.id=c.business_category_id AND b.kit_id=c.kit_id`;
    if (kind === 'receipts') {
      if (filtersWhere.length) where.push(`EXISTS (SELECT 1 FROM payment_allocations f
        JOIN contracts c ON c.id=f.contract_id AND c.kit_id=f.kit_id ${customers}
        WHERE f.payment_id=p.id AND f.kit_id=p.kit_id AND ${filtersWhere.join(' AND ')})`);
      const records = await this.contractRepository.query(`SELECT p.id paymentId,p.amount paid,p.payment_date paidDate,
        p.payment_method method,p.reference_number refNo,p.check_status checkStatus,COALESCE(NULLIF(TRIM(p.payer_name),''),r.name) payer,
        a.amount allocated,c.id contractId,c.contract_number contractNumber,c.title,u.name customer,
        i.id invoiceId,i.invoice_number invoiceNumber
        FROM payments p LEFT JOIN customers r ON r.id=p.payer_customer_id AND r.kit_id=p.kit_id
        LEFT JOIN payment_allocations a ON a.payment_id=p.id AND a.kit_id=p.kit_id
        LEFT JOIN contracts c ON c.id=a.contract_id AND c.kit_id=p.kit_id
        LEFT JOIN customers u ON u.id=c.customer_id AND u.kit_id=c.kit_id
        LEFT JOIN invoices i ON i.id=a.invoice_id AND i.contract_id=c.id AND i.kit_id=p.kit_id
        WHERE ${where.join(' AND ')} ORDER BY p.payment_date DESC,p.id DESC,c.id,i.id`, values);
      const rows: Row[] = [];
      const contracts = new Map<number, { contractNumber: string; title: string; customer: string | null }>();
      const invoices = new Map<number, string>();
      let row: Row;
      const finish = () => {
        if (!row) return;
        const linked = Array.from(contracts.values());
        row.contractNumber = linked.map(c => c.contractNumber).join('、');
        row.title = linked.map(c => c.title).join('、');
        row.customer = Array.from(new Set(linked.map(c => c.customer).filter(Boolean))).join('、');
        row.invoiceNumber = Array.from(invoices.values()).join('、');
        if (contracts.size === 1) row.contractId = contracts.keys().next().value;
        if (invoices.size === 1) row.invoiceId = invoices.keys().next().value;
        rows.push(row);
        contracts.clear();
        invoices.clear();
      };
      for (const item of records) {
        if (row?.paymentId !== item.paymentId) {
          finish();
          row = { paymentId: item.paymentId, payer: item.payer, reference: item.refNo, method: labels[item.method] || item.method,
            paidDate: day(item.paidDate), received: cents(item.paid), unallocated: cents(item.paid), status: checkLabels[checkGroup(item.checkStatus)] };
        }
        if (item.contractId) contracts.set(item.contractId, item);
        if (item.invoiceId) invoices.set(item.invoiceId, item.invoiceNumber);
        row.unallocated = Number(row.unallocated) - cents(item.allocated);
      }
      finish();
      return { today, rows };
    }
    where.push(...filtersWhere);
    let select = `c.id contractId,c.contract_number contractNumber,c.title,c.project_owner owner,u.name customer,b.name category,c.customer_id customerId,c.total_amount contractAmount,c.status contractStatus,c.start_date startDate,c.end_date endDate`;
    let from = `contracts c${customers}`;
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
      const paid = `SELECT SUM(pa.amount) FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id AND p.kit_id=pa.kit_id AND p.status='completed' WHERE pa.kit_id=c.kit_id AND pa.contract_id=c.id`;
      select += `,(${paid} AND pa.invoice_id=i.id) paid`;
      if (kind === 'ledger') {
        where.push("c.status NOT IN ('draft','cancelled')");
        select += `,(${paid} AND pa.invoice_id IS NULL) withoutInvoice`;
      }
    }
    const records = await this.contractRepository.query(
      `SELECT ${select} FROM ${from} WHERE ${where.join(' AND ')} ORDER BY ${
        dates[kind]
      } ${kind === 'renewals' ? 'ASC' : 'DESC'},c.id DESC`,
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
    const aging = new Map<number, Row>();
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
      const start = day(record.startDate);
      const status = record.contractStatus === 'active' && start && start > today ? '待生效'
        : record.contractStatus === 'active' && end && end < today ? '已到期'
        : record.contractStatus === 'completed' && end && end > today ? '状态冲突'
        : labels[record.contractStatus] || record.contractStatus;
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
            start,
            end,
            status,
            billed: 0,
            unbilled: amount,
            received: cents(record.withoutInvoice),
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
        let entry = aging.get(record.customerId);
        if (!entry) {
          entry = { customer, count: 0, outstanding: 0, notDue: 0, days1To30: 0, days31To60: 0, days61To90: 0, over90: 0 };
          aging.set(record.customerId, entry);
          rows.push(entry);
        }
        const field = bucket(late ?? 0);
        entry[field] = Number(entry[field]) + outstanding;
        entry.count = Number(entry.count) + 1;
        entry.outstanding = Number(entry.outstanding) + outstanding;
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
