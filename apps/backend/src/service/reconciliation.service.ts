import { Provide } from '@midwayjs/core';
import { InjectDataSource, InjectEntityModel } from '@midwayjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { Payment } from '../entity/payment.entity';
import { PaymentCheck } from '../entity/payment-check.entity';
import { Reconciliation } from '../entity/reconciliation.entity';
import { businessDay } from '../utils/contract-lifecycle';
import { cents } from '../utils/invoice-summary';
import { receiptId } from '../utils/receipt';
import { lockRows } from './payment-check';

interface CheckItem {
  paymentId: number;
  revision: number;
}

export interface CheckQuery {
  page?: number;
  pageSize?: number;
  paymentId?: number;
  keyword?: string;
  status?: string;
  method?: string;
  approval?: string;
}

function pagination(query: CheckQuery) {
  const page = receiptId(Number(query.page ?? 1));
  const limit = Math.min(100, receiptId(Number(query.pageSize ?? 20)));
  return { page, limit, offset: (page - 1) * limit };
}

function note(value?: string) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || value.length > 500) throw new Error('备注最多 500 字');
  return value.trim() || null;
}

const eligible = `payment.status = 'completed' AND (payment.invoice_id IS NULL OR
  EXISTS (SELECT 1 FROM invoices i WHERE i.id = payment.invoice_id
    AND i.kit_id = payment.kit_id AND i.status <> 'cancelled'))`;

async function policy(manager: EntityManager, kitId: number, userId: number, lock = false) {
  const suffix = lock ? lockRows(manager) : '';
  const [kit] = await manager.query(
    `SELECT reconciliation_requires_approval FROM kits WHERE id = ? AND status = 'active'${suffix}`,
    [receiptId(kitId)]
  );
  if (!kit) throw new Error('套账不存在或已停用');
  const members: { id: number; name: string; can_approve: number }[] = await manager.query(
    `SELECT u.id, COALESCE(NULLIF(u.full_name, ''), u.username) AS name, uk.can_approve
     FROM user_kits uk JOIN users u ON u.id = uk.user_id AND u.status = 'active'
     WHERE uk.kit_id = ? AND (uk.user_id = ? OR uk.can_approve = 1) ORDER BY u.id${suffix}`,
    [kitId, receiptId(userId)]
  );
  const actor = members.find(u => u.id === userId);
  if (!actor) throw new Error('无权访问该套账');
  return {
    requiresApproval: !!kit.reconciliation_requires_approval,
    canApprove: !!actor.can_approve,
    approvers: members.filter(u => u.can_approve).map(u => u.name),
  };
}

async function lockPayment(manager: EntityManager, kitId: number, item: CheckItem) {
  const [payment]: Payment[] = await manager.query(
    `SELECT payment.* FROM payments payment WHERE payment.kit_id = ? AND payment.id = ?
     AND ${eligible}${lockRows(manager)}`, [kitId, receiptId(item.paymentId)]
  );
  if (!payment) throw new Error('收款不存在、尚未到账或发票已作废');
  if (payment.revision !== receiptId(item.revision)) {
    throw new Error(`PAY-${payment.id} 已变更，请刷新后重新核对`);
  }
  return payment;
}

async function setStatus(manager: EntityManager, payment: Payment, status: PaymentCheck['status']) {
  await manager.query(
    'UPDATE payments SET check_status = ?, revision = revision + 1 WHERE kit_id = ? AND id = ?',
    [status, payment.kit_id, payment.id]
  );
}

@Provide()
export class ReconciliationService {
  @InjectEntityModel(Reconciliation)
  reconciliationRepository: Repository<Reconciliation>;

  @InjectEntityModel(Payment)
  paymentRepository: Repository<Payment>;

  @InjectDataSource()
  dataSource: DataSource;

