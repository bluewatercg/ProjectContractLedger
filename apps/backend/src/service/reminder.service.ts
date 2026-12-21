import { Inject, Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Repository } from 'typeorm';
import { Contract } from '../entity/contract.entity';
import { ContractInvoicePlan } from '../entity/contract-invoice-plan.entity';
import { Invoice } from '../entity/invoice.entity';
import { cents, issuedInvoice, completedReceipt } from '../utils/invoice-summary';
import { businessDay } from '../utils/contract-lifecycle';
import { Payment } from '../entity/payment.entity';

import { PaymentPlan } from '../entity/payment-plan.entity';
import { PaymentAllocation } from '../entity/payment-allocation.entity';
import { SubscriptionService } from './subscription.service';

export interface ReminderItem {
  id: number;
  type: 'contract_renewal' | 'contract_fulfillment' | 'invoice_needed'
    | 'payment_collection' | 'payment_plan' | 'payment_unallocated'
    | 'payment_check' | 'subscription';
  category: 'fulfillment' | 'invoice' | 'payment' | 'unallocated' | 'check' | 'subscription';
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  targetId: number;
  targetType: 'contract' | 'invoice' | 'payment' | 'subscription';
  daysUntilDue?: number;
  amount?: number;
  customerName?: string;
  contractNumber?: string;
  contractTitle?: string;
  receiptContracts?: { customerName: string; contractNumber: string; contractTitle: string }[];
  invoiceNumber?: string;
  dueDate?: string;
  actionUrl?: string;
  occurrence?: string;
  progress?: RenewalCollectionProgress;
}

export interface ReminderSummary {
  total: number;
  high: number;
  medium: number;
  low: number;
  items: ReminderItem[];
  counts: Record<string, number>;
  page: number;
  limit: number;
  totalPages: number;
}

export interface RenewalCollectionProgress {
  receivedCount: number;
  receivedCents: number;
  invoicedCents: number;
  outstandingInvoiceCount: number;
  outstandingCents: number;
  uninvoicedPlanCount: number;
  uninvoicedPlanCents: number;
}

const validReceipt = "(payment.invoice_id IS NULL OR EXISTS (SELECT 1 FROM invoices legacy WHERE legacy.id = payment.invoice_id AND legacy.kit_id = payment.kit_id AND legacy.status <> 'cancelled'))";

function day(value: Date | string) {
  return typeof value === 'string' ? value.slice(0, 10) : businessDay(value);
}

function deadline(date: string, today: string) {
  const daysUntilDue = (Date.parse(date) - Date.parse(today)) / 86400000;
  const priority: ReminderItem['priority'] = daysUntilDue <= 0 ? 'high' : daysUntilDue <= 7 ? 'medium' : 'low';
  return { daysUntilDue, priority, dueDate: date };
}

@Provide()
export class ReminderService {
  @InjectEntityModel(Contract)
  contractRepository: Repository<Contract>;

  @InjectEntityModel(Invoice)
  invoiceRepository: Repository<Invoice>;

  @InjectEntityModel(ContractInvoicePlan)
  invoicePlanRepository: Repository<ContractInvoicePlan>;

  @InjectEntityModel(Payment)
  paymentRepository: Repository<Payment>;

  @Inject()
  subscriptionService: SubscriptionService;

