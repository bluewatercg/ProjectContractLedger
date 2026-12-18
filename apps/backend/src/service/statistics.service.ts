import { Provide, Inject } from '@midwayjs/core';
import { Invoice } from '../entity/invoice.entity';
import { businessDay } from '../utils/contract-lifecycle';
import {
  cents,
  completedReceipt,
  issuedInvoice,
} from '../utils/invoice-summary';

import { CustomerService } from './customer.service';
import { ContractService } from './contract.service';
import { InvoiceService } from './invoice.service';
import { PaymentService } from './payment.service';
import { ReportService } from './report.service';

const validReceipt = "(payment.invoice_id IS NULL OR EXISTS (SELECT 1 FROM invoices legacy WHERE legacy.id = payment.invoice_id AND legacy.kit_id = payment.kit_id AND legacy.status <> 'cancelled'))";

// 简单的内存缓存接口
interface CacheItem {
  data: any;
  timestamp: number;
  ttl: number;
}

class SimpleCache {
  private cache = new Map<string, CacheItem>();

  set(key: string, data: any, ttlSeconds = 300): void {
    this.cache.set(key, {
      data,
      timestamp: Date.now(),
      ttl: ttlSeconds * 1000,
    });
  }

  get(key: string): any | null {
    const item = this.cache.get(key);
    if (!item) return null;

    const now = Date.now();
    if (now - item.timestamp > item.ttl) {
      this.cache.delete(key);
      return null;
    }

    return item.data;
  }

  clear(): void {
    this.cache.clear();
  }

  delete(key: string): void {
    this.cache.delete(key);
  }
}

@Provide()
export class StatisticsService {
  @Inject()
  customerService: CustomerService;

  @Inject()
  contractService: ContractService;

  @Inject()
  invoiceService: InvoiceService;

  @Inject()
  paymentService: PaymentService;

  @Inject()
  reportService: ReportService;

  // 缓存实例
  private cache = new SimpleCache();

  private async unallocatedAmount(year: number | undefined, kitId: number) {
    const query = this.paymentService.paymentRepository.createQueryBuilder('payment')
      .select(`SUM(payment.amount - COALESCE((
        SELECT SUM(a.amount) FROM payment_allocations a
        WHERE a.payment_id = payment.id AND a.kit_id = payment.kit_id
      ), 0))`, 'balance')
      .where("payment.status = 'completed' AND payment.kit_id = :kitId", { kitId })
      .andWhere(validReceipt);
    if (year) {
      query.andWhere('payment.payment_date >= :start AND payment.payment_date < :end', {
        start: `${year}-01-01`, end: `${year + 1}-01-01`,
      });
    }
    const row = await query.getRawOne();
    return cents(row.balance) / 100;
  }

  /**
   * 获取仪表板统计数据（带缓存优化）
   */
  async getDashboardStats(year: number | undefined, kitId: number, refresh = false): Promise<any> {
    if (!Number.isSafeInteger(kitId) || kitId < 1) throw new Error('请选择套账');
    const cacheKey = `dashboard:${kitId}:${year ?? 'all'}:${businessDay()}`;
    // 在获取统计数据前，触发合同状态检查（自动完成已到期且结清的合同）
    try {
      await this.contractService.checkAndCompleteEligibleContracts(kitId);
    } catch (e) {
      console.error('Failed to auto-complete contracts:', e);
    }

    if (!refresh) {
      const cached = this.cache.get(cacheKey);
      if (cached) return cached;
    }

    const [customerStats, contractStats, invoiceStats, paymentStats, unallocatedAmount] =
      await Promise.all([
        this.customerService.getCustomerStats(kitId),
        this.contractService.getContractStats(year, kitId),
        this.invoiceService.getInvoiceStats(year, kitId),
        this.paymentService.getPaymentStats(year, kitId),
        this.unallocatedAmount(year, kitId),
      ]);

    const result = {
      customers: customerStats,
      contracts: contractStats,
      invoices: invoiceStats,
      payments: { ...paymentStats, unallocatedAmount },
      summary: {
        totalRevenue: contractStats.totalAmount,
        invoicedAmount: invoiceStats.totalAmount,
        paidAmount: paymentStats.totalAmount,
        unpaidAmount: invoiceStats.unpaidAmount,
        overpaidAmount: invoiceStats.overpaidAmount,
        uninvoicedAmount: Math.max(
          0,
          contractStats.totalAmount - invoiceStats.totalAmount
        ),
        activeCustomers: customerStats.active,
        activeContracts: contractStats.active,
      },
    };

    // 缓存结果，TTL为5分钟
    this.cache.set(cacheKey, result, 300);

    return result;
  }

