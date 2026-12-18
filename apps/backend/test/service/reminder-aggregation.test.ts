import { DataSource, EntitySchema } from 'typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Contract } from '../../src/entity/contract.entity';
import { ContractInvoicePlan } from '../../src/entity/contract-invoice-plan.entity';
import { Invoice } from '../../src/entity/invoice.entity';
import { Payment } from '../../src/entity/payment.entity';
import { PaymentAllocation } from '../../src/entity/payment-allocation.entity';
import { PaymentPlan } from '../../src/entity/payment-plan.entity';
import { ReminderController } from '../../src/controller/reminder.controller';
import { ReminderService } from '../../src/service/reminder.service';
import { StatisticsService } from '../../src/service/statistics.service';
import { WecomService } from '../../src/service/wecom.service';
import { businessDay } from '../../src/utils/contract-lifecycle';

const key = { id: { type: Number, primary: true }, kit_id: { type: Number } };
const status = { type: String };
const amount = { type: 'decimal' as const };
const contract = { type: 'many-to-one' as const, target: 'Contract', joinColumn: { name: 'contract_id' } };
const db = new DataSource({
  type: 'sqlite', database: ':memory:', synchronize: true,
  entities: [
    new EntitySchema({ name: 'Customer', columns: { ...key, name: status } }),
    new EntitySchema<Contract>({ name: 'Contract', tableName: 'contracts', target: Contract,
      columns: {
        ...key, status, contract_number: status, start_date: status, end_date: status,
        previous_contract_id: { type: Number, nullable: true }, renewal_confirmed_at: { type: String, nullable: true },
      },
      relations: { customer: { type: 'many-to-one', target: 'Customer', joinColumn: { name: 'customer_id' } } },
    }),
    new EntitySchema<ContractInvoicePlan>({ name: 'ContractInvoicePlan', target: ContractInvoicePlan,
      tableName: 'invoice_plans', columns: {
        ...key, status, contract_id: { type: Number }, phase_name: status, planned_amount: amount,
        actual_invoiced_amount: amount, planned_invoice_date: status, remind_days_before: amount,
      }, relations: { contract },
    }),
    new EntitySchema<Invoice>({ name: 'Invoice', target: Invoice, tableName: 'invoices',
      columns: {
        ...key, status, invoice_number: status, total_amount: amount, contract_id: { type: Number },
        bad_debt_amount: amount, due_date: status, issue_date: status,
      },
      relations: { contract, payments: { type: 'one-to-many', target: 'Payment', inverseSide: 'invoice' } },
    }),
    new EntitySchema<Payment>({ name: 'Payment', target: Payment, tableName: 'payments',
      columns: {
        ...key, status, amount, check_status: status, invoice_id: { type: Number, nullable: true },
        reminder_date: { type: String, nullable: true }, revision: { type: Number, default: 1 },
        payer_name: { type: String, nullable: true }, reference_number: { type: String, nullable: true }, payment_date: status,
      },
      relations: {
        payer_customer: { type: 'many-to-one', target: 'Customer', joinColumn: { name: 'payer_customer_id' } },
        invoice: { type: 'many-to-one', target: 'Invoice', joinColumn: { name: 'invoice_id' } },
        allocations: { type: 'one-to-many', target: 'PaymentAllocation', inverseSide: 'payment' },
      },
    }),
    new EntitySchema<PaymentAllocation>({ name: 'PaymentAllocation', target: PaymentAllocation, tableName: 'payment_allocations',
      columns: { ...key, amount, contract_id: { type: Number }, payment_id: { type: Number }, plan_id: { type: Number } },
      relations: { payment: { type: 'many-to-one', target: 'Payment', joinColumn: { name: 'payment_id' } } },
    }),
    new EntitySchema<PaymentPlan>({ name: 'PaymentPlan', target: PaymentPlan, tableName: 'payment_plans',
      columns: { ...key, contract_id: { type: Number }, due_date: status, phase_name: status, planned_amount: amount },
    }),
  ],
});

const today = businessDay();
function reminders() {
  const service = new ReminderService();
  service.contractRepository = db.getRepository(Contract);
  service.invoicePlanRepository = db.getRepository(ContractInvoicePlan);
  service.invoiceRepository = db.getRepository(Invoice);
  service.paymentRepository = db.getRepository(Payment);
  service.subscriptionService = {
    getDueSubscriptionsForPush: async (kit: number, now: Date, excludePushed: boolean) => kit === 1 && excludePushed === false
      ? Array.from({ length: 23 }, (_, i) => ({ id: i + 1, name: '订阅' + i, current_expiry_date: businessDay(now), fee: 12.34 })) : [],
  } as unknown as typeof service.subscriptionService;
  return service;
}