  async getAllReminders(kitId: number, type = 'all', page = 1, limit?: number, push = false): Promise<ReminderSummary> {
    if (!Number.isSafeInteger(kitId) || kitId < 1) throw new Error('请选择套账');
    const now = new Date();
    const today = businessDay(now);
    const [contracts, invoices, collections, receipts, subscriptions, events] = await Promise.all([
      this.getContractFulfillmentReminders(kitId, today),
      this.getInvoiceNeededReminders(kitId, today),
      this.getPaymentNeededReminders(kitId, today),
      this.receiptTasks(kitId, today, push),
      this.subscriptionService.getDueSubscriptionsForPush(kitId, now, false),
      this.paymentRepository.query(`SELECT occurrence_key FROM reminder_events WHERE kit_id = ? AND ${push ? "event_type IN ('ignored','pushed')" : "event_type = 'ignored'"}`, [kitId]),
    ]);
    const excluded = new Set(events.map(row => row.occurrence_key));
    const candidates = [...contracts, ...invoices, ...collections, ...receipts];
    for (const sub of subscriptions) {
      if (!sub.current_expiry_date) continue;
      candidates.push({
        id: sub.id, type: 'subscription', category: 'subscription', title: '订阅续费',
        description: sub.name, customerName: sub.owner_name || sub.owner?.full_name || sub.subject,
        targetId: sub.id, targetType: 'subscription', amount: sub.fee == null ? undefined : Number(sub.fee),
        ...deadline(sub.current_expiry_date, today), actionUrl: `/subscriptions/${sub.id}`,
      });
    }
    const counts: Record<string, number> = { all: 0 };
    const items = candidates.filter(item => {
      item.occurrence = `${item.type}:${item.id}:${item.dueDate || ''}:${item.occurrence || ''}`;
      if (excluded.has(item.occurrence)) return false;
      counts.all++;
      counts[item.category] = (counts[item.category] || 0) + 1;
      if (item.type !== item.category) counts[item.type] = (counts[item.type] || 0) + 1;
      return type === 'all' || type === item.category || type === item.type;
    });
    const rank = { high: 0, medium: 1, low: 2 };
    items.sort((a, b) => rank[a.priority] - rank[b.priority] ||
      (a.daysUntilDue ?? Infinity) - (b.daysUntilDue ?? Infinity) ||
      a.type.localeCompare(b.type) || a.id - b.id);
    const total = items.length;
    const size = limit || total || 1;
    const totalPages = Math.ceil(total / size);
    page = Math.min(page, totalPages || 1);
    const visible = limit ? items.slice((page - 1) * size, page * size) : items;
    const expiring = visible.filter(item => item.category === 'fulfillment');
    if (expiring.length) {
      const progress = await this.getRenewalCollectionProgress(kitId, expiring.map(item => item.targetId));
      for (const item of expiring) item.progress = progress.get(item.targetId);
    }
    const summary = { total, counts, page, limit: size, totalPages, items: visible, high: 0, medium: 0, low: 0 };
    for (const item of items) summary[item.priority]++;
    return summary;
  }

  async getReminderCount(type: string, kitId: number) {
    return (await this.getAllReminders(kitId, type, 1, 1)).total;
  }

  async markReminderAsHandled(id: number, type: string, kitId: number, occurrence?: string) {
    const { items } = await this.getAllReminders(kitId, type);
    const item = items.find(row => row.type === type && row.id === id);
    if (!item || (occurrence && occurrence !== item.occurrence)) return false;
    await this.recordEvents(kitId, 'ignored', [item]);
    return true;
  }

  async recordEvents(kitId: number, event: 'ignored' | 'pushed', items: ReminderItem[]) {
    if (!items.length) return;
    await this.paymentRepository.manager.createQueryBuilder().insert().into('reminder_events', ['kit_id', 'event_type', 'occurrence_key'])
      .values(items.map(item => ({ kit_id: kitId, event_type: event, occurrence_key: item.occurrence })))
      .orIgnore().execute();
  }

  async getContractFulfillmentReminders(kitId: number, today = businessDay()): Promise<ReminderItem[]> {
    const contracts = await this.contractRepository.createQueryBuilder('contract')
      .leftJoinAndSelect('contract.customer', 'customer', 'customer.kit_id = contract.kit_id')
      .where('contract.status = :status', { status: 'active' })
      .andWhere('contract.kit_id = :kitId', { kitId })
      .andWhere('contract.renewal_confirmed_at IS NULL')
      .andWhere('(contract.start_date IS NULL OR DATE(contract.start_date) <= :today)', { today })
      .andWhere('NOT EXISTS (SELECT 1 FROM contracts successor WHERE successor.previous_contract_id = contract.id AND successor.kit_id = contract.kit_id)')
      .andWhere('contract.end_date IS NOT NULL').getMany();
    const items: ReminderItem[] = [];
    for (const contract of contracts) {
      const due = deadline(day(contract.end_date), today);
      const renewable = contract.is_renewable;
      if (due.daysUntilDue > (renewable ? Number(contract.renewal_reminder_days || 30) : 15)) continue;
      const title = due.daysUntilDue < 0 ? '合同已到期' : due.daysUntilDue === 0 ? '合同今日到期' : '合同即将到期';
      items.push({
        ...due, id: contract.id, type: renewable ? 'contract_renewal' : 'contract_fulfillment',
        category: 'fulfillment', title, description: contract.title || contract.contract_number,
        targetId: contract.id, targetType: 'contract', amount: Number(contract.total_amount),
        customerName: contract.customer?.name, contractNumber: contract.contract_number,
        contractTitle: contract.title, actionUrl: `/contracts/${contract.id}`,
      });
    }
    return items;
  }