  /**
   * 清除统计数据缓存
   */
  clearCache(): void {
    this.cache.clear();
    console.log('Statistics cache cleared');
  }

  /**
   * 清除特定缓存项
   */
  clearCacheItem(key: string): void {
    this.cache.delete(key);
    console.log(`Cache item '${key}' cleared`);
  }

  /**
   * 清除仪表板相关缓存（当数据变更时调用）
   */
  invalidateDashboardCache(): void {
    this.cache.clear(); // 简单起见，清除所有统计缓存
    console.log('Dashboard cache invalidated due to data changes');
  }

  /**
   * 当客户数据变更时清除相关缓存
   */
  invalidateCustomerCache(): void {
    this.invalidateDashboardCache();
    console.log('Customer-related cache invalidated');
  }

  /**
   * 当合同数据变更时清除相关缓存
   */
  invalidateContractCache(): void {
    this.invalidateDashboardCache();
    this.reportService.clearCache();
    console.log('Contract-related cache invalidated');
  }

  /**
   * 当发票数据变更时清除相关缓存
   */
  invalidateInvoiceCache(): void {
    this.invalidateDashboardCache();
    this.reportService.clearCache();
    console.log('Invoice-related cache invalidated');
  }

  /**
   * 当支付数据变更时清除相关缓存
   */
  invalidatePaymentCache(): void {
    this.invalidateDashboardCache();
    this.reportService.clearCache();
    console.log('Payment-related cache invalidated');
  }

  /**
   * 获取月度收入趋势（固定12个月）
   */
  async getMonthlyRevenueTrend(year: number, kitId?: number): Promise<any[]> {
    const result = [];

    // 统计发票面额总计（应收）- 排除已作废发票
    const invoiceQuery = this.invoiceService.invoiceRepository
      .createQueryBuilder('invoice')
      .select('SUBSTR(invoice.issue_date, 1, 7)', 'month')
      .addSelect('SUM(invoice.total_amount)', 'total')
      .where('invoice.issue_date >= :start AND invoice.issue_date < :end', { start: `${year}-01-01`, end: `${year + 1}-01-01` })
      .andWhere(issuedInvoice);

    if (kitId) {
      invoiceQuery.andWhere('invoice.kit_id = :kitId', { kitId });
    }

    const invoiceTrend = await invoiceQuery
      .groupBy('month')
      .orderBy('month', 'ASC')
      .getRawMany();

    // 统计支付总计（实收）
    const paymentQuery = this.paymentService.paymentRepository
      .createQueryBuilder('payment')
      .select('SUBSTR(payment.payment_date, 1, 7)', 'month')
      .addSelect('SUM(payment.amount)', 'total')
      .where("payment.status = 'completed'")
      .andWhere(validReceipt)
      .andWhere('payment.payment_date >= :start AND payment.payment_date < :end', { start: `${year}-01-01`, end: `${year + 1}-01-01` });

    if (kitId) {
      paymentQuery.andWhere('payment.kit_id = :kitId', { kitId });
    }

    const paymentTrend = await paymentQuery
      .groupBy('month')
      .orderBy('month', 'ASC')
      .getRawMany();

    // 生成12个月的数据
    for (let month = 1; month <= 12; month++) {
      const monthStr = `${year}-${String(month).padStart(2, '0')}`;
      const inv = invoiceTrend.find(t => t.month === monthStr);
      const pay = paymentTrend.find(t => t.month === monthStr);

      const date = new Date(year, month - 1, 1);
      result.push({
        month: monthStr,
        monthName: date.toLocaleDateString('zh-CN', { month: 'short' }),
        revenue: parseFloat(inv?.total) || 0,
        payments: parseFloat(pay?.total) || 0,
      });
    }

    return result;
  }

