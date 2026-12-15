import { DataSource, EntitySchema } from 'typeorm';
import { Contract } from '../../src/entity/contract.entity';
import { Customer } from '../../src/entity/customer.entity';
import { Invoice } from '../../src/entity/invoice.entity';
import { Payment } from '../../src/entity/payment.entity';
import { ContractService } from '../../src/service/contract.service';
import { CustomerService } from '../../src/service/customer.service';

const customerSchema = new EntitySchema<Customer>({
  name: 'Customer',
  target: Customer,
  columns: {
    id: { type: Number, primary: true },
    kit_id: { type: Number },
    name: { type: String },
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
  target: Contract,
  columns: {
    id: { type: Number, primary: true, generated: true },
    kit_id: { type: Number },
    customer_id: { type: Number },
    contract_number: { type: String, nullable: true },
    title: { type: String, nullable: true },
    project_owner: { type: String, nullable: true },
    status: { type: String, default: 'draft' },
    end_date: { type: 'datetime', nullable: true },
  },
  relations: {
    customer: { type: 'many-to-one', target: 'Customer', joinColumn: { name: 'customer_id' } },
    invoices: { type: 'one-to-many', target: 'Invoice', inverseSide: 'contract' },
  },
});

const invoiceSchema = new EntitySchema<Invoice>({
  name: 'Invoice',
  target: Invoice,
  columns: { id: { type: Number, primary: true }, contract_id: { type: Number } },
  relations: {
    contract: { type: 'many-to-one', target: 'Contract', joinColumn: { name: 'contract_id' } },
    payments: { type: 'one-to-many', target: 'Payment', inverseSide: 'invoice' },
  },
});

const paymentSchema = new EntitySchema<Payment>({
  name: 'Payment',
  target: Payment,
  columns: { id: { type: Number, primary: true }, invoice_id: { type: Number } },
  relations: {
    invoice: { type: 'many-to-one', target: 'Invoice', joinColumn: { name: 'invoice_id' } },
  },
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
      entities: [customerSchema, contractSchema, invoiceSchema, paymentSchema],
    }).initialize();
    service = new CustomerService();
    service.customerRepository = db.getRepository(Customer);
    service.contractService = new ContractService();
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
});