  async getRenewalCollectionProgress(kitId: number, contractIds: number[]) {
    const progress = new Map<number, RenewalCollectionProgress>();
    for (const id of contractIds) progress.set(id, {
      receivedCount: 0, receivedCents: 0, invoicedCents: 0, outstandingInvoiceCount: 0,
      outstandingCents: 0, uninvoicedPlanCount: 0, uninvoicedPlanCents: 0,
    });
    if (!contractIds.length) return progress;
    const [receipts, invoices, plans] = await Promise.all([
      this.paymentRepository.createQueryBuilder('payment')
        .innerJoin(PaymentAllocation, 'a', 'a.payment_id = payment.id AND a.kit_id = payment.kit_id')
        .select('a.contract_id', 'contractId').addSelect('COUNT(DISTINCT payment.id)', 'count')
        .addSelect('SUM(a.amount)', 'received')
        .where("payment.status = 'completed' AND payment.kit_id = :kitId", { kitId })
        .andWhere(validReceipt)
        .andWhere('a.contract_id IN (:...contractIds)', { contractIds })
        .groupBy('a.contract_id').getRawMany(),
      this.invoiceRepository.createQueryBuilder('invoice')
        .leftJoin('invoice.payments', 'payment', completedReceipt)
        .select('invoice.contract_id', 'contractId').addSelect('invoice.total_amount', 'amount')
        .addSelect('invoice.bad_debt_amount', 'badDebt').addSelect('SUM(payment.amount)', 'received')
        .where('invoice.kit_id = :kitId', { kitId }).andWhere(issuedInvoice)
        .andWhere('invoice.contract_id IN (:...contractIds)', { contractIds })
        .groupBy('invoice.id').getRawMany(),
      this.invoicePlanRepository.createQueryBuilder('plan')
        .select('plan.contract_id', 'contractId').addSelect('COUNT(*)', 'count')
        .addSelect('SUM(plan.planned_amount - plan.actual_invoiced_amount)', 'amount')
        .where('plan.kit_id = :kitId', { kitId })
        .andWhere('plan.contract_id IN (:...contractIds)', { contractIds })
        .andWhere("plan.status IN ('pending','partial_invoiced')")
        .andWhere('plan.planned_amount > plan.actual_invoiced_amount')
        .groupBy('plan.contract_id').getRawMany(),
    ]);
    for (const row of receipts) {
      const entry = progress.get(Number(row.contractId));
      entry.receivedCount = Number(row.count);
      entry.receivedCents = cents(row.received);
    }
    for (const row of invoices) {
      const entry = progress.get(Number(row.contractId));
      entry.invoicedCents += cents(row.amount);
      const balance = cents(row.amount) - cents(row.badDebt) - cents(row.received);
      if (balance > 0) {
        entry.outstandingInvoiceCount++;
        entry.outstandingCents += balance;
      }
    }
    for (const row of plans) {
      const entry = progress.get(Number(row.contractId));
      entry.uninvoicedPlanCount = Number(row.count);
      entry.uninvoicedPlanCents = cents(row.amount);
    }
    return progress;
  }

