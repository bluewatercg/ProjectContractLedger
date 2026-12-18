import { DataSource, EntityManager, EntitySchema } from 'typeorm';
import { Contract } from '../../src/entity/contract.entity';
import { Customer } from '../../src/entity/customer.entity';
import { Invoice } from '../../src/entity/invoice.entity';
import { Payment } from '../../src/entity/payment.entity';
import { PaymentAllocation } from '../../src/entity/payment-allocation.entity';
import { ContractService } from '../../src/service/contract.service';
import { CustomerService } from '../../src/service/customer.service';

const customerSchema = new EntitySchema<Customer>({
  name: 'Customer',
  target: Customer,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    name: { type: String },
    contact_person: { type: String, nullable: true },
    phone: { type: String, nullable: true },
    email: { type: String, nullable: true },
    address: { type: String, nullable: true },
    updated_at: { type: 'datetime', nullable: true },
    status: { type: String },
    last_contract_end_date: { type: 'datetime', nullable: true },
    created_at: { type: 'datetime', createDate: true },
  },
  relations: {
    contracts: { type: 'one-to-many', target: 'Contract', inverseSide: 'customer' },
  },
});

const contractSchema = new EntitySchema<Contract>({
  name: 'Contract',
  tableName: 'contracts',
  target: Contract,
  columns: {
    id: { type: Number, primary: true, generated: true },
    kit_id: { type: Number },
    customer_id: { type: Number },
    previous_contract_id: { type: Number, nullable: true },
    contract_type: { type: String, nullable: true },
    created_at: { type: 'datetime', createDate: true },
    contract_number: { type: String, nullable: true },
    title: { type: String, nullable: true },
    project_owner: { type: String, nullable: true },
    status: { type: String, default: 'draft' },
    start_date: { type: 'datetime', nullable: true },
    end_date: { type: 'datetime', nullable: true },
  },
  relations: {
    customer: { type: 'many-to-one', target: 'Customer', joinColumn: { name: 'customer_id' } },
    previousContract: { type: 'many-to-one', target: 'Contract', joinColumn: { name: 'previous_contract_id' } },
    successorContracts: { type: 'one-to-many', target: 'Contract', inverseSide: 'previousContract' },
    invoices: { type: 'one-to-many', target: 'Invoice', inverseSide: 'contract' },
  },
});

const invoiceSchema = new EntitySchema<Invoice>({
  name: 'Invoice',
  target: Invoice,
  columns: { id: { type: Number, primary: true }, contract_id: { type: Number },
    kit_id: { type: Number }, status: { type: String }, total_amount: { type: Number } },
  relations: {
    contract: { type: 'many-to-one', target: 'Contract', joinColumn: { name: 'contract_id' } },
    payments: { type: 'one-to-many', target: 'Payment', inverseSide: 'invoice' },
  },
});

const paymentSchema = new EntitySchema<Payment>({
  name: 'Payment',
  target: Payment,
  columns: { id: { type: Number, primary: true }, invoice_id: { type: Number },
    kit_id: { type: Number }, status: { type: String }, amount: { type: Number } },
  relations: {
    invoice: { type: 'many-to-one', target: 'Invoice', joinColumn: { name: 'invoice_id' } },
  },
});

const allocationSchema = new EntitySchema<PaymentAllocation>({
  name:'PaymentAllocation', target:PaymentAllocation,
  columns:{id:{type:Number,primary:true},kit_id:{type:Number},payment_id:{type:Number},contract_id:{type:Number},amount:{type:Number}},
  relations:{payment:{type:'many-to-one',target:'Payment',joinColumn:{name:'payment_id'}}},
});