  /**
   * 获取客户分布统计
   */
  async getCustomerContribution(
    year: number,
    kitId?: number,
    limit = 5
  ): Promise<any[]> {
    const query = this.invoiceService.invoiceRepository
      .createQueryBuilder('invoice')
      .leftJoin('invoice.contract', 'contract', 'contract.kit_id = invoice.kit_id')
      .leftJoin('contract.customer', 'customer', 'customer.kit_id = invoice.kit_id')
      .select('customer.name', 'name')
      .addSelect('SUM(invoice.total_amount)', 'total')
      .where('invoice.issue_date >= :start AND invoice.issue_date < :end', { start: `${year}-01-01`, end: `${year + 1}-01-01` })
      .andWhere(issuedInvoice);

    if (kitId) {
      query.andWhere('invoice.kit_id = :kitId', { kitId });
    }

    const result = await query
      .groupBy('customer.id')
      .orderBy('total', 'DESC')
      .limit(limit)
      .getRawMany();

    return result.map(r => ({
      name: r.name,
      total: parseFloat(r.total) || 0,
    }));
  }

  /**
   * 获取合同状态分布
   */
  async getContractStatusDistribution(
    year: number,
    kitId?: number
  ): Promise<any> {
    const stats = await this.contractService.getContractStats(year, kitId);

    const labels = {
      draft: '草稿',
      pending: '待生效',
      active: '执行中',
      expired: '已到期',
      completed: '已完成',
      cancelled: '已取消',
      expired_non_renewed: '到期未续签',
      conflict: '状态冲突',
    };
    return Object.entries(labels).map(([key, status]) => ({
      status,
      count: stats[key] || 0,
      percentage: stats.total
        ? (((stats[key] || 0) / stats.total) * 100).toFixed(1)
        : '0.0',
    }));
  }

  /**
   * 获取发票状态分布
   */
  async getInvoiceStatusDistribution(
    year: number,
    kitId?: number
  ): Promise<any> {
    const stats = await this.invoiceService.getInvoiceStats(year, kitId);

    const labels = {
      draft: '草稿',
      sent: '已开票',
      paid: '已支付',
      overdue: '逾期',
      badDebt: '坏账',
      cancelled: '已作废',
    };
    return Object.entries(labels).map(([key, status]) => ({
      status,
      count: stats[key] || 0,
      percentage: stats.total
        ? (((stats[key] || 0) / stats.total) * 100).toFixed(1)
        : '0.0',
    }));
  }

  /**
   * 获取支付方式统计
   */
  async getPaymentMethodStats(kitId: number, year?: number): Promise<any> {
    const stats = await this.paymentService.getPaymentStats(year, kitId);
    return stats.paymentMethodStats;
  }

  /**
   * 获取逾期发票提醒
   */
  async getOverdueInvoicesAlert(kitId?: number): Promise<any> {
    const invoices = await this.receivableQuery(kitId)
      .andWhere('invoice.due_date < :today', { today: businessDay() })
      .orderBy('invoice.due_date', 'ASC')
      .getMany();
    const overdueInvoices = invoices
      .map(invoice => {
        const unpaidAmount = this.outstanding(invoice);
        const { payments, ...details } = invoice;
        return { ...details, unpaidAmount };
      })
      .filter(invoice => invoice.unpaidAmount > 0);
    return {
      count: overdueInvoices.length,
      totalAmount:
        overdueInvoices.reduce(
          (sum, invoice) => sum + cents(invoice.unpaidAmount),
          0
        ) / 100,
      invoices: overdueInvoices.slice(0, 5),
    };
  }

  private receivableQuery(kitId?: number) {
    // 查询所有未完全付清的发票
    const queryBuilder = this.invoiceService.invoiceRepository
      .createQueryBuilder('invoice')
      .leftJoinAndSelect('invoice.payments', 'payment', completedReceipt)
      .leftJoinAndSelect(
        'invoice.contract',
        'contract',
        'contract.kit_id = invoice.kit_id'
      )
      .leftJoinAndSelect(
        'contract.customer',
        'customer',
        'customer.kit_id = invoice.kit_id'
      )
      .where(issuedInvoice);

    if (kitId) {
      queryBuilder.andWhere('invoice.kit_id = :kitId', { kitId });
    }

    return queryBuilder;
  }

  private outstanding(invoice: Invoice) {
    const received = invoice.payments.reduce(
      (sum, payment) => sum + cents(payment.amount),
      0
    );
    return (
      (cents(invoice.total_amount) -
        cents(invoice.bad_debt_amount) -
        received) /
      100
    );
  }

