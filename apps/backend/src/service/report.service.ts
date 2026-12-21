import { Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { Contract } from '../entity/contract.entity';
import { Invoice } from '../entity/invoice.entity';
import { Payment } from '../entity/payment.entity';
import { businessDay, lifecycleSql } from '../utils/contract-lifecycle';
import { cents, invoiceSummary, issuedInvoice } from '../utils/invoice-summary';
import { ContractReportData, InvoiceReportData, ReportQueryParams } from '../interface';

export class ReportInputError extends Error {}

export function validateReport({ kitId, startDate, endDate, groupBy }: ReportQueryParams) {
  if (!Number.isSafeInteger(kitId) || kitId <= 0) throw new ReportInputError('请选择单个套账');
  if (groupBy !== undefined && !['day', 'month', 'quarter', 'year'].includes(groupBy))
    throw new ReportInputError('无效的时间维度');
  for (const date of [startDate, endDate]) {
    if (date != null && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date))
      throw new ReportInputError('日期格式错误');
  }
  if (startDate && endDate && startDate > endDate) throw new ReportInputError('开始日期不能晚于结束日期');
}

export const checkLabels = { checked: '已核对', pending: '待审批', unchecked: '待核对' };
export function checkGroup(status: string): keyof typeof checkLabels {
  if (status === 'approved' || status === 'exempt') return 'checked';
  return status === 'pending' ? 'pending' : 'unchecked';
}
const ratio = (part: number, total: number) => total ? part * 100 / total : 0;
const dateText = (date: Date) => date.toISOString().slice(0, 10);
function periodOf(date: string, groupBy: string) {
  if (!date) return '';
  if (groupBy === 'day') return date;
  if (groupBy === 'year') return date.slice(0, 4);
  if (groupBy === 'quarter') return `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
  return date.slice(0, 7);
}
function periodRange(period: string, { startDate, endDate }: ReportQueryParams) {
  if (!period) return '日期未登记';
  if (period.length === 10) return period;
  const quarter = period.includes('Q');
  const month = quarter ? (Number(period.slice(-1)) - 1) * 3 : Number(period.slice(5) || 1) - 1;
  const year = Number(period.slice(0, 4));
  const start = dateText(new Date(Date.UTC(year, month, 1)));
  const end = dateText(new Date(Date.UTC(year, month + (quarter ? 3 : period.length === 4 ? 12 : 1), 0)));
  return `${startDate > start ? startDate : start} 至 ${endDate < end ? endDate : end}`;
}

interface Daily {
  date: string | Date;
  category: string;
  count: string;
  amount: string;
  checkStatus?: string;
  allocated?: string;
  uninvoiced?: string;
}
function aggregate(rows: Daily[], params: ReportQueryParams, labels: Record<string, string>, checks = false) {
  const emptyPeriod = () => ({ count: 0, amount: 0, checkedCount: 0, pendingCount: 0, uncheckedCount: 0 });
  const periods = new Map<string, ReturnType<typeof emptyPeriod>>();
  const { startDate, endDate, groupBy = 'month' } = params;
  if (groupBy === 'month' && startDate?.endsWith('-01-01') && endDate === `${startDate.slice(0, 4)}-12-31`) {
    for (let month = 1; month <= 12; month++) {
      periods.set(`${startDate.slice(0, 4)}-${String(month).padStart(2, '0')}`, emptyPeriod());
    }
  }
  const groups = new Map<string, { count: number; amount: number }>();
  let totalCount = 0, total = 0, allocated = 0, uninvoiced = 0;
  for (const row of rows) {
    const date = row.date instanceof Date ? businessDay(row.date) : row.date;
    const period = periodOf(date, groupBy);
    const item = periods.get(period) || emptyPeriod();
    const category = checks ? checkGroup(row.checkStatus) : row.category;
    const group = groups.get(category) || { count: 0, amount: 0 };
    const count = Number(row.count), amount = cents(row.amount);
    item.count += count;
    item.amount += amount;
    if (checks) item[`${checkGroup(row.checkStatus)}Count` as const] += count;
    periods.set(period, item);
    group.count += count;
    group.amount += amount;
    groups.set(category, group);
    totalCount += count;
    total += amount;
    allocated += cents(row.allocated);
    uninvoiced += cents(row.uninvoiced);
  }
  const trend = Array.from(periods, ([period, item]) => ({
    period, periodLabel: period || '日期未登记', dateRange: periodRange(period, params), count: item.count,
    amount: checks ? undefined : item.amount / 100,
    percentage: checks ? ratio(item.checkedCount, item.count) : ratio(item.amount, total),
    ...(checks && { checkedCount: item.checkedCount, pendingCount: item.pendingCount, uncheckedCount: item.uncheckedCount }),
  }));
  const statusDistribution = Array.from(groups, ([status, item]) => ({
    status, statusLabel: labels[status] || status, count: item.count, amount: item.amount / 100, percentage: ratio(item.count, totalCount),
  }));
  const count = (key: string) => groups.get(key)?.count || 0;
  return { totalCount, totalAmount: total / 100, averageAmount: totalCount ? total / 100 / totalCount : 0, count,
    allocatedAmount: allocated / 100, uninvoicedAmount: uninvoiced / 100, unallocatedAmount: (total - allocated) / 100,
    trend, statusDistribution };
}

function daily<T>(query: SelectQueryBuilder<T>, params: ReportQueryParams, alias: string, date: string, category: string, amount: string) {
  query.andWhere(`${alias}.kit_id = :kitId`, { kitId: params.kitId });
  if (params.startDate) query.andWhere(`${date} >= :startDate`, { startDate: params.startDate });
  if (params.endDate) query.andWhere(`${date} < :endExclusive`, { endExclusive: dateText(new Date(Date.parse(params.endDate) + 86400000)) });
  return query.clone().select(`DATE(${date})`, 'date').addSelect(category, 'category')
    .addSelect('COUNT(*)', 'count').addSelect(`SUM(${amount})`, 'amount')
    .groupBy(`DATE(${date})`).addGroupBy(category).orderBy('date', 'ASC');
}

@Provide()
export class ReportService {
  @InjectEntityModel(Contract)
  contractRepository: Repository<Contract>;
  @InjectEntityModel(Invoice)
  invoiceRepository: Repository<Invoice>;
  @InjectEntityModel(Payment)
  paymentRepository: Repository<Payment>;

  private contractCache = new Map<string, { expires: number; data: ContractReportData }>();

  clearCache() {
    this.contractCache.clear();
  }

  async getContractReport(params: ReportQueryParams): Promise<ContractReportData> {
    validateReport(params);
    const today = businessDay();
    const key = today + JSON.stringify(params);
    const cached = this.contractCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.data;
    const query = this.contractRepository.createQueryBuilder('contract')
      .where("contract.status NOT IN ('draft','cancelled')").setParameter('today', today);
    if (params.customerId) query.andWhere('contract.customer_id = :customerId', { customerId: params.customerId });
    if (params.status) query.andWhere(`(${lifecycleSql('contract')}) = :status`, { status: params.status });
    const rows = await daily(query, params, 'contract', 'contract.start_date', lifecycleSql('contract'), 'contract.total_amount').getRawMany<Daily>();
    const { totalCount, totalAmount, averageAmount, count, trend, statusDistribution } = aggregate(rows, params, {
      active: '履约中', pending: '待生效', expired: '已到期', conflict: '状态冲突', expired_non_renewed: '到期未续签', completed: '已完成',
    });
    const data = { summary: { totalCount, totalAmount, averageAmount, activeCount: count('active'), completedCount: count('completed') }, trend, statusDistribution };
    if (this.contractCache.size >= 100) this.clearCache();
    this.contractCache.set(key, { expires: Date.now() + 300000, data });
    return data;
  }

  async getInvoiceReport(params: ReportQueryParams): Promise<InvoiceReportData> {
    validateReport(params);
    const query = this.invoiceRepository.createQueryBuilder('invoice').where(issuedInvoice);
    if (params.status) query.andWhere('invoice.status = :status', { status: params.status });
    const totals = daily(query, params, 'invoice', 'invoice.issue_date', 'invoice.status', 'invoice.total_amount');
    const [summary, rows] = await Promise.all([invoiceSummary(query), totals.getRawMany<Daily>()]);
    const { trend, statusDistribution } = aggregate(rows, params, { sent: '已开票', bad_debt: '坏账', paid: '已结清', overdue: '逾期' });
    return { summary, trend, statusDistribution };
  }

  private async receipts(params: ReportQueryParams, checksOnly = false) {
    validateReport(params);
    const base = this.paymentRepository.createQueryBuilder('payment')
      .leftJoin('payment.invoice', 'legacy', 'legacy.kit_id = payment.kit_id')
      .where("payment.status = 'completed'")
      .andWhere("(payment.invoice_id IS NULL OR legacy.status <> 'cancelled')");
    const query = daily(base, params, 'payment', 'payment.payment_date', 'payment.payment_method', 'payment.amount')
      .addSelect('payment.check_status', 'checkStatus').addGroupBy('payment.check_status');
    if (!checksOnly) {
      const allocations = `FROM payment_allocations a WHERE a.kit_id = payment.kit_id AND a.payment_id = payment.id`;
      query.addSelect(`SUM((SELECT SUM(a.amount) ${allocations}))`, 'allocated')
        .addSelect(`SUM((SELECT SUM(a.amount) ${allocations} AND a.invoice_id IS NULL))`, 'uninvoiced');
    }
    return query.getRawMany<Daily>();
  }

  private payments(rows: Daily[], params: ReportQueryParams) {
    const { totalCount, totalAmount, averageAmount, allocatedAmount, uninvoicedAmount, unallocatedAmount, trend, statusDistribution } = aggregate(rows, params, {
      bank_transfer: '银行转账', cash: '现金', check: '支票', credit_card: '信用卡', online_payment: '在线支付', other: '其他',
    });
    return { summary: { totalCount, totalAmount, completedCount: totalCount, completedAmount: totalAmount,
      averageAmount, allocatedAmount, uninvoicedAmount, unallocatedAmount }, trend,
      methodDistribution: statusDistribution.map(({ status, statusLabel, ...rest }) => ({ method: status, methodLabel: statusLabel, ...rest })) };
  }

  private progress(rows: Daily[], params: ReportQueryParams) {
    const { totalCount, count, trend, statusDistribution } = aggregate(rows, params, checkLabels, true);
    return { summary: { totalCount, checkedCount: count('checked'), pendingCount: count('pending'), uncheckedCount: count('unchecked') }, trend, statusDistribution };
  }

  async getPaymentReport(params: ReportQueryParams) {
    return this.payments(await this.receipts(params), params);
  }

  async getReconciliationReport(params: ReportQueryParams) {
    return this.progress(await this.receipts(params, true), params);
  }

  async getFinancialSummary(params: ReportQueryParams) {
    validateReport(params);
    const [contracts, invoices, rows] = await Promise.all([this.getContractReport(params), this.getInvoiceReport(params), this.receipts(params)]);
    const payments = this.payments(rows, params), reconciliations = this.progress(rows, params);
    const periods = new Map<string, {
      period: string; periodLabel: string; contractAmount: number; invoiceAmount: number; paymentAmount: number;
    }>();
    for (const [key, series] of [
      ['contractAmount', contracts.trend], ['invoiceAmount', invoices.trend], ['paymentAmount', payments.trend],
    ] as const) {
      for (const { period, periodLabel, amount } of series) {
        let row = periods.get(period);
        if (!row) {
          row = { period, periodLabel, contractAmount: 0, invoiceAmount: 0, paymentAmount: 0 };
          periods.set(period, row);
        }
        row[key] = amount;
      }
    }
    const trend = Array.from(periods.values()).sort((a, b) => a.period.localeCompare(b.period));
    return { contracts, invoices, payments, reconciliations, trend, financialHealth: {
      activeRate: ratio(contracts.summary.activeCount, contracts.summary.totalCount),
      collectionEfficiency: ratio(cents(invoices.summary.paidAmount) - cents(invoices.summary.overpaidAmount), cents(invoices.summary.totalAmount)),
      allocationRate: ratio(payments.summary.allocatedAmount, payments.summary.totalAmount),
      checkedRate: ratio(reconciliations.summary.checkedCount, reconciliations.summary.totalCount),
    } };
  }
}
