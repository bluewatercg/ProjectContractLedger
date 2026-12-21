import { DataSource } from 'typeorm';
import { OperationsReportService } from '../../src/service/operations-report.service';

const fixtures = `WITH contracts(id,kit_id,customer_id,business_category_id,contract_number,title,project_owner,start_date,end_date,status,total_amount,is_renewable,renewal_confirmed_at,non_renewal_decided_at,previous_contract_id) AS (VALUES
(1,1,1,1,'C01','测试合同','王','2023-01-01','2025-01-01','active',230.03,1,NULL,NULL,NULL),
(2,2,1,1,'C02','别的套账','王','2023-01-01','2025-01-01','active',200,1,NULL,NULL,NULL)),
customers(id,kit_id,name) AS (VALUES(1,1,'客户'),(2,1,'代付方')),
business_categories(id,kit_id,name) AS (VALUES(1,1,'服务')),
invoices(id,kit_id,contract_id,invoice_number,total_amount,bad_debt_amount,status,issue_date,due_date) AS (VALUES
(1,1,1,'I01',100.01,0,'paid','2023-02-01','2023-02-11'),
(2,1,1,'I02',100.02,10.01,'sent','2023-02-02','2023-02-12'),
(3,1,1,'I03',999,0,'draft','2023-02-02','2023-02-12'),
(4,2,1,'I04',999,0,'sent','2023-02-02','2023-02-12')),
source(id,kit_id,invoice_id,amount,status,payment_date,payer_customer_id,payment_method,reference_number) AS (VALUES
(1,1,1,120.01,'completed','2023-03-01',2,'bank_transfer','ABC'),
(2,1,2,20.02,'completed','2023-03-01',2,'bank_transfer','ABC'),
(3,1,2,0.01,'completed','2023-03-01',NULL,'bank_transfer','ABC'),
(4,1,2,999,'failed','2023-03-01',2,'bank_transfer','ABC'),
(5,2,2,999,'completed','2023-03-01',2,'bank_transfer','ABC'),
(6,1,NULL,999,'completed','2023-03-01',2,'bank_transfer','ABC')),
payments AS (SELECT *, 'unchecked' check_status, NULL payer_name FROM source),
payment_allocations(kit_id,payment_id,contract_id,invoice_id,amount) AS (VALUES
 (1,1,1,1,120.01),(1,2,1,2,20.02),(1,3,1,2,0.01),(1,4,1,2,999),(2,5,1,2,999),
 (1,6,1,NULL,10.10),(1,6,1,NULL,20.20),(2,6,1,NULL,999)),
contract_invoice_plan(id,kit_id,contract_id,phase_name,planned_invoice_date,planned_amount,actual_invoiced_amount,status) AS (VALUES(1,1,1,'首期','2023-03-01',100.01,50.02,'partial_invoiced')) `;

describe('operations reports', () => {
  const db = new DataSource({ type: 'sqlite', database: ':memory:' });
  const service = new OperationsReportService();
  beforeAll(async () => {
    await db.initialize();
    Object.assign(service, {
      contractRepository: {
        query: (sql: string, args: unknown[]) => db.query(fixtures + sql, args),
      },
    });
  });
  afterAll(() => db.destroy());
  const rows = async (kind: string, filters = {}) =>
    (await service.report(1, { kind, ...filters })).rows;
  it('rejects missing kit and invalid dates', async () => {
    await expect(service.report(0, { kind: 'ledger' })).rejects.toThrow('套账');
    await expect(rows('ledger', { startDate: '2024-02-31' })).rejects.toThrow(
      '日期'
    );
  });
  it('does not offset overdue debt against another invoice overpayment', async () => {
    expect(
      await rows('ledger', {
        customer: '户',
        owner: '王',
        contract: '01',
        category: '服务',
        endDate: '2023-01-01',
      })
    ).toEqual([
      expect.objectContaining({
        billed: 20003,
        received: 17034,
        outstanding: 6998,
        overdue: 6998,
        badDebt: 1001,
        overpaid: 2000,
        unbilled: 3000,
      }),
    ]);
    expect(await rows('ledger', { owner: '李' })).toEqual([]);
  });
  it('reports current open balances for the selected issue period', async () => {
    expect(await rows('aging', { endDate: '2023-02-02' })).toEqual([
      expect.objectContaining({ customer: '客户', outstanding: 6998, over90: 6998, count: 1 }),
    ]);
    expect(await rows('followup')).toEqual([
      expect.objectContaining({ count: 1, outstanding: 6998, owner: '王' }),
    ]);
  });
  it('keeps same-reference transfers separate and sums all allocations once', async () => {
    const receipts = await rows('receipts', {
      startDate: '2023-03-01',
      endDate: '2023-03-01',
    });
    expect(receipts.map(row => row.paymentId)).toEqual([6, 3, 2, 1]);
    expect(receipts[0]).toMatchObject({ received: 99900, unallocated: 96870, contractNumber: 'C01',
      title: '测试合同', customer: '客户', payer: '代付方', status: '待核对' });
    expect(receipts[1]).toMatchObject({ received: 1, customer: '客户', payer: null });
  });
  it('keeps the five aging boundaries distinct and totals by customer', async () => {
    const service = new OperationsReportService();
    const today = new Date(Date.now() + 8 * 3600000);
    Object.assign(service, {
      contractRepository: {
        query: async () => [0, 1, 30, 31, 60, 61, 90, 91].map((late, index) => ({
          customerId: 1,
          customer: '客户',
          gross: index + 1,
          dueDate: new Date(today.getTime() - late * 86400000).toISOString().slice(0, 10),
        })),
      },
    });
    expect((await service.report(1, { kind: 'aging' })).rows).toMatchObject([{
      count: 8, outstanding: 3600, notDue: 100, days1To30: 500,
      days31To60: 900, days61To90: 1300, over90: 800,
    }]);
  });
  it('shows plan execution and renewal candidates', async () => {
    expect(await rows('plans')).toEqual([
      expect.objectContaining({ unbilled: 4999 }),
    ]);
    expect(await rows('renewals')).toEqual([
      expect.objectContaining({ contractId: 1, end: '2025-01-01' }),
    ]);
  });
});
