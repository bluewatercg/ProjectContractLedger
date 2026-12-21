import { DataSource, EntitySchema } from 'typeorm';
import { ContractInvoicePlan } from '../../src/entity/contract-invoice-plan.entity';
import { Invoice } from '../../src/entity/invoice.entity';
import { PaymentAllocation } from '../../src/entity/payment-allocation.entity';
import { Payment } from '../../src/entity/payment.entity';
import { ReminderItem, ReminderService } from '../../src/service/reminder.service';
import { WecomService } from '../../src/service/wecom.service';

const invoiceSchema = new EntitySchema<Invoice>({
  name: 'Invoice', tableName: 'invoices',
  target: Invoice,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    contract_id: { type: Number },
    total_amount: { type: 'decimal' },
    bad_debt_amount: { type: 'decimal', default: 0 },
    status: { type: String },
  },
  relations: {
    payments: { type: 'one-to-many', target: 'Payment', inverseSide: 'invoice' },
  },
});

const paymentSchema = new EntitySchema<Payment>({
  name: 'Payment',
  target: Payment,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    invoice_id: { type: Number, nullable: true },
    amount: { type: 'decimal' },
    status: { type: String },
  },
  relations: {
    invoice: { type: 'many-to-one', target: 'Invoice', joinColumn: { name: 'invoice_id' } },
  },
});

const planSchema = new EntitySchema<ContractInvoicePlan>({
  name: 'ContractInvoicePlan',
  target: ContractInvoicePlan,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    contract_id: { type: Number },
    planned_amount: { type: 'decimal' },
    actual_invoiced_amount: { type: 'decimal' },
    status: { type: String },
  },
});

it('reports actual receipts and open invoices separately from the renewal amount', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [invoiceSchema, paymentSchema, planSchema, new EntitySchema<PaymentAllocation>({
      name: 'PaymentAllocation', target: PaymentAllocation,
      columns: {
        id: { type: Number, primary: true }, kit_id: { type: Number },
        payment_id: { type: Number }, contract_id: { type: Number }, amount: { type: 'decimal' },
      },
    })],
  }).initialize();

  try {
    const reminders = new ReminderService();
    reminders.paymentRepository = db.getRepository(Payment);
    reminders.invoicePlanRepository = db.getRepository(ContractInvoicePlan);
    reminders.invoiceRepository = db.getRepository(Invoice);
    await reminders.invoiceRepository.insert([
      { id: 1, kit_id: 1, contract_id: 1, total_amount: 43000, status: 'paid' },
      { id: 2, kit_id: 1, contract_id: 1, total_amount: 43000, status: 'sent' },
      { id: 3, kit_id: 1, contract_id: 1, total_amount: 200, status: 'cancelled' },
      { id: 4, kit_id: 2, contract_id: 1, total_amount: 300, status: 'sent' },
      { id: 5, kit_id: 1, contract_id: 2, total_amount: 43000, status: 'paid' },
      { id: 6, kit_id: 1, contract_id: 4, total_amount: 1.01, bad_debt_amount: 1, status: 'bad_debt' },
      { id: 7, kit_id: 1, contract_id: 5, total_amount: 43000, status: 'paid' },
      { id: 8, kit_id: 1, contract_id: 5, total_amount: 34400, status: 'paid' },
    ]);
    await db.getRepository(Payment).insert([
      { id: 1, kit_id: 1, invoice_id: 1, amount: 20000, status: 'completed' },
      { id: 2, kit_id: 1, invoice_id: 1, amount: 23000, status: 'completed' },
      { id: 3, kit_id: 1, invoice_id: 2, amount: 43000, status: 'pending' },
      { id: 4, kit_id: 1, invoice_id: 2, amount: 43000, status: 'failed' },
      { id: 5, kit_id: 1, invoice_id: 3, amount: 200, status: 'completed' },
      { id: 6, kit_id: 2, invoice_id: 2, amount: 43000, status: 'completed' },
      { id: 7, kit_id: 1, invoice_id: 5, amount: 43000, status: 'completed' },
      { id: 8, kit_id: 1, invoice_id: 7, amount: 43000, status: 'completed' },
      { id: 9, kit_id: 1, invoice_id: 8, amount: 34400, status: 'completed' },
    ]);
    await reminders.paymentRepository.insert({ id: 10, kit_id: 1, invoice_id: null, amount: 1000, status: 'completed' });
    await db.getRepository(PaymentAllocation).insert([
      { id: 1, kit_id: 1, contract_id: 1, payment_id: 1, amount: 10000 },
      { id: 2, kit_id: 1, contract_id: 1, payment_id: 1, amount: 10000 },
      { id: 3, kit_id: 1, contract_id: 1, payment_id: 2, amount: 23000 },
      { id: 4, kit_id: 1, contract_id: 1, payment_id: 3, amount: 43000 },
      { id: 5, kit_id: 1, contract_id: 1, payment_id: 5, amount: 200 },
      { id: 6, kit_id: 1, contract_id: 1, payment_id: 6, amount: 43000 },
      { id: 7, kit_id: 1, contract_id: 2, payment_id: 7, amount: 43000 },
      { id: 8, kit_id: 1, contract_id: 5, payment_id: 8, amount: 43000 },
      { id: 9, kit_id: 1, contract_id: 5, payment_id: 9, amount: 34400 },
      { id: 10, kit_id: 1, contract_id: 1, payment_id: 10, amount: 400.01 },
      { id: 11, kit_id: 1, contract_id: 3, payment_id: 10, amount: 99.99 },
    ]);
    await reminders.invoicePlanRepository.insert([
      { id: 1, kit_id: 1, contract_id: 5, planned_amount: 43000, actual_invoiced_amount: 43000, status: 'invoiced' },
      { id: 2, kit_id: 1, contract_id: 5, planned_amount: 34400, actual_invoiced_amount: 34400, status: 'invoiced' },
      { id: 3, kit_id: 1, contract_id: 5, planned_amount: 8600, actual_invoiced_amount: 0, status: 'pending' },
      { id: 4, kit_id: 1, contract_id: 5, planned_amount: 150, actual_invoiced_amount: 0, status: 'cancelled' },
      { id: 5, kit_id: 2, contract_id: 5, planned_amount: 250, actual_invoiced_amount: 0, status: 'pending' },
      { id: 6, kit_id: 1, contract_id: 6, planned_amount: 500, actual_invoiced_amount: 0, status: 'pending' },
    ]);

    const items = [86000, 86000, 500, 1.01, 86000, 500].map((amount, index): ReminderItem => ({
      id: index + 1,
      type: 'contract_renewal',
      category: 'fulfillment',
      targetId: index + 1,
      targetType: 'contract',
      title: '合同即将到期，需要续签',
      description: '请联系客户安排续签事宜',
      contractNumber: `CT-${index + 1}`,
      customerName: '测试客户',
      daysUntilDue: 29,
      priority: 'low',
      amount,
    }));
    const progress = await reminders.getRenewalCollectionProgress(1, items.map(item => item.id));
    for (const item of items) item.progress = progress.get(item.id);
    jest.spyOn(reminders, 'getAllReminders').mockResolvedValue({
      total: items.length, counts: { all: items.length }, page: 1, limit: items.length, totalPages: 1,
      high: 0,
      medium: 0,
      low: items.length,
      items,
    });

    const wecom = new WecomService();
    wecom.app = {
      getApplicationContext: () => ({
        getAsync: async (name: string) => name === 'reminderService' ? reminders : {},
      }),
    } as unknown as typeof wecom.app;
    wecom.wecomConfig = {
      enabled: true,
      kitId: 2,
      webhookUrl: 'http://127.0.0.1',
      webhookKey: '',
      cron: '',
      sections: [{ key: 'renewals', label: '合同续签提醒', enabled: true }],
    };
    const send = jest.spyOn(wecom as unknown as { pushToWeCom: (content: string) => Promise<void> }, 'pushToWeCom')
      .mockResolvedValue(undefined);

    await expect(wecom.triggerPush(1)).resolves.toMatchObject({ success: true });
    const [[markdown]] = send.mock.calls;
    const renewalLines = markdown.split('\n').filter(line => line.startsWith('- CT-'));
    expect(renewalLines).toEqual([
      '- CT-1 | 测试客户 | 合同总额 ¥86,000.00 | 实际到账3笔（¥43,400.01），发票待收1张（¥43,000.00） | 剩余29天',
      '- CT-2 | 测试客户 | 合同总额 ¥86,000.00 | 实际到账1笔（¥43,000.00），发票待收0张（¥0.00），待开票 ¥43,000.00 | 剩余29天',
      '- CT-3 | 测试客户 | 合同总额 ¥500.00 | 实际到账1笔（¥99.99），发票待收0张（¥0.00），待开票 ¥500.00 | 剩余29天',
      '- CT-4 | 测试客户 | 合同总额 ¥1.01 | 实际到账0笔（¥0.00），发票待收1张（¥0.01） | 剩余29天',
      '- CT-5 | 测试客户 | 合同总额 ¥86,000.00 | 实际到账2笔（¥77,400.00），发票待收0张（¥0.00），待开票1期（¥8,600.00） | 剩余29天',
      '- CT-6 | 测试客户 | 合同总额 ¥500.00 | 实际到账0笔（¥0.00），发票待收0张（¥0.00），待开票1期（¥500.00） | 剩余29天',
    ]);
  } finally {
    await db.destroy();
  }
});