  async getInvoiceNeededReminders(kitId: number, today = businessDay()): Promise<ReminderItem[]> {
    const plans = await this.invoicePlanRepository.createQueryBuilder('plan')
      .innerJoinAndSelect('plan.contract', 'contract', 'contract.kit_id = plan.kit_id')
      .leftJoinAndSelect('contract.customer', 'customer', 'customer.kit_id = plan.kit_id')
      .where('plan.kit_id = :kitId', { kitId })
      .andWhere("contract.status = 'active' AND plan.status IN ('pending','partial_invoiced')")
      .andWhere('plan.planned_invoice_date IS NOT NULL AND plan.planned_amount > plan.actual_invoiced_amount')
      .getMany();
    const items: ReminderItem[] = [];
    for (const plan of plans) {
      const due = deadline(plan.planned_invoice_date, today);
      if (due.daysUntilDue > plan.remind_days_before) continue;
      const amount = (cents(plan.planned_amount) - cents(plan.actual_invoiced_amount)) / 100;
      const contract = plan.contract;
      items.push({
        ...due, id: plan.id, type: 'invoice_needed', category: 'invoice', title: '计划开票',
        description: `${contract.contract_number} · ${plan.phase_name}`, contractNumber: contract.contract_number,
        customerName: contract.customer?.name, contractTitle: contract.title, targetId: contract.id, targetType: 'contract', amount,
        actionUrl: `/invoices/create?contractId=${contract.id}&planId=${plan.id}&amount=${amount}&issueDate=${due.dueDate}`,
      });
    }
    return items;
  }

  async getPaymentNeededReminders(kitId: number, today = businessDay()): Promise<ReminderItem[]> {
    const [plans, invoices] = await Promise.all([
      this.paymentRepository.manager.createQueryBuilder(PaymentPlan, 'plan')
        .innerJoin(Contract, 'contract', 'contract.id = plan.contract_id AND contract.kit_id = plan.kit_id')
        .leftJoin('contract.customer', 'customer', 'customer.kit_id = plan.kit_id')
        .leftJoin(PaymentAllocation, 'a', 'a.plan_id = plan.id AND a.contract_id = plan.contract_id AND a.kit_id = plan.kit_id')
        .leftJoin(Payment, 'payment', `payment.id = a.payment_id AND payment.kit_id = plan.kit_id AND payment.status = 'completed' AND ${validReceipt}`)
        .select('plan.id', 'id').addSelect('plan.contract_id', 'contractId')
        .addSelect('contract.contract_number', 'contractNumber').addSelect('customer.name', 'customerName')
        .addSelect('contract.title', 'contractTitle')
        .addSelect('plan.phase_name', 'phase').addSelect('plan.due_date', 'due')
        .addSelect('plan.planned_amount', 'amount')
        .addSelect('SUM(CASE WHEN payment.id IS NOT NULL THEN a.amount ELSE 0 END)', 'received')
        .where('plan.kit_id = :kitId AND plan.due_date <= :today', { kitId, today })
        .andWhere("contract.status NOT IN ('draft','cancelled')")
        .groupBy('plan.id').addGroupBy('contract.contract_number').addGroupBy('contract.title').addGroupBy('customer.name').getRawMany(),
      this.invoiceRepository.createQueryBuilder('invoice')
        .innerJoinAndSelect('invoice.contract', 'contract', 'contract.kit_id = invoice.kit_id')
        .leftJoinAndSelect('contract.customer', 'customer', 'customer.kit_id = invoice.kit_id')
        .leftJoinAndSelect('invoice.payments', 'payment', completedReceipt)
        .where('invoice.kit_id = :kitId', { kitId }).andWhere(issuedInvoice)
        .andWhere('DATE(invoice.due_date) <= :today', { today })
        .andWhere('NOT EXISTS (SELECT 1 FROM payment_plans pp WHERE pp.contract_id = invoice.contract_id AND pp.kit_id = invoice.kit_id)')
        .getMany(),
    ]);
    const items: ReminderItem[] = [];
    for (const plan of plans) {
      const balance = cents(plan.amount) - cents(plan.received);
      if (balance <= 0) continue;
      items.push({
        ...deadline(day(plan.due), today), id: plan.id, type: 'payment_plan', category: 'payment',
        title: '收款期次到期', description: `${plan.contractNumber} · ${plan.phase}`,
        targetId: plan.contractId, targetType: 'contract', amount: balance / 100,
        customerName: plan.customerName, contractNumber: plan.contractNumber, contractTitle: plan.contractTitle,
        actionUrl: `/contracts/${plan.contractId}`,
      });
    }
    for (const invoice of invoices) {
      const paid = invoice.payments.reduce((sum, row) => sum + cents(row.amount), 0);
      const balance = cents(invoice.total_amount) - cents(invoice.bad_debt_amount) - paid;
      if (balance <= 0) continue;
      const due = deadline(day(invoice.due_date), today);
      items.push({
        ...due, id: invoice.id, type: 'payment_collection', category: 'payment',
        title: due.daysUntilDue < 0 ? '发票逾期' : '发票今日到期', description: invoice.invoice_number,
        targetId: invoice.id, targetType: 'invoice', amount: balance / 100,
        customerName: invoice.contract.customer?.name, invoiceNumber: invoice.invoice_number,
        contractNumber: invoice.contract.contract_number, actionUrl: `/invoices/${invoice.id}`,
      });
    }
    return items;
  }

