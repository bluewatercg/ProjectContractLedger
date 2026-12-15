import { DataSource, EntitySchema } from 'typeorm';
import { Contract } from '../../src/entity/contract.entity';
import { Invoice } from '../../src/entity/invoice.entity';
import { Payment } from '../../src/entity/payment.entity';
import { InvoiceService } from '../../src/service/invoice.service';
import { ReportService } from '../../src/service/report.service';
import { StatisticsService } from '../../src/service/statistics.service';

const customers = new EntitySchema({
  name: 'Customer',
  columns: { id: { type: Number, primary: true }, kit_id: { type: Number } },
});
const contracts = new EntitySchema<Contract>({
  name: 'Contract',
  columns: { id: { type: Number, primary: true }, kit_id: { type: Number } },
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
      target: 'Payment',
      inverseSide: 'invoice',
    },
  },
});
const payments = new EntitySchema<Payment>({
  name: 'Payment',
  target: Payment,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    invoice_id: { type: Number },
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
    entities: [invoices, payments, customers, contracts],
  });
  const reports = new ReportService();
  beforeAll(async () => {
    await db.initialize();
    reports.invoiceRepository = db.getRepository(Invoice);
    reports.paymentRepository = db.getRepository(Payment);
    Object.assign(reports, {
      getInvoiceTrend: async () => [],
      getPaymentTrend: async () => [],
    });
    await db.query(`INSERT INTO invoice (id,kit_id,status,total_amount,issue_date,due_date) VALUES
      (1,1,'sent',100,'2024-01-01','2024-01-10'), (2,1,'overdue',100,'2024-02-01','2024-02-10'),
      (3,1,'cancelled',300,'2024-01-01','2024-01-10'), (4,1,'draft',400,'2024-01-01','2024-01-10'),
      (5,2,'sent',500,'2024-01-01','2024-01-10')`);
    await db.query(`INSERT INTO customer (id,kit_id) VALUES (1,1)`);
    await db.query(
      `INSERT INTO contract (id,kit_id,customer_id) VALUES (1,1,1)`
    );
    await db.query(`UPDATE invoice SET contract_id=1 WHERE kit_id=1`);
    await db.query(`UPDATE invoice SET bad_debt_amount=10.01 WHERE id=2`);
    await db.query(`INSERT INTO payment (id,kit_id,invoice_id,status,amount,payment_method) VALUES
      (1,1,1,'completed',100,'cash'), (2,1,1,'completed',50,'cash'), (3,1,2,'completed',50,'cash'),
      (4,1,2,'failed',20,'cash'), (5,1,3,'completed',300,'cash'), (6,1,4,'completed',400,'cash'),
      (7,2,2,'completed',200,'cash'), (8,1,5,'completed',500,'cash')`);
  });
  afterAll(() => db.destroy());

  it('keeps excess and outstanding receipts separate by invoice', async () => {
    const report = await reports.getInvoiceReport({ kitId: 1 });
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

  it('only includes completed receipts on issued invoices of the same kit', async () => {
    const report = await reports.getPaymentReport({ kitId: 1 });
    expect(report.summary.completedAmount).toBe(200);
    expect(report.methodDistribution).toMatchObject([
      { count: 3, amount: 200 },
    ]);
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

  it('uses invoice-year receipts independently of payment-year cash flow', async () => {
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
    });
    const result = await stats.getDashboardStats(2024, 1);
    expect(result.summary).toMatchObject({
      paidAmount: 200,
      unpaidAmount: 50,
      overpaidAmount: 50,
    });
  });
});