beforeAll(async () => {
  await db.initialize();
  await db.query(readFileSync(join(__dirname, '../../../../database/migrations/010-reminder-events.sql'), 'utf8'));
  await db.query(`INSERT INTO contracts(id,kit_id,status,contract_number,start_date,end_date) VALUES
    (1,1,'active','A','2020-01-01','2999-01-01'),(2,1,'active','B','2020-01-01','2999-01-01')`);
  await db.query(`INSERT INTO invoices(id,kit_id,status,invoice_number,total_amount,bad_debt_amount,contract_id,due_date,issue_date) VALUES
    (1,1,'sent','A1',100,0,1,'2020-02-01','2020-01-01'),
    (2,1,'sent','B1',100,10.01,2,'2020-02-01','2020-01-01'),
    (3,1,'sent','B2',100,0,2,'2999-02-01','2020-01-01'),
    (4,1,'cancelled','B3',100,0,2,'2020-02-01','2020-01-01')`);
  await db.query(`INSERT INTO payment_plans(id,kit_id,contract_id,phase_name,due_date,planned_amount) VALUES
    (1,1,1,'首款','2020-01-01',100),(2,1,1,'尾款','2999-02-01',200),(3,2,2,'其他','2020-02-01',200)`);
  await db.query(`INSERT INTO invoice_plans(id,kit_id,contract_id,phase_name,planned_amount,actual_invoiced_amount,status,planned_invoice_date,remind_days_before)
    VALUES (1,1,1,'首期',100,30,'partial_invoiced','2020-01-01',0),(2,1,1,'尾期',100,0,'pending','2999-01-01',0)`);
  await db.query(`INSERT INTO payments(id,kit_id,status,amount,invoice_id,check_status,reminder_date,payment_date) VALUES
    (1,1,'completed',80,NULL,'unchecked',?,'2024-01-01'),
    (2,1,'completed',40,NULL,'exempt',NULL,'2024-12-31'),
    (3,1,'completed',20,NULL,'approved','2999-01-01','2025-01-01'),
    (4,1,'completed',40,4,'unchecked',?,'2024-01-01'),
    (5,1,'pending',100,NULL,'unchecked',?,'2024-01-01'),
    (6,2,'completed',200,NULL,'unchecked',?,'2024-01-01'),
    (7,1,'completed',10,2,'rejected',NULL,'2023-01-01')`, [today, today, today, today]);
  await db.query(`INSERT INTO payment_allocations(id,kit_id,payment_id,contract_id,plan_id,amount) VALUES
    (1,1,1,1,1,30.01),(2,1,1,1,2,10),(3,1,5,1,1,100),(4,1,7,2,0,10)`);
});
afterAll(async () => { await db.destroy(); });

it('uses the contract plan instead of its overdue invoice and deducts invoice debt elsewhere', async () => {
  const service = reminders();
  const due = await service.getAllReminders(1, 'payment');
  expect(due.items.map(i => [i.type, i.amount])).toEqual([['payment_plan', 69.99], ['payment_collection', 79.99]]);
  expect(due.counts).toMatchObject({ invoice_needed: 1, payment_check: 2, subscription: 23, payment_unallocated: 3 });
  const invoice = await service.getAllReminders(1, 'invoice');
  expect(invoice.items[0]).toMatchObject({ amount: 70, targetId: 1 });
  const page = await service.getAllReminders(1, 'subscription', 4, 6);
  expect(page).toMatchObject({ total: 23, totalPages: 4, page: 4 });
  expect(page.items.map(i => i.id)).toEqual([19, 20, 21, 22, 23]);
});

it('keeps dashboard balances visible without a date but delivers only the dated one once', async () => {
  const service = reminders();
  const wecom = new WecomService();
  Object.assign(wecom, {
    app: { getApplicationContext: () => ({ getAsync: async () => service }) },
    wecomConfig: { enabled: true, webhookUrl: 'http://127.0.0.1', sections: [{ key: 'tasks', enabled: true }] },
  });
  const messages: string[] = [];
  Object.assign(wecom, { pushToWeCom: async (text: string) => { messages.push(text); } });
  await wecom.triggerPush(1);
  await wecom.triggerPush(1);
  expect(messages[0]).toContain('收款待分配** | PAY-1');
  expect(messages[0]).toContain('¥39.99');
  expect(messages[0]).not.toContain('PAY-2');
  expect(messages[0]).not.toContain('PAY-3');
  expect(messages[1]).not.toContain('收款待分配');
  expect(await reminders().getReminderCount('unallocated', 1)).toBe(3);
});

it('ignores a single occurrence across requests and keeps the same id in other categories', async () => {
  const controller = new ReminderController();
  controller.reminderService = reminders();
  Object.assign(controller, { ctx: { state: { kitId: 1 } } });
  expect(await controller.markAsHandled(6, 'payment_check')).toMatchObject({ success: false });
  expect(await controller.markAsHandled(1, 'payment_check')).toMatchObject({ success: true });
  controller.reminderService = reminders();
  expect(await controller.getReminderCount('check')).toMatchObject({ data: { count: 1 } });
  expect(await controller.getReminderCount('unallocated')).toMatchObject({ data: { count: 3 } });
  expect(await controller.getAllReminders('check', 1, -1)).toMatchObject({ code: 400 });
  await db.query('UPDATE payments SET revision = 2 WHERE id = 1');
  expect(await controller.getReminderCount('check')).toMatchObject({ data: { count: 2 } });
});

it('counts each receipt once by cash date, including advances, without voided legacy invoices', async () => {
  const stats = new StatisticsService();
  const service = reminders();
  Object.assign(stats, {
    invoiceService: { invoiceRepository: service.invoiceRepository },
    paymentService: { paymentRepository: service.paymentRepository },
    contractService: { contractRepository: service.contractRepository },
  });
  const trend = await stats.getMonthlyRevenueTrend(2024, 1);
  expect(trend.map(row => row.payments)).toEqual([80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 40]);
  expect((await stats.getMonthlyRevenueTrend(2024, 2))[0].payments).toBe(200);
  expect((await stats.getMonthlyRevenueTrend(2025, 1))[0].payments).toBe(20);
});
