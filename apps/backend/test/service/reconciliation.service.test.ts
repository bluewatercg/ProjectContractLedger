import { readFileSync } from 'fs';
import { resolve } from 'path';
import { DataSource } from 'typeorm';
import { ReconciliationService } from '../../src/service/reconciliation.service';
import { revokeCheck } from '../../src/service/payment-check';
import { Payment } from '../../src/entity/payment.entity';
import { PaymentCheck } from '../../src/entity/payment-check.entity';
import { ReconciliationController } from '../../src/controller/reconciliation.controller';

const service = new ReconciliationService();
const item = (paymentId: number, revision = 1) => ({ paymentId, revision });
const db = new DataSource({
  type: 'sqlite', database: ':memory:', entities: [PaymentCheck], synchronize: true,
});

beforeAll(async () => {
  await db.initialize();
  service.dataSource = db;
  await db.query(`CREATE TABLE kits (id INTEGER PRIMARY KEY, status TEXT, reconciliation_requires_approval INTEGER)`);
  await db.query(`CREATE TABLE user_kits (kit_id INTEGER, user_id INTEGER, can_approve INTEGER)`);
  await db.query(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, full_name TEXT, status TEXT)`);
  await db.query(`CREATE TABLE invoices (id INTEGER PRIMARY KEY, kit_id INTEGER, status TEXT, contract_id INTEGER DEFAULT 10,
    invoice_number TEXT DEFAULT 'INV-11', total_amount NUMERIC DEFAULT 86000, bad_debt_amount NUMERIC DEFAULT 0)`);
  await db.query(`CREATE TABLE business_categories (id INTEGER PRIMARY KEY, kit_id INTEGER, name TEXT)`);
  await db.query(`CREATE TABLE contracts (id INTEGER PRIMARY KEY, kit_id INTEGER, title TEXT, contract_number TEXT, customer_id INTEGER, business_category_id INTEGER)`);
  await db.query(`CREATE TABLE customers (id INTEGER PRIMARY KEY, kit_id INTEGER, name TEXT)`);
  await db.query(`CREATE TABLE payment_allocations (payment_id INTEGER, kit_id INTEGER, contract_id INTEGER, invoice_id INTEGER, amount NUMERIC)`);
  await db.query(`CREATE TABLE invoice_receipts (id INTEGER, kit_id INTEGER, invoice_id INTEGER, amount NUMERIC,
    check_status TEXT, payment_date TEXT, reference_number TEXT, status TEXT)`);
  await db.query(`INSERT INTO business_categories VALUES (20,1,'技术服务'),(21,2,'其他套账分类')`);
  await db.query(`INSERT INTO contracts VALUES (10,1,'维护','CT-10',100,20)`);
  await db.query(`INSERT INTO customers VALUES (100,1,'甲公司')`);
  await db.query(`INSERT INTO payment_allocations VALUES (1,1,10,11,26000)`);
  await db.query(`INSERT INTO invoice_receipts VALUES
    (101,1,11,30000,'exempt','2026-09-01','A','completed'),
    (102,1,11,30000,'approved','2026-10-01','B','completed'),
    (103,2,11,10000,'approved','2026-10-02','X','completed'),
    (104,1,11,2000,'unchecked','2026-10-03','Y','pending'),
    (1,1,11,26000,'unchecked','2026-12-01','A','completed')`);
  await db.query(`CREATE TABLE payments (
    id INTEGER PRIMARY KEY, kit_id INTEGER, invoice_id INTEGER, status TEXT,
    amount NUMERIC, payment_date TEXT, payment_method TEXT, reference_number TEXT,
    payer_name TEXT, payer_customer_id INTEGER, notes TEXT, revision INTEGER DEFAULT 1, check_status TEXT DEFAULT 'unchecked'
  )`);
  await db.query("INSERT INTO kits VALUES (1,'active',1),(2,'active',0),(3,'inactive',0)");
  await db.query(`INSERT INTO users VALUES (1,'one','甲','active'), (2,'two','乙','active'),
    (3,'three','丙','active'),(4,'four','丁','inactive')`);
  await db.query('INSERT INTO user_kits VALUES (1,1,1),(1,2,1),(1,3,0),(1,4,1),(2,3,1),(3,1,1)');
  await db.query("INSERT INTO invoices (id,kit_id,status) VALUES (11,1,'paid'), (12,1,'cancelled'),(13,2,'sent')");
});

beforeEach(async () => {
  await db.query('DELETE FROM payments');
  await db.getRepository(PaymentCheck).clear();
  await db.query(`INSERT INTO payments (id,kit_id,invoice_id,status,amount,payment_date,payment_method,reference_number) VALUES
    (1,1,11,'completed',26000,'2026-12-01','cash','A'),
    (2,1,NULL,'completed',130.25,'2026-12-03','cash','B'),
    (3,1,NULL,'pending',500,'2026-12-10','cash','C'),
    (4,2,NULL,'completed',90,'2026-12-10','cash','D'),
    (5,1,12,'completed',90,'2026-12-10','cash','E'),
    (6,1,13,'completed',90,'2026-12-10','cash','F'),
    (7,1,NULL,'failed',90,'2026-12-10','cash','G')`);
});

afterAll(async () => { await db.destroy(); });

it('shows an outstanding final check on a paid invoice without counting earlier checks or other kits twice', async () => {
  const list = await service.listChecks(1, 3, { status: 'unchecked' });
  expect(list).toMatchObject({ total: 2, requiresApproval: true, canApprove: false, approvers: ['甲', '乙'] });
  expect(list.items).toMatchObject([
    { id: 2, amount: 130.25, links: [] },
    { id: 1, amount: 26000, payer_name: null, links: [
      { customer_name: '甲公司', contract_number: 'CT-10', title: '维护', business_category_name: '技术服务',
        invoice_number: 'INV-11', received: 86000, checked: 60000 },
    ] },
  ]);
  await service.submitChecks(1, 1, { items: [item(1)] });
  expect(await service.listChecks(1, 2, { status: 'pending', keyword: '甲公司' })).toMatchObject({
    total: 1, canApprove: true, items: [{ id: 1, revision: 2, submitter: '甲' }],
  });
  expect(await service.listChecks(1, 2, { paymentId: 4 })).toMatchObject({ total: 0, items: [] });
});

it('keeps the check but does not display an actor from a different kit', async () => {
  await service.submitChecks(1, 1, { items: [item(1)] });
  await db.query('SAVEPOINT actor');
  try {
    await db.query('DELETE FROM user_kits WHERE kit_id=1 AND user_id=1');
    expect(await service.getHistory(1, 1)).toMatchObject([{ submitted_by: 1, submitter: null }]);
    expect((await service.listChecks(1, 2, { paymentId: 1 })).items).toMatchObject([{ submitted_by: 1, submitter: null }]);
  } finally {
    await db.query('ROLLBACK TO actor');
    await db.query('RELEASE actor');
  }
});

it('keeps the payer separate from each allocated customer and excludes other kits', async () => {
  await db.query('SAVEPOINT parties');
  try {
    await db.query(`INSERT INTO customers VALUES (101,1,'乙公司'),(102,2,'外套账客户')`);
    await db.query(`INSERT INTO contracts VALUES (11,1,'服务','CT-11',101,NULL),(12,1,'历史合同','CT-12',102,21)`);
    await db.query(`INSERT INTO payment_allocations VALUES (2,1,10,NULL,10),(2,1,11,NULL,20),
      (2,1,11,NULL,30),(2,1,12,NULL,70.25),(2,2,10,NULL,99)`);
    await db.query(`UPDATE payments SET payer_name='  ', payer_customer_id=100 WHERE id=2`);
    const detail = await service.listChecks(1, 3, { paymentId: 2, keyword: '乙公司' });
    expect(detail).toMatchObject({ total: 1, items: [{ id: 2, amount: 130.25, payer_name: '甲公司', links: [
      { contract_number: 'CT-10', customer_name: '甲公司', business_category_name: '技术服务', amount: 10 },
      { contract_number: 'CT-11', customer_name: '乙公司', business_category_name: null, amount: 50 },
      { contract_number: 'CT-12', customer_name: null, business_category_name: null, amount: 70.25 },
    ] }] });
    await db.query(`UPDATE payments SET payer_name='代付单位', payer_customer_id=NULL WHERE id=2`);
    expect((await service.listChecks(1, 3, { paymentId: 2 })).items[0].payer_name).toBe('代付单位');
  } finally {
    await db.query('ROLLBACK TO parties');
    await db.query('RELEASE parties');
  }
});

it('rejects a repeated submit even with a fresh version and never lets a disabled reviewer act', async () => {
  await service.submitChecks(1, 1, { items: [item(1)] });
  await expect(service.submitChecks(1, 1, { items: [item(1, 2)] })).rejects.toThrow(/重复/);
  await db.query('UPDATE user_kits SET can_approve=0 WHERE kit_id=1 AND user_id=1');
  try {
    await expect(service.reviewCheck(1, 1, 1, { revision: 2, approved: true })).rejects.toThrow(/审批人/);
    await service.reviewCheck(1, 2, 1, { revision: 2, approved: true });
    expect(await service.getHistory(1, 1)).toMatchObject([{ status: 'approved', reviewed_by: 2 }]);
  } finally {
    await db.query('UPDATE user_kits SET can_approve=1 WHERE kit_id=1 AND user_id=1');
  }
});

it('retains the pending attempt on correction and keeps allocation-only revisions approvable', async () => {
  await service.submitChecks(1, 1, { items: [item(1), item(2)] });
  await db.query('UPDATE payments SET revision=3 WHERE id IN (1,2)');
  await service.reviewCheck(1, 2, 1, { revision: 3, approved: true });
  const [payment] = await db.query('SELECT * FROM payments WHERE id=2');
  await db.transaction(async manager => {
    await revokeCheck(manager, payment, 3, '登记金额有误');
    await manager.query("UPDATE payments SET revision=4, check_status='unchecked', amount=120 WHERE id=2");
  });
  await expect(service.reviewCheck(1, 2, 2, { revision: 4, approved: true })).rejects.toThrow();
  await service.submitChecks(1, 1, { items: [item(2, 4)] });
  await service.reviewCheck(1, 2, 2, { revision: 5, approved: true });
  expect(await service.getHistory(1, 2)).toMatchObject([
    { status: 'approved', amount: 120, reviewed_by: 2 },
    { status: 'pending', revoked_by: 3, amount: 130.25, revoke_reason: '登记金额有误' },
  ]);
});

it('checks a paid invoice tail and an unallocated receipt separately without changing arrivals', async () => {
  await service.submitChecks(1, 1, { items: [item(2), item(1)], notes: ' 银行回单 ' });
  expect(await db.query('SELECT id,check_status,revision,amount,status,reference_number FROM payments WHERE id<=2 ORDER BY id')).toEqual([
    { id: 1, check_status: 'pending', revision: 2, amount: 26000, status: 'completed', reference_number: 'A' },
    { id: 2, check_status: 'pending', revision: 2, amount: 130.25, status: 'completed', reference_number: 'B' },
  ]);
  await service.reviewCheck(1, 1, 1, { revision: 2, approved: true, notes: '本人审批' });
  await expect(service.reviewCheck(1, 2, 1, { revision: 2, approved: false })).rejects.toThrow();
  expect(await service.getHistory(1, 1)).toMatchObject([
    { status: 'approved', submitted_by: 1, reviewed_by: 1, notes: '银行回单', review_notes: '本人审批' },
  ]);
  expect(await service.getHistory(1, 2)).toMatchObject([{ status: 'pending', amount: 130.25 }]);
  expect(await service.getHistory(2, 1)).toEqual([]);
  await expect(service.submitChecks(1, 1, { items: [item(1, 3)] })).rejects.toThrow();
  expect(await db.query('SELECT status FROM invoices WHERE id=11')).toEqual([{ status: 'paid' }]);
});

it('allows a fresh attempt after return but rejects stale approvals, disabled and non-designated users', async () => {
  await service.submitChecks(1, 3, { items: [item(1)] });
  for (const user of [3, 4]) {
    await expect(service.reviewCheck(1, user, 1, { revision: 2, approved: true })).rejects.toThrow();
  }
  await service.reviewCheck(1, 2, 1, { revision: 2, approved: false, notes: '补充说明' });
  await service.submitChecks(1, 3, { items: [item(1, 3)], notes: '已补充' });
  await expect(service.reviewCheck(1, 1, 1, { revision: 2, approved: true })).rejects.toThrow();
  await service.reviewCheck(1, 1, 1, { revision: 4, approved: true });
  expect(await service.getHistory(1, 1)).toMatchObject([
    { status: 'approved', reviewed_by: 1, notes: '已补充' },
    { status: 'rejected', reviewed_by: 2, review_notes: '补充说明' },
  ]);
});

it('uses the kit policy and retains approval and correction history', async () => {
  await service.submitChecks(2, 3, { items: [item(4)] });
  const [payment] = await db.query('SELECT * FROM payments WHERE id=4');
  expect(payment.check_status).toBe('exempt');
  await db.transaction(manager => revokeCheck(manager, payment as Payment, 3, '按回单更正'));
  expect(await service.getHistory(2, 4)).toMatchObject([
    { status: 'exempt', revoked_by: 3, revoke_reason: '按回单更正', amount: 90 },
  ]);
});

it('rejects stale versions, duplicates, unpaid, void and cross-kit rows atomically', async () => {
  for (const invalid of [item(1), item(2, 4), item(3), item(4), item(5), item(6), item(7), item(9), item(2, 0)]) {
    await expect(service.submitChecks(1, 1, { items: [item(1), invalid] })).rejects.toThrow();
  }
  await expect(service.submitChecks(2, 1, { items: [item(4)] })).rejects.toThrow();
  expect(await service.getHistory(1, 1)).toEqual([]);
  expect(await db.query('SELECT revision,check_status FROM payments WHERE id=1')).toEqual([{ revision: 1, check_status: 'unchecked' }]);
});

it('cannot inject a kit, approval decision or reviewer through the request body', async () => {
  const controller = new ReconciliationController();
  controller.reconciliationService = service;
  controller.ctx = { state: { kitId: 1, user: { id: 3 } } } as typeof controller.ctx;
  const body = { items: [item(1)], userId: 1, kitId: 2, approved: true };
  expect(await controller.submitChecks(body)).toMatchObject({ success: true });
  expect(await controller.reviewCheck(1, { approved: true, revision: 2 })).toMatchObject({ success: false });
  expect(await service.getHistory(1, 1)).toMatchObject([{ submitted_by: 3, status: 'pending' }]);
  controller.ctx.state.kitId = undefined;
  expect(await controller.submitChecks(body)).toMatchObject({ success: false });
});

it('migrates only precise, approved legacy matches once and leaves revoked or ambiguous receipts alone', async () => {
  const sql = readFileSync(resolve(__dirname, '../../../../database/migrations/007-payment-checks.sql'), 'utf8');
  const dml = sql.split('START TRANSACTION;')[1].split('COMMIT;')[0].split(';').filter(part => part.trim());
  await db.query(`CREATE TABLE reconciliations (id INTEGER PRIMARY KEY, kit_id INTEGER, invoice_id INTEGER, paid_amount NUMERIC,
    status TEXT, approval_status TEXT, reconciled_by INTEGER, reconciled_at TEXT, approved_by INTEGER, approved_at TEXT, notes TEXT)`);
  await db.query(`CREATE TABLE reconciliation_details (id INTEGER PRIMARY KEY, reconciliation_id INTEGER, payment_id INTEGER,
    is_matched INTEGER, payment_amount NUMERIC, payment_date TEXT, payment_method TEXT, reference_number TEXT)`);
  await db.query(`INSERT INTO reconciliations VALUES (31,1,11,26000,'matched','approved',1,'2026-12-01',2,'2026-12-02','历史凭证')`);
  await db.query(`INSERT INTO reconciliation_details VALUES (91,31,1,1,26000,'2026-12-01','cash','A')`);
  const migrate = () => db.transaction(async manager => {
    for (const statement of dml) await manager.query(statement);
  });
  for (const change of [
    'INSERT INTO reconciliation_details SELECT 92,31,1,1,26000,\'2026-12-01\',\'cash\',\'A\'',
    "UPDATE reconciliations SET approval_status='pending'",
    "UPDATE reconciliations SET approval_status='rejected'",
    "UPDATE reconciliations SET approved_at='2026-11-01'",
    'UPDATE reconciliations SET kit_id=2',
    'UPDATE reconciliation_details SET payment_amount=25000',
    "UPDATE reconciliation_details SET payment_method='bank_transfer'",
    "UPDATE reconciliation_details SET payment_method='CASH'",
    "UPDATE reconciliation_details SET reference_number='a'",
    'UPDATE reconciliation_details SET is_matched=0',
    "UPDATE payments SET status='pending' WHERE id=1",
    "UPDATE invoices SET status='cancelled' WHERE id=11",
  ]) {
    await db.query('SAVEPOINT scenario');
    try {
      await db.query(change);
      for (const statement of dml) await db.query(statement);
      expect(await service.getHistory(1, 1)).toEqual([]);
      expect(await db.query('SELECT check_status FROM payments WHERE id=1')).toEqual([{ check_status: 'unchecked' }]);
    } finally {
      await db.query('ROLLBACK TO scenario');
      await db.query('RELEASE scenario');
    }
  }
  await migrate();
  await migrate();
  expect(await service.getHistory(1, 1)).toMatchObject([
    { status: 'approved', legacy_reconciliation_id: 31, reviewed_by: 2, amount: 26000, notes: '历史凭证' },
  ]);
  const [payment] = await db.query('SELECT * FROM payments WHERE id=1');
  expect(payment).toMatchObject({ check_status: 'approved', revision: 2 });
  await db.transaction(manager => revokeCheck(manager, payment, 3, '更正凭据'));
  await db.query("UPDATE payments SET check_status='unchecked', revision=3 WHERE id=1");
  await migrate();
  expect(await db.query('SELECT check_status FROM payments WHERE id=1')).toEqual([{ check_status: 'unchecked' }]);
  expect(await db.query('SELECT notes FROM reconciliations')).toEqual([{ notes: '历史凭证' }]);
});