  async submitChecks(kitId: number, userId: number, body: { items: CheckItem[]; notes?: string }) {
    if (!Array.isArray(body?.items) || !body.items.length || body.items.length > 100) {
      throw new Error('请选择 1 至 100 笔收款');
    }
    const notes = note(body.notes);
    const items = body.items.map(row => ({
      paymentId: receiptId(row?.paymentId), revision: receiptId(row?.revision),
    })).sort((a, b) => a.paymentId - b.paymentId);
    if (items.some((item, i) => item.paymentId === items[i - 1]?.paymentId)) {
      throw new Error('请勿重复选择同一笔收款');
    }
    return this.dataSource.transaction(async manager => {
      const { requiresApproval, approvers } = await policy(manager, kitId, userId, true);
      if (requiresApproval && !approvers.length) throw new Error('本套账未指定有效审批人');
      const status = requiresApproval ? 'pending' : 'exempt';
      const submittedAt = new Date();
      for (const item of items) {
        const payment = await lockPayment(manager, kitId, item);
        if (!['unchecked', 'rejected'].includes(payment.check_status)) {
          throw new Error(`PAY-${payment.id} 已提交核对，请勿重复操作`);
        }
        await manager.insert(PaymentCheck, {
          kit_id: kitId, payment_id: payment.id, revision: payment.revision, status,
          amount: payment.amount, payment_date: payment.payment_date,
          payment_method: payment.payment_method, reference_number: payment.reference_number,
          payer_name: payment.payer_name, payer_customer_id: payment.payer_customer_id,
          submitted_by: userId, submitted_at: submittedAt, notes,
        });
        await setStatus(manager, payment, status);
      }
      return { status, count: items.length };
    });
  }

  async reviewCheck(kitId: number, userId: number, paymentId: number,
    body: { revision: number; approved: boolean; notes?: string }) {
    if (typeof body?.approved !== 'boolean') throw new Error('请选择通过或退回');
    const notes = note(body.notes);
    return this.dataSource.transaction(async manager => {
      const { canApprove } = await policy(manager, kitId, userId, true);
      if (!canApprove) throw new Error('仅本套账指定且有权限的审批人可审批');
      const payment = await lockPayment(manager, kitId, { paymentId, revision: body.revision });
      if (payment.check_status !== 'pending') throw new Error('该收款不在待审批状态');
      const status = body.approved ? 'approved' : 'rejected';
      const result = await manager.update(PaymentCheck, {
        kit_id: kitId, payment_id: paymentId, status: 'pending', revoked_at: IsNull(),
      }, {
        status, reviewed_at: new Date(), reviewed_by: userId, review_notes: notes,
      });
      if (result.affected !== 1) throw new Error('待审批记录已变更，请刷新后重试');
      await setStatus(manager, payment, status);
      return { status };
    });
  }

  async getHistory(kitId: number, paymentId: number) {
    return this.dataSource.query(
      `SELECT h.*, COALESCE(NULLIF(s.full_name,''), s.username) AS submitter,
          COALESCE(NULLIF(r.full_name,''), r.username) AS reviewer,
          COALESCE(NULLIF(v.full_name,''), v.username) AS revoker
       FROM payment_checks h JOIN payments p ON p.kit_id=h.kit_id AND p.id=h.payment_id
       LEFT JOIN users s ON s.id=h.submitted_by
       LEFT JOIN users r ON r.id=h.reviewed_by
       LEFT JOIN users v ON v.id=h.revoked_by
       WHERE h.kit_id=? AND h.payment_id=? ORDER BY h.id DESC`,
      [receiptId(kitId), receiptId(paymentId)]
    );
  }

  async getReconciliationStats(kitId: number) {
    const year = Number(businessDay().slice(0, 4));
    const result = await this.paymentRepository.createQueryBuilder('payment')
      .select('COUNT(*)', 'total')
      .addSelect("SUM(CASE WHEN payment.check_status IN ('approved','exempt') THEN 1 ELSE 0 END)", 'checked')
      .addSelect("SUM(CASE WHEN payment.check_status = 'pending' THEN 1 ELSE 0 END)", 'pending')
      .addSelect('SUM(CASE WHEN payment.payment_date >= :start AND payment.payment_date < :end THEN 1 ELSE 0 END)', 'thisYear')
      .where('payment.kit_id = :kitId', { kitId: receiptId(kitId) })
      .andWhere(eligible)
      .setParameters({ start: `${year}-01-01`, end: `${year + 1}-01-01` })
      .getRawOne();
    const total = Number(result.total);
    const checked = Number(result.checked);
    const pending = Number(result.pending);
    return { total, checked, pending, unchecked: total - checked - pending, thisYear: Number(result.thisYear) };
  }