  private async receiptTasks(kitId: number, today: string, push: boolean) {
    const rows = await this.paymentRepository.createQueryBuilder('payment')
      .leftJoin('payment.allocations', 'a', 'a.kit_id = payment.kit_id')
      .leftJoin('payment.payer_customer', 'customer', 'customer.kit_id = payment.kit_id')
      .leftJoin(Contract, 'contract', 'contract.id = a.contract_id AND contract.kit_id = payment.kit_id')
      .leftJoin('contract.customer', 'owner', 'owner.kit_id = payment.kit_id')
      .select('payment.id', 'id').addSelect('payment.amount', 'amount')
      .addSelect('payment.reference_number', 'reference').addSelect('payment.reminder_date', 'reminder')
      .addSelect('payment.check_status', 'status').addSelect('payment.revision', 'revision')
      .addSelect('COALESCE(customer.name, payment.payer_name)', 'payer')
      .addSelect('contract.contract_number', 'contractNumber').addSelect('contract.title', 'contractTitle')
      .addSelect('owner.name', 'customerName')
      .addSelect('SUM(a.amount)', 'allocated')
      .where("payment.kit_id = :kitId AND payment.status = 'completed'", { kitId })
      .andWhere(validReceipt)
      .groupBy('payment.id').addGroupBy('customer.name').addGroupBy('contract.id')
      .addGroupBy('contract.contract_number').addGroupBy('contract.title').addGroupBy('owner.name')
      .orderBy('payment.id').addOrderBy('contract.id').getRawMany();
    const items: ReminderItem[] = [];
    for (let i = 0; i < rows.length;) {
      const row = rows[i];
      let balance = cents(row.amount);
      const receiptContracts: ReminderItem['receiptContracts'] = [];
      do {
        const part = rows[i++];
        balance -= cents(part.allocated);
        if (part.contractNumber) receiptContracts.push({
          contractNumber: part.contractNumber, contractTitle: part.contractTitle,
          customerName: part.customerName?.trim() || '合同客户未填写',
        });
      } while (rows[i]?.id === row.id);
      const single = receiptContracts.length === 1 ? receiptContracts[0] : undefined;
      const payer = row.payer?.trim();
      const reference = row.reference?.trim();
      const label = [`PAY-${row.id}`];
      if (reference && reference !== label[0]) label.push(reference);
      if (payer && payer !== single?.customerName) label.push(`付款方：${payer}`);
      const base = {
        id: row.id, targetId: row.id, targetType: 'payment' as const,
        description: label.join(' · '), receiptContracts, ...single,
      };
      const date = row.reminder ? day(row.reminder) : undefined;
      if (balance > 0 && (!push || date === today)) {
        items.push({
          ...base, priority: 'low', ...(date ? deadline(date, today) : {}), amount: balance / 100,
          title: '收款待分配', type: 'payment_unallocated', category: 'unallocated',
          actionUrl: `/payments/${row.id}/edit?allocate=1`,
        });
      }
      if (['unchecked', 'rejected'].includes(row.status)) {
        items.push({
          ...base, priority: 'medium', amount: Number(row.amount), occurrence: `${row.revision}:${row.status}`,
          title: row.status === 'rejected' ? '核对退回' : '收款待核对', type: 'payment_check', category: 'check',
          actionUrl: `/reconciliations?paymentId=${row.id}`,
        });
      }
    }
    return items;
  }
}