describe('customer cooperation status', () => {
  let db: DataSource;
  let service: CustomerService;
  const futureEnd = new Date('2027-05-31T00:00:00.000Z');
  const recentEnd = new Date('2026-11-30T00:00:00.000Z');
  const oldEnd = new Date('2024-12-31T00:00:00.000Z');

  beforeAll(async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-14T04:00:00.000Z'),
      doNotFake: ['nextTick', 'setImmediate'],
    });
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [customerSchema, contractSchema, invoiceSchema, paymentSchema, allocationSchema],
    }).initialize();
    service = new CustomerService();
    service.customerRepository = db.getRepository(Customer);
    service.contractService = new ContractService();
    service.contractService.contractRepository = db.getRepository(Contract);
    await service.customerRepository.insert([
      { id: 1, kit_id: 1, name: '履约中客户', status: 'inactive', last_contract_end_date: oldEnd },
      { id: 2, kit_id: 1, name: '历史客户', status: 'active', last_contract_end_date: futureEnd },
      { id: 3, kit_id: 1, name: '停用客户', status: 'active' },
      { id: 4, kit_id: 1, name: '从未生效', status: 'inactive' },
      { id: 5, kit_id: 2, name: '其他套账客户', status: 'inactive' },
      { id: 6, kit_id: 1, name: '无截止日客户', status: 'inactive' },
    ]);
    await db.getRepository(Contract).insert([
      { id: 1, kit_id: 1, customer_id: 1, status: 'active', end_date: futureEnd },
      { id: 2, kit_id: 1, customer_id: 2, status: 'completed', end_date: recentEnd },
      { id: 3, kit_id: 1, customer_id: 3, status: 'expired_non_renewed', end_date: oldEnd },
      { id: 4, kit_id: 1, customer_id: 4, status: 'draft', end_date: futureEnd },
      { id: 5, kit_id: 1, customer_id: 4, status: 'cancelled', end_date: futureEnd },
      { id: 6, kit_id: 2, customer_id: 2, status: 'active', end_date: futureEnd },
      { id: 7, kit_id: 2, customer_id: 5, status: 'active', end_date: futureEnd },
      { id: 8, kit_id: 1, customer_id: 6, status: 'active' },
    ]);
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    jest.useRealTimers();
  });

  it('finds free-form assignments per contract within the selected kit', async () => {
    const contracts = service.contractService;
    contracts.contractRepository = db.getRepository(Contract);
    const owner = '张三负责销售和回款，李四负责实施';
    await contracts.updateContract(1, { project_owner: owner }, 1);
    await contracts.updateContract(6, { project_owner: '李四负责回款' }, 2);
    const search = () => contracts.getContracts({ search: '李四', sortBy: 'id' }, 1);
    const page = await search();
    expect(page.items.map(item => item.project_owner)).toEqual([owner]);
    await contracts.updateContract(1, { project_owner: null }, 1);
    expect((await search()).total).toBe(0);
  });

  it('keeps different assignments for the same person on two contracts', async () => {
    await db.transaction(async manager => {
      const contracts = new ContractService();
      contracts.contractRepository = manager.getRepository(Contract);
      contracts.customerRepository = manager.getRepository(Customer);
      const data = {
        customer_id: 1,
        total_amount: 100,
        start_date: '2026-01-01',
        end_date: '2026-12-31',
      };
      const first = await contracts.createContract(
        { ...data, title: '项目甲', project_owner: '王五负责实施和回款' }, 1, 1
      );
      const second = await contracts.createContract(
        { ...data, title: '项目乙', project_owner: '王五负责售后' }, 1, 1
      );
      const search = () => contracts.getContracts({ search: '王五', sortBy: 'id', sortOrder: 'ASC' }, 1);
      expect((await search()).items.map(item => item.project_owner)).toEqual([
        '王五负责实施和回款', '王五负责售后',
      ]);
      await contracts.updateContract(first.id, { project_owner: null }, 1);
      expect((await search()).items.map(item => item.id)).toEqual([second.id]);
      await contracts.contractRepository.delete([first.id, second.id]);
    });
  });

  it('links a renewal only once to a valid source in the same customer and kit', async () => {
    const contracts = new ContractService();
    contracts.contractRepository = db.getRepository(Contract);
    contracts.customerRepository = db.getRepository(Customer);
    const data = {
      customer_id: 1, contract_type: 'renewal', title: '新一期', total_amount: 100,
      start_date: '2027-06-01', end_date: '2028-05-31', previous_contract_id: 1,
    };
    // SQLite does not support SELECT FOR UPDATE.
    const findOne = EntityManager.prototype.findOne;
    const lock = jest.spyOn(EntityManager.prototype, 'findOne').mockImplementation(
      function (this: EntityManager, entity, options) {
        return findOne.call(this, entity, { ...options, lock: undefined });
      }
    );
    try {
      await expect(contracts.createContract({ ...data, previous_contract_id: null }, 1, 1)).rejects.toThrow('旧合同');
      await expect(contracts.createContract({ ...data, customer_id: 2 }, 1, 1)).rejects.toThrow('旧合同');
      await expect(contracts.createContract(data, 2, 1)).rejects.toThrow('旧合同');
      await expect(contracts.createContract({ ...data, customer_id: 4, previous_contract_id: 5 }, 1, 1)).rejects.toThrow('旧合同');
      const created = await contracts.createContract(data, 1, 1);
      expect(created).toMatchObject({ status: 'draft', previous_contract_id: 1, title: '新一期' });
      await expect(contracts.getPreviousContractOptions(1, undefined, 1)).resolves.toEqual([]);
      const page = await contracts.getContracts({ customerId: 1, sortBy: 'id', sortOrder: 'ASC' }, 1);
      expect(page.items).toMatchObject([{ id: 1, status: 'active', successorCount: 1 }, { id: created.id, successorCount: 0 }]);
      await expect(contracts.createContract(data, 1, 1)).rejects.toThrow('已续签');
    } finally {
      lock.mockRestore();
      await contracts.contractRepository.delete({ previous_contract_id: 1 });
    }
  });

  it('shows an executing contract and its real end date on the list and detail', async () => {
    const page = await service.getCustomers({ sortBy: 'id', sortOrder: 'ASC' }, 1);
    expect(page.items.map(({ id, status, last_contract_end_date }) => [id, status, last_contract_end_date])).toEqual([
      [1, 'active', futureEnd],
      [2, 'inactive', recentEnd],
      [3, 'inactive', oldEnd],
      [4, 'inactive', null],
      [6, 'active', null],
    ]);
    await expect(service.getCustomerById(1, 1)).resolves.toMatchObject({
      status: 'active',
      last_contract_end_date: futureEnd,
    });
  });

  it('keeps executing customers out of history and paginates the filtered results', async () => {
    const page = await service.getCustomers({ status: 'active', limit: 1, sortBy: 'id', sortOrder: 'ASC' }, 1);
    expect(page.items.map(item => item.id)).toEqual([1]);
    expect(page.total).toBe(2);
    const historical = await service.getCustomers({ status: 'inactive' }, 1);
    expect(historical.items.map(item => item.id)).toEqual([2]);
    const dormant = await service.getCustomers({ status: 'dormant' }, 1);
    expect(dormant.items.map(item => item.id)).toEqual([3]);
    const latest = await service.getCustomers({ sortBy: 'last_contract_end_date', sortOrder: 'DESC', limit: 1 }, 1);
    expect(latest.items.map(item => item.id)).toEqual([1]);
    expect((await service.getCustomersByStatus('active', 1)).map(item => item.id).sort()).toEqual([1, 6]);
    await expect(service.getActiveCustomersCount(1)).resolves.toBe(2);
    await expect(service.getCustomerStats(1)).resolves.toEqual({
      total: 5, active: 2, inactive: 3,
    });
  });

  it('uses the China business day for cooperation, filters and nearest active expiry', async () => {
    jest.setSystemTime(new Date('2026-12-14T16:01:00Z'));
    const today = new Date('2026-12-15');
    const tomorrow = new Date('2026-12-16');
    const states = ['active', 'pending', 'expired', 'conflict', 'draft_pending', 'inactive', 'dormant', 'none'];
    await service.customerRepository.insert(states.map((name, index) => ({
      id: index + 10, kit_id: 3, name, status: 'active',
    })));
    await db.getRepository(Contract).insert([
      { kit_id: 3, customer_id: 10, status: 'active', contract_number: 'TODAY', start_date: today, end_date: today },
      { kit_id: 3, customer_id: 10, status: 'active', end_date: futureEnd },
      { kit_id: 3, customer_id: 10, status: 'draft', end_date: recentEnd },
      { kit_id: 3, customer_id: 11, status: 'active', start_date: tomorrow, end_date: futureEnd },
      { kit_id: 3, customer_id: 12, status: 'active', end_date: new Date('2026-12-14') },
      { kit_id: 3, customer_id: 13, status: 'completed', end_date: futureEnd },
      { kit_id: 3, customer_id: 14, status: 'completed', end_date: oldEnd },
      { kit_id: 3, customer_id: 14, status: 'draft', end_date: futureEnd },
      { kit_id: 3, customer_id: 15, status: 'completed', end_date: new Date('2025-12-15') },
      { kit_id: 3, customer_id: 16, status: 'completed', end_date: new Date('2025-12-14') },
      { kit_id: 3, customer_id: 17, status: 'draft', end_date: tomorrow },
      { kit_id: 3, customer_id: 17, status: 'cancelled', end_date: tomorrow },
      { kit_id: 2, customer_id: 17, status: 'active', end_date: tomorrow },
    ]);
    for (const [index, status] of states.entries()) {
      const expected = { id: index + 10, cooperation_status: status,
        status: index === 0 ? 'active' : 'inactive',
        active_contract_count: index === 0 ? 2 : 0,
        nearest_contract_end_date: index === 0 ? today : null,
      };
      const page = await service.getCustomers({ status }, 3);
      expect(page.total).toBe(1);
      expect(page.items).toMatchObject([expected]);
      expect(await service.getCustomersByStatus(status, 3)).toMatchObject([expected]);
      expect(await service.getCustomerById(index + 10, 3)).toMatchObject(expected);
    }
    expect((await service.getCustomerById(10, 3)).nearest_contract_number).toBe('TODAY');
    expect((await service.getCustomerById(17, 3)).contracts).toHaveLength(2);
    expect((await service.getCustomers({ hasActiveContracts: true }, 3)).items).toMatchObject([{ id: 10 }]);
    expect(await service.getActiveCustomersCount(3)).toBe(1);
    expect(await service.getCustomerStats(3)).toEqual({ total: 8, active: 1, inactive: 7 });
  });

  it('filters unpaid invoices individually and ignores drafts and other kits', async () => {
    await db.getRepository(Invoice).insert([
      { id: 1, kit_id: 1, contract_id: 1, status: 'sent', total_amount: 100 },
      { id: 2, kit_id: 1, contract_id: 2, status: 'overdue', total_amount: 100 },
      { id: 3, kit_id: 1, contract_id: 3, status: 'draft', total_amount: 100 },
      { id: 4, kit_id: 2, contract_id: 8, status: 'sent', total_amount: 100 },
      { id: 5, kit_id: 1, contract_id: 2, status: 'sent', total_amount: 100 },
    ]);
    await db.getRepository(Payment).insert([
      { id: 1, kit_id: 1, invoice_id: 1, status: 'completed', amount: 50 },
      { id: 2, kit_id: 1, invoice_id: 1, status: 'completed', amount: 50 },
      { id: 3, kit_id: 2, invoice_id: 2, status: 'completed', amount: 100 },
      { id: 4, kit_id: 1, invoice_id: 5, status: 'completed', amount: 200 },
    ]);
    await db.getRepository(PaymentAllocation).insert([
      { id: 1, kit_id: 1, payment_id: 4, contract_id: 2, amount: 200 },
      { id: 2, kit_id: 1, payment_id: 3, contract_id: 2, amount: 100 },
    ]);
    const page = await service.getCustomers({ hasUnpaidInvoices: true }, 1);
    expect(page.total).toBe(1);
    expect(page.items).toMatchObject([{ id: 2 }]);
    const detail = await service.getCustomerById(2, 1);
    expect(detail.contracts[0]).toMatchObject({paidAmount: 200, receiptCount: 1});
    expect(detail.contracts[0].invoices.find((invoice: Invoice) => invoice.id === 2).payments).toEqual([]);
  });
});