  async listChecks(kitId: number, userId: number, query: CheckQuery) {
    for (const value of [query.keyword, query.method, query.status, query.approval]) {
      if (value !== undefined && (typeof value !== 'string' || value.length > 200)) {
        throw new Error('核对筛选条件无效');
      }
    }
    const { offset, limit } = pagination(query);
    const settings = await policy(this.dataSource.manager, kitId, userId);
    const params: (number | string)[] = [kitId];
    let from = `FROM payments payment
      LEFT JOIN customers payer ON payer.id=payment.payer_customer_id AND payer.kit_id=payment.kit_id
      LEFT JOIN payment_checks h ON h.kit_id=payment.kit_id AND h.payment_id=payment.id
        AND h.id=(SELECT MAX(x.id) FROM payment_checks x WHERE x.payment_id=payment.id AND x.kit_id=payment.kit_id)
        AND h.revoked_at IS NULL AND h.status=payment.check_status
      WHERE payment.kit_id=? AND ${eligible}`;
    if (query.paymentId !== undefined) {
      from += ' AND payment.id=?';
      params.push(receiptId(Number(query.paymentId)));
    }
    if (query.status === 'unchecked') from += " AND payment.check_status IN ('unchecked','rejected')";
    else if (query.status === 'checked') from += " AND payment.check_status IN ('approved','exempt')";
    else if (query.status) {
      from += ' AND payment.check_status=?';
      params.push(query.status);
    }
    if (query.method) {
      from += ' AND payment.payment_method=?';
      params.push(query.method);
    }
    if (query.approval === 'self') from += ' AND h.reviewed_by=h.submitted_by';
    if (query.approval === 'other') from += ' AND h.reviewed_by<>h.submitted_by';
    if (query.approval === 'exempt') from += " AND payment.check_status='exempt'";
    const keyword = query.keyword?.trim();
    if (keyword) {
      const pattern = `%${keyword}%`;
      from += ` AND (payment.id=? OR payment.reference_number LIKE ? OR payment.payer_name LIKE ? OR payer.name LIKE ?
        OR EXISTS (SELECT 1 FROM payment_allocations a
          JOIN contracts c ON c.id=a.contract_id AND c.kit_id=a.kit_id
          LEFT JOIN invoices i ON i.id=a.invoice_id AND i.kit_id=a.kit_id AND i.contract_id=c.id
          LEFT JOIN customers customer ON customer.id=c.customer_id AND customer.kit_id=a.kit_id
          WHERE a.kit_id=payment.kit_id AND a.payment_id=payment.id
          AND (i.invoice_number LIKE ? OR c.contract_number LIKE ? OR customer.name LIKE ?)))`;
      const id = Number(keyword.replace(/^PAY-/i, ''));
      params.push(Number.isSafeInteger(id) ? id : 0, pattern, pattern, pattern, pattern, pattern, pattern);
    }
    const [{ total }] = await this.dataSource.query(`SELECT COUNT(*) AS total ${from}`, params);
    const rows = await this.dataSource.query(
      `SELECT payment.id, payment.payment_date, payment.amount, payment.payment_method,
        payment.check_status, payment.revision, payment.reference_number, payment.notes,
        COALESCE(NULLIF(TRIM(payment.payer_name),''),NULLIF(TRIM(payer.name),'')) AS payer_name,
        h.id AS check_id, h.submitted_by, h.reviewed_by, h.notes AS check_notes, h.review_notes,
        (SELECT COALESCE(NULLIF(s.full_name,''), s.username) FROM users s WHERE s.id=h.submitted_by) AS submitter,
        (SELECT COALESCE(NULLIF(r.full_name,''), r.username) FROM users r WHERE r.id=h.reviewed_by) AS reviewer
       ${from} ORDER BY payment.payment_date DESC, payment.id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const items = await this.withAllocations(kitId, rows);
    return { items, total: Number(total), ...settings };
  }

  private async withAllocations(kitId: number, rows: Payment[]) {
    if (!rows.length) return [];
    const links = await this.dataSource.query(
      `SELECT a.payment_id, c.id AS contract_id, c.contract_number, c.title,
          NULLIF(TRIM(b.name),'') AS business_category_name,
          NULLIF(TRIM(customer.name),'') AS customer_name, i.id AS invoice_id,
          i.invoice_number, i.total_amount, i.bad_debt_amount, SUM(a.amount) AS amount
       FROM payment_allocations a
       JOIN contracts c ON c.id=a.contract_id AND c.kit_id=a.kit_id
       LEFT JOIN customers customer ON customer.id=c.customer_id AND customer.kit_id=c.kit_id
       LEFT JOIN business_categories b ON b.id=c.business_category_id AND b.kit_id=c.kit_id
       LEFT JOIN invoices i ON i.id=a.invoice_id AND i.kit_id=a.kit_id AND i.contract_id=c.id AND i.status<>'cancelled'
       WHERE a.kit_id=? AND a.payment_id IN (${rows.map(() => '?').join(',')})
       GROUP BY a.payment_id, c.id, c.contract_number, c.title, b.name, customer.name, i.id, i.invoice_number, i.total_amount, i.bad_debt_amount
       ORDER BY a.payment_id, c.id, i.id`,
      [kitId, ...rows.map(row => row.id)]
    );
    const invoiceIds = new Set<number>();
    for (const link of links) if (link.invoice_id) invoiceIds.add(link.invoice_id);
    const peers = invoiceIds.size ? await this.dataSource.query(
      `SELECT id, invoice_id, amount, check_status, payment_date, reference_number FROM invoice_receipts
       WHERE kit_id=? AND status='completed' AND invoice_id IN (${Array.from(invoiceIds, () => '?').join(',')})
       ORDER BY payment_date, id`, [kitId, ...invoiceIds]
    ) : [];
    const progress = new Map<number, { received: number; checked: number; receipts: Payment[] }>();
    for (const peer of peers) {
      const group = progress.get(peer.invoice_id) || { received: 0, checked: 0, receipts: [] };
      group.received += cents(peer.amount);
      if (['approved', 'exempt'].includes(peer.check_status)) group.checked += cents(peer.amount);
      group.receipts.push(peer);
      progress.set(peer.invoice_id, group);
    }
    const byPayment = new Map<number, typeof links>();
    for (const link of links) {
      const group = progress.get(link.invoice_id);
      if (group) {
        link.received = group.received / 100;
        link.checked = group.checked / 100;
        link.receipts = group.receipts;
      }
      const bucket = byPayment.get(link.payment_id) || [];
      bucket.push(link);
      byPayment.set(link.payment_id, bucket);
    }
    return rows.map(row => ({ ...row, links: byPayment.get(row.id) || [] }));
  }

  private legacy(kitId: number) {
    return this.reconciliationRepository.createQueryBuilder('reconciliation')
      .leftJoinAndSelect('reconciliation.invoice', 'invoice', 'invoice.kit_id=:kitId')
      .leftJoinAndSelect('invoice.contract', 'contract', 'contract.kit_id=:kitId')
      .leftJoinAndSelect('contract.customer', 'customer', 'customer.kit_id=:kitId')
      .leftJoin('reconciliation.reconciledByUser', 'submitter')
      .leftJoin('reconciliation.approvedByUser', 'reviewer')
      .addSelect(['submitter.id', 'submitter.username', 'submitter.full_name',
        'reviewer.id', 'reviewer.username', 'reviewer.full_name'])
      .where('reconciliation.kit_id=:kitId', { kitId: receiptId(kitId) });
  }

  async getReconciliations(params: CheckQuery & {
    kitId: number; approvalStatus?: string; startDate?: string; endDate?: string;
  }) {
    const { offset, limit } = pagination(params);
    const query = this.legacy(params.kitId);
    if (params.status) query.andWhere('reconciliation.status=:status', { status: params.status });
    if (params.approvalStatus) query.andWhere('reconciliation.approval_status=:approval', { approval: params.approvalStatus });
    if (params.startDate) query.andWhere('reconciliation.reconciled_at>=:start', { start: params.startDate });
    if (params.endDate) query.andWhere('reconciliation.reconciled_at<=:end', { end: params.endDate });
    const [items, total] = await query.orderBy('reconciliation.id', 'DESC').skip(offset).take(limit).getManyAndCount();
    return { items, total };
  }

  async getReconciliationById(id: number, kitId: number) {
    const record = await this.legacy(kitId)
      .leftJoinAndSelect('reconciliation.details', 'detail',
        `EXISTS (SELECT 1 FROM payments p WHERE p.id=detail.payment_id AND p.kit_id=:kitId)`)
      .andWhere('reconciliation.id=:id', { id: receiptId(id) }).getOne();
    if (!record) throw new Error('对账记录不存在');
    return record;
  }
}
