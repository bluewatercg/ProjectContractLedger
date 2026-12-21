import { DataSource, EntitySchema } from 'typeorm';
import { Contract } from '../../src/entity/contract.entity';
import { Invoice } from '../../src/entity/invoice.entity';
import { Payment } from '../../src/entity/payment.entity';
import { InvoiceService } from '../../src/service/invoice.service';
import { ExportService } from '../../src/service/export.service';
import { ReportService } from '../../src/service/report.service';
import { StatisticsService } from '../../src/service/statistics.service';

const customers = new EntitySchema({
  name: 'Customer',
  columns: { id: { type: Number, primary: true }, kit_id: { type: Number } },
});
const contracts = new EntitySchema<Contract>({
  name: 'Contract',
  columns: {
    id: { type: Number, primary: true }, kit_id: { type: Number },
    status: { type: String }, total_amount: { type: Number },
    start_date: { type: Date }, end_date: { type: Date },
  },
  relations: {
    customer: {
      type: 'many-to-one',
      target: 'Customer',
      joinColumn: { name: 'customer_id' },
    },
  },
});
const invoices = new EntitySchema<Invoice>({
  name: 'Invoice',
  target: Invoice,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    status: { type: String },
    total_amount: { type: Number },
    bad_debt_amount: { type: 'decimal', default: 0 },
    issue_date: { type: String },
    due_date: { type: String },
  },
  relations: {
    contract: {
      type: 'many-to-one',
      target: 'Contract',
      joinColumn: { name: 'contract_id' },
    },
    payments: {
      type: 'one-to-many',
      target: 'InvoiceReceipt',
      inverseSide: 'invoice',
    },
  },
});
import type { InvoiceReceipt } from '../../src/entity/invoice-receipt.entity';
const receipts = new EntitySchema<InvoiceReceipt>({
  name: 'InvoiceReceipt',
  columns: {
    id: { type: Number, primary: true },
    invoice_id: { type: Number, primary: true },
    kit_id: { type: Number },
    status: { type: String },
    amount: { type: 'decimal' },
  },
  relations: {
    invoice: {
      type: 'many-to-one',
      target: 'Invoice',
      joinColumn: { name: 'invoice_id' },
    },
  },
});
const payments = new EntitySchema<Payment>({
  name: 'Payment',
  target: Payment,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    invoice_id: { type: Number, nullable: true },
    payment_date: { type: String, default: '2025-01-01' },
    check_status: { type: String, default: 'unchecked' },
    status: { type: String },
    amount: { type: Number },
    payment_method: { type: String },
  },
  relations: {
    invoice: {
      type: 'many-to-one',
      target: 'Invoice',
      joinColumn: { name: 'invoice_id' },
    },
  },
});

