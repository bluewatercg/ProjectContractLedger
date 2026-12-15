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
          target: 'Payment',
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
      columns: {
        ...keys,
        id: { type: Number, primary: true, generated: true },
        status: { type: String, default: 'completed' },
        invoice_id: { type: Number },
        amount: { type: Number },
      },
      relations: {
        invoice: {
          type: 'many-to-one',
          target: 'Invoice',
          joinColumn: { name: 'invoice_id' },
        },
        payer_customer: { type: 'many-to-one', target: 'Customer' },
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

describe('payment corrections', () => {
  beforeAll(async () => {
    await db.initialize();
    const findOne = EntityManager.prototype.findOne;
    jest
      .spyOn(EntityManager.prototype, 'findOne')
      .mockImplementation(function (this: EntityManager, entity, options) {
        return findOne.call(this, entity, { ...options, lock: undefined });
      });
    service.dataSource = db;
    service.paymentRepository = db.getRepository(Payment);
    service.invoiceRepository = db.getRepository(Invoice);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (db.isInitialized) await db.destroy();
  });

  beforeEach(async () => {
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
  });

  const receipt = {
    invoice_id: 1,
    amount: 0.01,
    payment_date: '2025-01-01',
    payment_method: 'cash',
  };

  it.each([0, -1, Infinity, NaN, 0.001])(
    'rejects invalid amount %s',
    async amount => {
      await expect(
        service.createPayment({ ...receipt, amount }, 1)
      ).rejects.toThrow('支付金额');
      await expect(service.updatePayment(1, { amount }, 1)).rejects.toThrow(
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
    await service.updatePayment(1, { amount: 99.99 }, 1);
    await service.updatePayment(1, { amount: 100 }, 1);
    await expect(service.updatePayment(1, { amount: 101 }, 1)).rejects.toThrow(
      '超收 1.00'
    );
    await service.updatePayment(2, { amount: 50 }, 1);
    await expect(
      service.updatePayment(2, { status: 'completed' }, 1)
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
    await service.updatePayment(1, { amount: 20 }, 1);
    expect((await statuses())[0]).toBe('draft');
    expect(recalcPlansForInvoice).not.toHaveBeenCalled();
    await service.updatePayment(1, { status: 'completed' }, 1);
    expect((await statuses())[0]).toBe('sent');
    expect(recalcPlansForInvoice).toHaveBeenCalledWith(
      1,
      expect.any(EntityManager),
      1
    );
  });

  it('does not complete an expired contract when the only receipt is deleted', async () => {
    await db.manager.update(Contract, row, { status: 'active' });
    await expect(service.deletePayment(1, 1)).resolves.toBe(true);
    expect(await statuses()).toEqual(['sent', 'active']);
  });

  it('reopens a completed contract when the last receipt is removed', async () => {
    await service.deletePayment(1, 1);
    expect(await statuses()).toEqual(['sent', 'active']);
  });

  it.each(['failed', 'pending'])(
    'excludes a receipt changed to %s',
    async status => {
      await service.updatePayment(1, { status }, 1);
      expect(await statuses()).toEqual(['sent', 'active']);
    }
  );

  it('reopens on a reduction and completes again on full payment', async () => {
    await service.updatePayment(1, { amount: 40 }, 1);
    expect(await statuses()).toEqual(['sent', 'active']);
    await service.updatePayment(1, { amount: 100 }, 1);
    expect(await statuses()).toEqual(['paid', 'completed']);
  });

  it('settles again when a replacement receipt is created', async () => {
    await service.deletePayment(1, 1);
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
    await service.deletePayment(1, 1);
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
    await service.deletePayment(1, 1);
    expect(await statuses()).toEqual(['paid', 'completed']);
  });

  it.each(['cancelled', 'expired_non_renewed'])(
    'preserves contract status %s',
    async status => {
      await db.manager.update(Contract, row, { status });
      await service.deletePayment(1, 1);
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
    await service.deletePayment(1, 1);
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
    await payments.deletePayment(1, 1);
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
      await service.updatePayment(1, { amount: 100 }, 1);
      expect(await statuses()).toEqual(['paid', 'active']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('returns a distinct confirmation code for create and edit', async () => {
    const controller = new PaymentController();
    Object.assign(controller, {
      paymentService: service,
      ctx: { state: { kitId: 1 }, request: { body: {} } },
    });
    expect(await controller.createPayment(receipt)).toMatchObject({
      success: false,
      code: 409,
    });
    expect(await controller.updatePayment(1, { amount: 101 })).toMatchObject({
      success: false,
      code: 409,
    });
    expect(await controller.updatePayment(1, { amount: 0 })).toMatchObject({
      success: false,
      code: 400,
    });
    expect(
      await controller.updatePayment(1, {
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
    await service.updatePayment(1, { amount: 100 }, 1);
    expect(await statuses()).toEqual(['paid', 'active']);
  });
});