it('distinguishes uninvoiced amounts from invoice debt and omits blank subscription subjects', async () => {
  const wecom = new WecomService();
  const items: ReminderItem[] = [
    { id: 1, type: 'contract_fulfillment', category: 'fulfillment', targetId: 1, targetType: 'contract', priority: 'low',
      title: '合同即将到期', description: '维护', contractNumber: 'CT-1', contractTitle: '维护', customerName: '甲公司',
      amount: 1200, dueDate: '2027-01-01', progress: { receivedCount: 1, receivedCents: 108000, invoicedCents: 108000,
        outstandingInvoiceCount: 0, outstandingCents: 0, uninvoicedPlanCount: 0, uninvoicedPlanCents: 0 } },
    { id: 2, type: 'subscription', category: 'subscription', targetId: 2, targetType: 'subscription', priority: 'low',
      title: '订阅续费', description: '年度认证' },
  ];
  const source = {
    getAllReminders: async () => ({ items }),
    getDueSubscriptionsForPush: async () => [{ id: 2, name: '年度认证', type: { name: '认证' }, subject: '  ',
      current_expiry_date: '2027-01-01', daysUntilExpiry: 2, owner_name: '甲' }],
    markSubscriptionsPushed: jest.fn(),
  };
  const messages: string[] = [];
  Object.assign(wecom, {
    app: { getApplicationContext: () => ({ getAsync: async () => source }) },
    wecomConfig: { enabled: true, webhookUrl: 'http://127.0.0.1', sections: [{ key: 'tasks', enabled: true }, { key: 'subscriptions', enabled: true }] },
    pushToWeCom: async (text: string) => { messages.push(text); },
  });
  await wecom.triggerPush(1);
  expect(messages[0]).toContain('CT-1 · 维护 | 甲公司 | 合同总额 ¥1,200.00 | 实际到账1笔（¥1,080.00），发票待收0张（¥0.00），待开票 ¥120.00');
  expect(messages[0]).toContain('年度认证** | 认证 | 到期日：2027-01-01');
});
