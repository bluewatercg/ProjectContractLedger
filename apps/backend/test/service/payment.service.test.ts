import { DataSource, EntityManager, EntitySchema } from 'typeorm';
import { Contract } from '../../src/entity/contract.entity';
import { Customer } from '../../src/entity/customer.entity';
import { Invoice } from '../../src/entity/invoice.entity';
import { Payment } from '../../src/entity/payment.entity';
import { PaymentController } from '../../src/controller/payment.controller';
import { ContractService } from '../../src/service/contract.service';
import { PaymentService } from '../../src/service/payment.service';
import { ReportService } from '../../src/service/report.service';
import { StatisticsService } from '../../src/service/statistics.service';
import { PaymentAllocation } from '../../src/entity/payment-allocation.entity';
import { InvoiceReceipt } from '../../src/entity/invoice-receipt.entity';
import { PaymentCheck } from '../../src/entity/payment-check.entity';
import { PaymentPlan } from '../../src/entity/payment-plan.entity';
import { ReconciliationDetail } from '../../src/entity/reconciliation-detail.entity';
import { PaymentPlanService } from '../../src/service/payment-plan.service';
import { UpdatePaymentDto } from '../../src/interface';

const keys = {
  id: { type: Number, primary: true },
  kit_id: { type: Number },
  status: { type: String },
};
const db = new DataSource({
  type: 'sqlite',
  database: ':memory:',
  synchronize: true,
  entities: [
    PaymentCheck,
    new EntitySchema<PaymentPlan>({
      name: 'PaymentPlan', target: PaymentPlan, tableName: 'payment_plans',
      columns: {
        id: { type: Number, primary: true, generated: true },
        kit_id: { type: Number }, contract_id: { type: Number },
        phase_name: { type: String }, due_date: { type: 'date' },
        planned_amount: { type: 'decimal' },
      },
    }),
    new EntitySchema<ReconciliationDetail>({
      name: 'ReconciliationDetail', target: ReconciliationDetail,
      columns: { id: { type: Number, primary: true }, payment_id: { type: Number } },
    }),
    new EntitySchema<InvoiceReceipt>({
      name: 'InvoiceReceipt', target: InvoiceReceipt, tableName: 'invoice_receipts', synchronize: false,
      columns: { ...keys, invoice_id: { type: Number, primary: true }, amount: { type: 'decimal' }, payment_date: { type: Date, nullable: true } },
      relations: { invoice: { type: 'many-to-one', target: 'Invoice', joinColumn: { name: 'invoice_id' } } },
    }),
    new EntitySchema<PaymentAllocation>({
      name: 'PaymentAllocation', target: PaymentAllocation, tableName: 'payment_allocations',
      columns: {
        id: { type: Number, primary: true, generated: true },
        payment_id: { type: Number }, kit_id: { type: Number }, contract_id: { type: Number },
        amount: { type: 'decimal' }, invoice_id: { type: Number, nullable: true }, plan_id: { type: Number, nullable: true },
      },
      relations: {
        payment: { type: 'many-to-one', target:'Payment', joinColumn: { name: 'payment_id' } },
        contract: { type: 'many-to-one', target:'Contract', joinColumn: { name: 'contract_id' } },
        invoice: { type: 'many-to-one', target:'Invoice', joinColumn: { name: 'invoice_id' } },
        plan: { type: 'many-to-one', target:'PaymentPlan', joinColumn: { name: 'plan_id' } },
      },
    }),
    new EntitySchema<Contract>({
      name: 'Contract',
      target: Contract,
      columns: {
        ...keys,
        total_amount: { type: Number },
        end_date: { type: Date },
        renewal_confirmed_at: { type: Date, nullable: true },
        updated_at: { type: Date, nullable: true },
      },
      relations: {
        customer: { type:'many-to-one', target:'Customer', joinColumn:{name:'customer_id'} },
        invoices: {
          type: 'one-to-many',
          target: 'Invoice',
          inverseSide: 'contract',
        },
      },
    }),
    new EntitySchema<Invoice>({
      name: 'Invoice',
      target: Invoice,
      columns: {
        ...keys,
        contract_id: { type: Number },
        total_amount: { type: Number },
      },
      relations: {
        payments: {
          type: 'one-to-many',
          target: 'InvoiceReceipt',
          inverseSide: 'invoice',
        },
        contract: {
          type: 'many-to-one',
          target: 'Contract',
          joinColumn: { name: 'contract_id' },
        },
      },
    }),
    new EntitySchema<Customer>({
      name: 'Customer',
      target: Customer,
      columns: keys,
    }),
    new EntitySchema<Payment>({
      name: 'Payment',
      target: Payment,
      tableName: 'payments',
      columns: {
        ...keys,
        id: { type: Number, primary: true, generated: true },
        status: { type: String, default: 'completed' },
        invoice_id: { type: Number, nullable:true },
        amount: { type: 'decimal' },
        revision: { type: Number, default:1 }, check_status: { type:String,default:'unchecked' },
        created_at: { type: Date, createDate: true },
        payment_date: { type:Date,nullable:true }, payment_method: { type:String,default:'cash' },
        reference_number:{ type:String,nullable:true }, payer_name:{type:String,nullable:true},
        payer_customer_id:{type:Number,nullable:true}, reminder_date: {type:'date',nullable:true},
      },
      relations: {
        invoice: {
          type: 'many-to-one',
          target: 'Invoice',
          joinColumn: { name: 'invoice_id' },
        },
        payer_customer: { type: 'many-to-one', target: 'Customer', joinColumn: { name: 'payer_customer_id' } },
        allocations: { type: 'one-to-many', target: 'PaymentAllocation', inverseSide: 'payment' },
      },
    }),
  ],
});