describe('financial report consistency', () => {
  const db = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [invoices, payments, receipts, customers, contracts],
  });
  const reports = new ReportService();
  beforeAll(async () => {
    await db.initialize();
    reports.contractRepository = db.getRepository<Contract>('Contract');
    reports.invoiceRepository = db.getRepository(Invoice);
    reports.paymentRepository = db.getRepository(Payment);
    await db.query(`INSERT INTO invoice (id,kit_id,status,total_amount,issue_date,due_date) VALUES
      (1,1,'sent',100,'2024-01-01','2024-01-10'), (2,1,'overdue',100,'2024-02-01','2024-02-10'),
      (3,1,'cancelled',300,'2024-01-01','2024-01-10'), (4,1,'draft',400,'2024-01-01','2024-01-10'),
      (5,2,'sent',500,'2024-01-01','2024-01-10')`);
    await db.query(`INSERT INTO customer (id,kit_id) VALUES (1,1)`);
    await db.query(
      `INSERT INTO contract (id,kit_id,customer_id,status,total_amount,start_date,end_date)
       VALUES (1,1,1,'completed',500,'2024-03-01','2024-12-31')`
    );
    await db.query(`UPDATE invoice SET contract_id=1 WHERE kit_id=1`);
    await db.query(`UPDATE invoice SET bad_debt_amount=10.01 WHERE id=2`);
    await db.query(`INSERT INTO payment (id,kit_id,invoice_id,status,amount,payment_method) VALUES
      (1,1,1,'completed',100,'cash'), (2,1,1,'completed',50,'cash'), (3,1,2,'completed',50,'cash'),
      (4,1,2,'failed',20,'cash'), (5,1,3,'completed',300,'cash'), (6,1,4,'completed',400,'cash'),
      (7,2,2,'completed',200,'cash'), (8,1,5,'completed',500,'cash'),
      (9,1,NULL,'completed',23.45,'cash'), (10,1,NULL,'pending',500,'cash')`);
    await db.query(`UPDATE payment SET payment_date='2024-12-31 23:59:59',
      check_status=CASE id WHEN 1 THEN 'approved' WHEN 2 THEN 'exempt'
        WHEN 3 THEN 'rejected' WHEN 9 THEN 'pending' ELSE 'unchecked' END
      WHERE id IN (1,2,3,4,7,9,10)`);
    await db.query(`CREATE TABLE payment_allocations (
      kit_id INTEGER,payment_id INTEGER,contract_id INTEGER,invoice_id INTEGER,amount NUMERIC)`);
    await db.query(`INSERT INTO payment_allocations VALUES
      (1,1,1,1,100),(1,2,1,1,50),(1,3,1,2,50),(1,4,1,2,20),(2,7,1,2,200),
      (1,9,1,NULL,4),(1,9,1,NULL,6),(2,9,1,NULL,50)`);
    await db.query(`INSERT INTO invoice_receipt (id,invoice_id,kit_id,status,amount)
      SELECT p.id,a.invoice_id,p.kit_id,p.status,SUM(a.amount)
      FROM payment p JOIN payment_allocations a ON a.payment_id=p.id AND a.kit_id=p.kit_id
      WHERE a.invoice_id IS NOT NULL GROUP BY p.id,a.invoice_id`);
  });
  afterAll(() => db.destroy());

  it('keeps excess and outstanding receipts separate by invoice', async () => {
    const report = await reports.getInvoiceReport({ kitId: 1, endDate: '2024-02-29' });
    expect(report.summary).toMatchObject({
      totalCount: 2,
      totalAmount: 200,
      paidCount: 1,
      paidAmount: 200,
      unpaidAmount: 39.99,
      overpaidAmount: 50,
      overdueAmount: 39.99,
    });
    expect(report.statusDistribution).toHaveLength(2);
  });

  it('deducts bad debt only from collectible balances in invoice statistics', async () => {
    const service = new InvoiceService();
    service.invoiceRepository = db.getRepository(Invoice);
    service.dataSource = db;
    expect(await service.getInvoiceStats(undefined, 1)).toMatchObject({
      totalAmount: 200,
      paidAmount: 200,
      unpaidAmount: 39.99,
      overpaidAmount: 50,
    });
  });

  it('counts each completed receipt once including unallocated money and the full last day', async () => {
    const params = { kitId: 1, groupBy: 'quarter' as const, endDate: '2024-12-31' };
    const report = await reports.getPaymentReport(params);
    expect(report.summary).toMatchObject({
      totalCount: 4, completedAmount: 223.45, allocatedAmount: 210,
      uninvoicedAmount: 10, unallocatedAmount: 13.45,
    });
    expect(report.methodDistribution).toMatchObject([{ count: 4, amount: 223.45 }]);
    expect(report.trend).toMatchObject([{
      period: '2024-Q4', dateRange: '2024-10-01 至 2024-12-31', count: 4, amount: 223.45,
    }]);
    const checks = await reports.getReconciliationReport(params);
    const progress = { checkedCount: 2, pendingCount: 1, uncheckedCount: 1 };
    expect(checks.summary).toMatchObject({ totalCount: 4, ...progress });
    expect(checks.trend).toMatchObject([{ period: '2024-Q4', ...progress }]);
    // The undated draft receipt is cash; the void and foreign invoice links are not.
    expect((await reports.getPaymentReport({ kitId: 1 })).summary.totalAmount).toBe(623.45);
  });

  it('reports all twelve months by receipt date without mixing adjacent years', async () => {
    const params = { kitId: 1, startDate: '2024-01-01', endDate: '2024-12-31', groupBy: 'month' as const };
    const cash = await reports.getPaymentReport(params);
    expect(cash.trend.map(row => row.period)).toEqual(
      Array.from({ length: 12 }, (_, i) => `2024-${String(i + 1).padStart(2, '0')}`)
    );
    expect(cash.trend[1]).toMatchObject({ count: 0, amount: 0, percentage: 0, dateRange: '2024-02-01 至 2024-02-29' });
    expect(cash.trend[11]).toMatchObject({ count: 4, amount: 223.45, percentage: 100 });
    expect(cash.summary).toMatchObject({ totalCount: 4, totalAmount: 223.45 });
    const checks = await reports.getReconciliationReport(params);
    expect(checks.trend[0]).toMatchObject({ checkedCount: 0, uncheckedCount: 0, pendingCount: 0, percentage: 0 });
    expect(checks.trend[11]).toMatchObject({ checkedCount: 2, uncheckedCount: 1, pendingCount: 1 });
    const next = await reports.getPaymentReport({ ...params, startDate: '2025-01-01', endDate: '2025-12-31' });
    expect(next.trend[0]).toMatchObject({ period: '2025-01', count: 1, amount: 400 });
    expect(next.summary.totalAmount).toBe(400);
    const csv = (await new ExportService().exportToCsv(cash, 'payment', params)).toString();
    expect(csv).toContain('2024-02,0,0.00,0.00%,2024-02-01 至 2024-02-29');
    expect(csv).toContain('2024-12,4,223.45,100.00%,2024-12-01 至 2024-12-31');
  });

  it('aligns contracts, invoicing and cash by period in the overview and export', async () => {
    const params = { kitId: 1, startDate: '2024-01-01', endDate: '2024-12-31', groupBy: 'month' as const };
    const data = await reports.getFinancialSummary(params);
    expect(data.contracts.summary.totalAmount).toBe(500);
    expect(data.invoices.summary.totalAmount).toBe(200);
    expect(data.payments.summary.totalAmount).toBe(223.45);
    const csv = (await new ExportService().exportToCsv(data, 'financial', params)).toString();
    expect(csv).toContain('2024-01,0.00,100.00,0.00');
    expect(csv).toContain('2024-03,500.00,0.00,0.00');
    expect(csv).toContain('2024-12,0.00,0.00,223.45');
    const all = await reports.getFinancialSummary({ kitId: 1, groupBy: 'year' });
    expect(all).toMatchObject({ trend: [
      { period: '2024', contractAmount: 500, invoiceAmount: 200, paymentAmount: 223.45 },
      { period: '2025', contractAmount: 0, invoiceAmount: 0, paymentAmount: 400 },
    ] });
  });

  it('allocates a cross-period receipt only to the selected invoices without double counting cash', async () => {
    const before = await reports.getInvoiceReport({ kitId: 1, endDate: '2024-01-31' });
    expect(before.summary.paidAmount).toBe(150);
    const cash = await reports.getPaymentReport({ kitId: 1, endDate: '2024-01-31' });
    expect(cash.summary.totalAmount).toBe(0);
  });

  it('counts only collectible balances in aging and overdue alerts', async () => {
    const stats = new StatisticsService();
    stats.invoiceService = new InvoiceService();
    stats.invoiceService.invoiceRepository = db.getRepository(Invoice);
    expect(await stats.getAgingAnalysis(undefined, 1)).toMatchObject({
      totalInvoices: 1,
      totalUnpaid: 39.99,
    });
    expect(await stats.getOverdueInvoicesAlert(1)).toMatchObject({
      count: 1,
      totalAmount: 39.99,
    });
  });

  it('keeps payment-year cash flow separate from invoice-year balances', async () => {
    const stats = new StatisticsService();
    Object.assign(stats, {
      customerService: { getCustomerStats: async () => ({ active: 1 }) },
      contractService: {
        checkAndCompleteEligibleContracts: async () => {},
        getContractStats: async () => ({ totalAmount: 300, active: 1 }),
      },
      invoiceService: {
        getInvoiceStats: async () => ({
          totalAmount: 200,
          paidAmount: 200,
          unpaidAmount: 50,
          overpaidAmount: 50,
        }),
      },
      paymentService: { getPaymentStats: async () => ({ totalAmount: 20 }) },
      unallocatedAmount: async () => 5,
    });
    const result = await stats.getDashboardStats(2024, 1);
    expect(result.payments.unallocatedAmount).toBe(5);
    expect(result.invoices.paidAmount).toBe(200);
    expect(result.summary).toMatchObject({
      paidAmount: 20,
      unpaidAmount: 50,
      overpaidAmount: 50,
    });
  });
});