  /**
   * 获取可用年份列表
   */
  async getAvailableYears(kitId: number): Promise<number[]> {
    const range = (field: string) => [
      `MIN(SUBSTR(${field}, 1, 4)) AS firstYear`,
      `MAX(SUBSTR(${field}, 1, 4)) AS lastYear`,
    ];
    const bounds = await Promise.all([
      this.contractService.contractRepository.createQueryBuilder('contract')
        .select(range('contract.start_date')).where('contract.kit_id = :kitId', { kitId }).getRawOne(),
      this.invoiceService.invoiceRepository.createQueryBuilder('invoice')
        .select(range('invoice.issue_date')).where('invoice.kit_id = :kitId', { kitId }).getRawOne(),
      this.paymentService.paymentRepository.createQueryBuilder('payment')
        .select(range('payment.payment_date')).where('payment.kit_id = :kitId', { kitId })
        .andWhere("payment.status = 'completed'").andWhere(validReceipt).getRawOne(),
    ]);
    const current = Number(businessDay().slice(0, 4));
    const first = Math.min(current, ...bounds.map(row => Number(row.firstYear) || current));
    const last = Math.max(current, ...bounds.map(row => Number(row.lastYear) || current));
    return Array.from({ length: last - first + 1 }, (_, index) => last - index);
  }

  /**
   * 获取账龄分析汇总
   */
  async getAgingAnalysis(year?: number, kitId?: number): Promise<any> {
    const queryBuilder = this.receivableQuery(kitId);
    if (year) {
      queryBuilder.andWhere('YEAR(invoice.issue_date) = :year', { year });
    }

    const invoices = await queryBuilder.getMany();

    // 计算每张发票的未付金额和逾期天数
    const today = businessDay();
    const agingData = invoices
      .map(invoice => {
        const unpaidAmount = this.outstanding(invoice);

        // 只统计未付清的发票
        if (unpaidAmount <= 0) return null;

        const overdueDays = this.calculateOverdueDays(today, invoice.due_date);
        const bucket = this.getAgingBucket(overdueDays);

        return {
          invoice,
          unpaidAmount,
          overdueDays,
          bucket,
        };
      })
      .filter(item => item !== null);

    // 按账龄区间汇总
    const summary = this.aggregateByBucket(agingData);

    // 计算总计
    const totalUnpaid =
      agingData.reduce((sum, item) => sum + cents(item.unpaidAmount), 0) / 100;

    // 统计涉及的客户数
    const uniqueCustomers = new Set(
      agingData.map(d => d.invoice.contract?.customer?.id).filter(Boolean)
    );

    return {
      totalUnpaid,
      totalInvoices: agingData.length,
      totalCustomers: uniqueCustomers.size,
      summary,
    };
  }

  /**
   * 计算逾期天数
   */
  private calculateOverdueDays(today: string, dueDate: Date): number {
    if (!dueDate) return 0;
    const diffTime = Date.parse(today) - Date.parse(businessDay(new Date(dueDate)));
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  }

  /**
   * 获取账龄区间
   */
  private getAgingBucket(overdueDays: number): string {
    if (overdueDays <= 0) return 'not_due';
    if (overdueDays <= 30) return '0-30';
    if (overdueDays <= 60) return '31-60';
    if (overdueDays <= 90) return '61-90';
    return '90+';
  }

  /**
   * 按区间汇总
   */
  private aggregateByBucket(agingData: any[]): any[] {
    const buckets = ['not_due', '0-30', '31-60', '61-90', '90+'];
    const bucketLabels = {
      not_due: '未到期',
      '0-30': '逾期 1–30 天',
      '31-60': '逾期 31–60 天',
      '61-90': '逾期 61–90 天',
      '90+': '逾期 91 天及以上',
    };
    const riskLevels = {
      not_due: 'low',
      '0-30': 'low',
      '31-60': 'medium',
      '61-90': 'medium',
      '90+': 'high',
    };

    const totalAmount =
      agingData.reduce((sum, item) => sum + cents(item.unpaidAmount), 0) / 100;

    return buckets.map(bucket => {
      const items = agingData.filter(item => item.bucket === bucket);
      const amount =
        items.reduce((sum, item) => sum + cents(item.unpaidAmount), 0) / 100;

      return {
        bucket,
        bucketLabel: bucketLabels[bucket],
        amount,
        invoiceCount: items.length,
        percentage: totalAmount > 0 ? (amount / totalAmount) * 100 : 0,
        riskLevel: riskLevels[bucket],
      };
    });
  }
}