const service = new PaymentService();
const row = { id: 1, kit_id: 1 };

async function statuses() {
  const invoice = await db.manager.findOneByOrFail(Invoice, row);
  const contract = await db.manager.findOneByOrFail(Contract, row);
  return [invoice.status, contract.status];
}

async function edit(id: number, changes: UpdatePaymentDto) {
  const {revision} = await db.manager.findOneByOrFail(Payment,{id});
  const allocations = changes.amount === undefined ? undefined : [
    { contract_id: 1, invoice_id: 1, amount: changes.amount },
  ];
  return service.updatePayment(id,{ revision, allocations, ...changes },1,9);
}

describe('payment corrections', () => {
  beforeAll(async () => {
    await db.initialize();
    await db.query('CREATE TABLE payment_changes (kit_id INTEGER,payment_id INTEGER,revision INTEGER,changed_by INTEGER,reason TEXT,previous_data TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)');
    await db.query('CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT, username TEXT, email TEXT)');
    await db.query('CREATE TABLE user_kits (user_id INTEGER, kit_id INTEGER, UNIQUE(user_id, kit_id))');
    await db.query(`INSERT INTO users VALUES (9,' 陈会计 ','chen','private@example.com'),
      (10,'  ','cashier',NULL),(11,'其他套账操作人','foreign',NULL)`);
    await db.query('INSERT INTO user_kits VALUES (9,1),(9,2),(10,1),(11,2)');
    await db.query(`CREATE VIEW invoice_receipts AS
      SELECT p.id,p.kit_id,a.invoice_id,SUM(a.amount) amount,p.status,p.payment_date
      FROM payments p JOIN payment_allocations a ON p.id=a.payment_id AND p.kit_id=a.kit_id
      JOIN invoice i ON i.id=a.invoice_id AND i.kit_id=a.kit_id AND i.contract_id=a.contract_id
      GROUP BY p.id,p.kit_id,a.invoice_id`);
    const findOne = EntityManager.prototype.findOne;
    jest
      .spyOn(EntityManager.prototype, 'findOne')
      .mockImplementation(function (this: EntityManager, entity, options) {
        return findOne.call(this, entity, { ...options, lock: undefined });
      });
    service.dataSource = db;
    service.paymentRepository = db.getRepository(Payment);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (db.isInitialized) await db.destroy();
  });

  beforeEach(async () => {
    await db.query('DELETE FROM payment_changes');
    await db.manager.clear(PaymentAllocation);
    await db.manager.clear(PaymentPlan);
    await db.manager.clear(PaymentCheck);
    await db.manager.clear(Payment);
    await db.manager.clear(Invoice);
    await db.manager.save(Contract, {
      ...row,
      status: 'completed',
      total_amount: 100,
      end_date: new Date('2020-01-01'),
    });
    await db.manager.save(Invoice, {
      ...row,
      contract_id: 1,
      status: 'paid',
      total_amount: 100,
    });
    await db.manager.insert(Payment, {
      ...row,
      invoice_id: 1,
      status: 'completed',
      amount: 100,
    });
    await db.manager.insert(PaymentAllocation, { kit_id:1, contract_id:1, payment_id:1, invoice_id:1, amount:100 });
  });

  const receipt = {
    invoice_id: 1,
    amount: 0.01,
    payment_date: '2025-01-01',
    payment_method: 'cash',
  };

  it('keeps history but only resolves display names for members of the receipt kit', async () => {
    await db.query(`INSERT INTO payment_changes (kit_id,payment_id,revision,changed_by,reason,previous_data) VALUES
      (1,1,1,99,'已删除','{}'), (1,1,2,11,'其他套账','{}'), (1,1,3,10,'用户名','{}'),
      (1,1,4,9,'更正','{"amount":100}'), (2,1,5,11,'其他变更','{}')`);
    const { history } = await service.getPaymentById(1, 1);
    expect(history.map((change: { changed_by_name: string | null }) => change.changed_by_name)).toEqual(['陈会计', 'cashier', null, null]);
    expect(history[0]).toEqual({
      revision: 4, changed_by: 9, changed_by_name: '陈会计', created_at: expect.any(String),
      reason: '更正', previous_data: { amount: 100 },
    });
  });

  it.each([0, -1, Infinity, NaN, 0.001])(
    'rejects invalid amount %s',
    async amount => {
      await expect(
        service.createPayment({ ...receipt, amount }, 1)
      ).rejects.toThrow('支付金额');
      await expect(edit(1, { amount })).rejects.toThrow(
        '支付金额'
      );
      expect(await db.manager.count(Payment)).toBe(1);
    }
  );

  it('requires explicit overpayment confirmation before writing', async () => {
    await expect(service.createPayment(receipt, 1)).rejects.toThrow(
      '超收 0.01'
    );
    expect(await db.manager.count(Payment)).toBe(1);
    const confirmed = { ...receipt, confirm_overpayment: true };
    await service.createPayment(confirmed, 1);
    expect(await db.manager.count(Payment)).toBe(2);
  });

  it('excludes self, pending payments and foreign kits when editing', async () => {
    await db.manager.insert(Payment, [
      { ...row, id: 2, invoice_id: 1, status: 'pending', amount: 30 },
      {
        ...row,
        id: 3,
        invoice_id: 1,
        status: 'completed',
        amount: 30,
        kit_id: 2,
      },
    ]);
    await edit(1, { amount: 99.99 });
    await edit(1, { amount: 100 });
    await expect(edit(1, { amount: 101 })).rejects.toThrow(
      '超收 1.00'
    );
    await edit(2, { amount: 50 });
    await expect(
      edit(2, { status: 'completed' })
    ).rejects.toThrow('超收 50.00');
    expect((await db.manager.findOneByOrFail(Payment, { id: 2 })).status).toBe(
      'pending'
    );
  });

  it('keeps a draft until a completed receipt triggers allocation recalculation', async () => {
    await db.manager.update(Invoice, row, { status: 'draft' });
    await db.manager.update(Payment, row, { status: 'pending' });
    const recalcPlansForInvoice = jest.fn();
    Object.assign(service, {
      invoicePlanAllocationService: { recalcPlansForInvoice },
    });
    await edit(1, { amount: 20 });
    expect((await statuses())[0]).toBe('draft');
    expect(recalcPlansForInvoice).not.toHaveBeenCalled();
    await edit(1, { status: 'completed' });
    expect((await statuses())[0]).toBe('sent');
    expect(recalcPlansForInvoice).toHaveBeenCalledWith(
      1,
      expect.any(EntityManager),
      1
    );
  });

  it('does not complete an expired contract when the only receipt is deleted', async () => {
    await db.manager.update(Contract, row, { status: 'active' });
    await expect(service.deletePayment(1, 1, 9)).resolves.toBe(true);
    expect(await statuses()).toEqual(['sent', 'active']);
  });

  it('reopens a completed contract when the last receipt is removed', async () => {
    await service.deletePayment(1, 1, 9);
    expect(await statuses()).toEqual(['sent', 'active']);
  });

  it.each(['failed', 'pending'])(
    'excludes a receipt changed to %s',
    async status => {
      await edit(1, { status });
      expect(await statuses()).toEqual(['sent', 'active']);
    }
  );

  it('reopens on a reduction and completes again on full payment', async () => {
    await edit(1, { amount: 40 });
    expect(await statuses()).toEqual(['sent', 'active']);
    await edit(1, { amount: 100 });
    expect(await statuses()).toEqual(['paid', 'completed']);
  });

  it('settles again when a replacement receipt is created', async () => {
    await service.deletePayment(1, 1, 9);
    expect(await statuses()).toEqual(['sent', 'active']);
    await service.createPayment(
      {
        invoice_id: 1,
        amount: 100,
        payment_date: '2025-01-01',
        payment_method: 'cash',
      },
      1
    );
    expect(await statuses()).toEqual(['paid', 'completed']);
  });

  it('does not count receipts from another kit', async () => {
    await db.manager.insert(Payment, {
      id: 2,
      kit_id: 2,
      invoice_id: 1,
      amount: 100,
      status: 'completed',
    });
    await service.deletePayment(1, 1, 9);
    expect(await statuses()).toEqual(['sent', 'active']);
  });

  it('keeps the invoice paid when other receipts cover it', async () => {
    await db.manager.insert(Payment, {
      ...row,
      id: 2,
      invoice_id: 1,
      status: 'completed',
      amount: 100,
    });
    await db.manager.insert(PaymentAllocation, { kit_id:1, contract_id:1, payment_id:2, invoice_id:1, amount:100 });
    await service.deletePayment(1, 1, 9);
    expect(await statuses()).toEqual(['paid', 'completed']);
  });

  it.each(['cancelled', 'expired_non_renewed'])(
    'preserves contract status %s',
    async status => {
      await db.manager.update(Contract, row, { status });
      await service.deletePayment(1, 1, 9);
      expect(await statuses()).toEqual(['sent', status]);
    }
  );

  it('completes a settled contract on dashboard refresh despite a void invoice', async () => {
    await db.manager.update(Contract, row, { status: 'active' });
    await db.manager.insert(Invoice, {
      ...row,
      id: 2,
      contract_id: 1,
      total_amount: 50,
      status: 'cancelled',
    });
    const contracts = new ContractService();
    contracts.contractRepository = db.getRepository(Contract);
    jest.spyOn(contracts, 'syncCustomerStatus').mockResolvedValue(undefined);
    await contracts.checkAndCompleteEligibleContracts(1);
    expect(await statuses()).toEqual(['paid', 'completed']);
  });

  it('does not let a surplus on another invoice close the contract on dashboard refresh', async () => {
    await db.manager.update(Contract, row, {
      status: 'active',
      total_amount: 200,
    });
    await service.deletePayment(1, 1, 9);
    await db.manager.insert(Invoice, {
      ...row,
      id: 2,
      contract_id: 1,
      total_amount: 100,
      status: 'paid',
    });
    await db.manager.insert(Payment, {
      ...row,
      invoice_id: 2,
      amount: 200,
      status: 'completed',
    });
    const contracts = new ContractService();
    contracts.contractRepository = db.getRepository(Contract);
    jest.spyOn(contracts, 'syncCustomerStatus').mockResolvedValue(undefined);
    await contracts.checkAndCompleteEligibleContracts(1);
    expect(await statuses()).toEqual(['sent', 'active']);
  });

  it('invalidates cached reports when a receipt is removed', async () => {
    const statistics = new StatisticsService();
    statistics.reportService = new ReportService();
    const clearReports = jest.spyOn(statistics.reportService, 'clearCache');
    const payments = new PaymentService();
    payments.dataSource = db;
    payments.statisticsService = statistics;
    await payments.deletePayment(1, 1, 9);
    expect(clearReports).toHaveBeenCalled();
  });

  it('keeps the contract active on the final business day', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      jest.setSystemTime(new Date('2026-10-10T08:00:00Z'));
      await db.manager.update(Contract, row, {
        status: 'active',
        end_date: new Date('2026-10-10'),
      });
      await edit(1, { amount: 100 });
      expect(await statuses()).toEqual(['paid', 'active']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('returns a distinct confirmation code for create and edit', async () => {
    const controller = new PaymentController();
    Object.assign(controller, {
      paymentService: service,
      ctx: { state: { kitId: 1, user: {id: 9} }, request: { body: {} } },
    });
    expect(await controller.createPayment(receipt)).toMatchObject({
      success: false,
      code: 409,
    });
    expect(await controller.updatePayment(1, { revision: 1, amount: 101, allocations: [{ contract_id: 1, invoice_id: 1, amount: 101 }] })).toMatchObject({
      success: false,
      code: 409,
    });
    expect(await controller.updatePayment(1, { revision: 1, amount: 0, allocations: [{ contract_id: 1, invoice_id: 1, amount: 0 }] })).toMatchObject({
      success: false,
      code: 400,
    });
    expect(
      await controller.updatePayment(1, {
        revision: 1, allocations: [{contract_id:1, invoice_id:1, amount:101}],
        amount: 101,
        confirm_overpayment: true,
      })
    ).toMatchObject({ success: true });
  });

  it('keeps an unexpired contract active after full payment', async () => {
    await db.manager.update(Contract, row, {
      status: 'active',
      end_date: new Date('2099-01-01'),
    });
    await edit(1, { amount: 100 });
    expect(await statuses()).toEqual(['paid', 'active']);
  });

  it('keeps an advance once across contracts and groups multiple phases of the same invoice', async () => {
    const plans=new PaymentPlanService(); plans.dataSource=db;
    const payment=await service.createPayment({ amount:50000,payer_name:'付款单位',payment_method:'cash',payment_date:'2026-12-01',reminder_date:'2026-12-18' },1);
    expect(payment).toMatchObject({unallocated_amount:50000,allocated_amount:0,invoice_id:null});
    await db.manager.insert(Contract, { id:2, kit_id:1,status:'active',total_amount:20000,end_date:new Date('2030-01-01') });
    await db.manager.insert(Invoice,[2,3].map(id=>({id,kit_id:1,contract_id:1,total_amount:id===2?15000:10000,status:'sent'})));
    const phase=await plans.save(1,{contract_id:1,phase_name:'首期',planned_amount:20000,due_date:'2026-12-10'});
    const allocations=[{contract_id:1,invoice_id:2,plan_id:phase.id,amount:9000},{contract_id:1,invoice_id:2,amount:6000},{contract_id:1,invoice_id:3,amount:10000},{contract_id:2,amount:20000}];
    const updated=await service.updatePayment(payment.id,{revision:1,allocations},1,9);
    expect(updated).toMatchObject({revision:2,allocated_amount:45000,unallocated_amount:5000,reminder_date:'2026-12-18'});
    expect(await plans.list(1, 1)).toMatchObject([
      { due_date: '2026-12-10', received_amount: 9000 },
    ]);
    expect(await service.getPaymentsByInvoiceId(2,1)).toMatchObject([{id:payment.id,amount:15000}]);
    expect((await service.getPayments({contractId:2},1)).items).toMatchObject([{id:payment.id,amount:50000,allocated_amount:45000}]);
    await expect(service.updatePayment(payment.id,{revision:1,allocations:[]},1,9)).rejects.toThrow('刷新');
    await expect(plans.remove(phase.id,1)).rejects.toThrow('已有收款');
    await expect(plans.save(1,{contract_id:1,phase_name:'首期',planned_amount:8999.99,due_date:'2026-12-10'},phase.id)).rejects.toThrow('已收');
    for(const row of [{contract_id:2,invoice_id:2,amount:10},{contract_id:2,plan_id:phase.id,amount:10},{contract_id:1,amount:50000.01}]) {
      await expect(service.updatePayment(payment.id,{revision:2,allocations:[row]},1,9)).rejects.toThrow();
    }
    expect(await service.getPaymentById(payment.id,1)).toMatchObject({revision:2,allocated_amount:45000});
    await service.updatePayment(payment.id,{revision:2,allocations:[]},1,9);
    expect((await db.manager.findOneByOrFail(Invoice,{id:2})).status).toBe('sent');
    expect(await plans.list(1,1)).toMatchObject([{received_amount:0}]);
    expect((await service.getPayments({unallocated:'true'},1)).items).toMatchObject([{id:payment.id,unallocated_amount:50000}]);
  });

  it('retains a check when assigning funds; correcting the receipt requires a reason and preserves history', async () => {
    await db.manager.update(Payment,row,{check_status:'approved',revision:2});
    await db.manager.insert(PaymentCheck,{kit_id:1,payment_id:1,revision:1,status:'approved',submitted_by:9,submitted_at:new Date(),amount:100,payment_method:'cash'});
    const allocate=[{contract_id:1,amount:80}];
    await service.updatePayment(1,{revision:2,allocations:allocate},1,9);
    expect(await service.getPaymentById(1,1)).toMatchObject({check_status:'approved',revision:3});
    await expect(service.deletePayment(1,1,9)).rejects.toThrow('更正');
    await expect(service.updatePayment(1,{revision:3,amount:90},1,9)).rejects.toThrow('更正说明');
    await service.updatePayment(1,{revision:3,amount:90,correction_reason:'银行回单'},1,9);
    expect(await service.getPaymentById(1,1)).toMatchObject({check_status:'unchecked',revision:4,amount:90,history:[{reason:'银行回单'},{reason:'调整分配或提醒'}]});
    expect(await db.manager.findOneByOrFail(PaymentCheck,{payment_id:1})).toMatchObject({amount:100,revoked_by:9,revoke_reason:'银行回单'});
  });
});
