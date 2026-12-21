import { Provide, Inject } from '@midwayjs/core';
import { InjectEntityModel, InjectDataSource } from '@midwayjs/typeorm';
import { Repository, DataSource, EntityManager, Not } from 'typeorm';
import { Payment } from '../entity/payment.entity';
import { InvoiceReceipt } from '../entity/invoice-receipt.entity';
import { PaymentAllocation } from '../entity/payment-allocation.entity';
import { PaymentCheck } from '../entity/payment-check.entity';
import { ReconciliationDetail } from '../entity/reconciliation-detail.entity';
import { PaymentPlan } from '../entity/payment-plan.entity';
import { revokeCheck } from './payment-check';
import { cents } from '../utils/invoice-summary';
import { allocationRows, positiveAmount, receiptDate, receiptId } from '../utils/receipt';
import { Invoice } from '../entity/invoice.entity';
import { Contract } from '../entity/contract.entity';
import { Customer } from '../entity/customer.entity';
import {
  CreatePaymentDto,
  UpdatePaymentDto,
  PaginationQuery,
  PaymentAllocationDto,
} from '../interface';
import { businessDay } from '../utils/contract-lifecycle';
import { DateUtil } from '../utils/date.util';
import { InvoicePlanAllocationService } from './invoice-plan-allocation.service';

export class OverpaymentError extends Error {}

export interface ReceiptQuery extends PaginationQuery {
  invoiceId?: number;
  contractId?: number;
  status?: string;
  unallocated?: string;
  checkStatus?: string;
  keyword?: string;
}

@Provide()
export class PaymentService {
  @InjectEntityModel(Payment)
  paymentRepository: Repository<Payment>;

  @InjectDataSource()
  dataSource: DataSource;

  @Inject()
  statisticsService: any; // 延迟注入避免循环依赖

  @Inject()
  invoicePlanAllocationService: InvoicePlanAllocationService;

  // 先锁流水，再锁受影响的发票/期次。不能在等待锁之前固定余额快照。
  private transact<T>(write: (manager: EntityManager) => Promise<T>) {
    return this.dataSource.options?.type === 'mysql'
      ? this.dataSource.transaction('READ COMMITTED', write)
      : this.dataSource.transaction(write);
  }

  private async lockInvoice(manager: EntityManager, id: number, kitId: number) {
    const invoice = await manager.findOne(Invoice, {
      where: { id, kit_id: kitId }, lock: { mode: 'pessimistic_write' },
    });
    if (!invoice) throw new Error('发票不存在或不属于当前套账');
    if (invoice.status === 'cancelled') throw new Error('该发票已作废，无法操作');
    return invoice;
  }

  private async lockReceipt(manager: EntityManager, id: number, kitId: number) {
    return manager.findOne(Payment, {
      where: { id: receiptId(id), kit_id: receiptId(kitId) }, lock: { mode: 'pessimistic_write' },
    });
  }

  private async allocations(manager: EntityManager, p: Payment) {
    return manager.find(PaymentAllocation, {
      where: { payment_id: p.id, kit_id: p.kit_id }, order: { id: 'ASC' },
    });
  }

  private async validateRows(manager: EntityManager, p: Payment, rows: PaymentAllocationDto[], before: PaymentAllocationDto[], confirmed: boolean) {
    const invoices = new Map<number, Invoice>();
    const ids = new Set([...before, ...rows].map(r => r.invoice_id).filter(Boolean));
    for (const id of [...ids].sort((a,b) => a-b)) {
      invoices.set(id, await this.lockInvoice(manager, id, p.kit_id));
    }
    const plans = new Map<number, PaymentPlan>();
    const planIds = new Set([...before, ...rows].map(r => r.plan_id).filter(Boolean));
    for (const id of [...planIds].sort((a,b) => a-b)) {
      const plan = await manager.findOne(PaymentPlan, {
        where: { id, kit_id:p.kit_id }, lock: { mode:'pessimistic_write' },
      });
      if (!plan) throw new Error('收款期次不存在或不属于当前套账');
      plans.set(id,plan);
    }
    const contractIds = new Set(rows.map(row => row.contract_id));
    for (const id of [...contractIds].sort((a,b)=>a-b)) {
      const contract = await manager.findOne(Contract, {
        where:{ id, kit_id:p.kit_id }, lock:{mode:'pessimistic_write'},
      });
      if (!contract) throw new Error('合同不存在或不属于当前套账');
    }
    for (const row of rows) {
      if (row.invoice_id && invoices.get(row.invoice_id).contract_id !== row.contract_id) {
        throw new Error('发票不属于所选合同');
      }
      if (row.plan_id && plans.get(row.plan_id).contract_id !== row.contract_id) {
        throw new Error('收款期次不属于所选合同');
      }
    }
    if (p.status !== 'completed') return invoices;
    for (const [id, invoice] of invoices) {
      const added = rows.reduce((n,r)=>n+(r.invoice_id===id ? cents(r.amount) : 0),0);
      if (!added) continue;
      const other = await manager.sum(InvoiceReceipt, 'amount', {
        kit_id: p.kit_id, invoice_id: id, status: 'completed', ...(p.id ? { id: Not(p.id) } : {}),
      });
      const excess = cents(other)+added+cents(invoice.bad_debt_amount)-cents(invoice.total_amount);
      if (excess>0 && Number(invoice.bad_debt_amount)>0) throw new Error('请先调整该发票的坏账金额');
      if (excess>0 && !confirmed) {
        throw new OverpaymentError('发票 '+invoice.invoice_number+' 将超收 '+(excess/100).toFixed(2)+' 元，是否继续？');
      }
    }
    for(const [id, plan] of plans) {
      const added=rows.reduce((n,r)=>n+(r.plan_id===id ? cents(r.amount) : 0),0);
      if(!added) continue;
      const received=await manager.createQueryBuilder(PaymentAllocation,'a')
        .innerJoin('a.payment','p',"p.status='completed' AND p.kit_id=a.kit_id")
        .select('SUM(a.amount)','total')
        .where('a.plan_id=:id AND a.kit_id=:kitId AND a.payment_id<>:self',{id,kitId:p.kit_id,self:p.id||0})
        .getRawOne<{total:string}>();
      if(cents(received?.total)+added>cents(plan.planned_amount)) throw new Error('分配超过该期剩余应收金额');
    }
    return invoices;
  }

  private async store(manager: EntityManager, p: Payment, input: PaymentAllocationDto[], before: PaymentAllocationDto[], confirmed: boolean) {
    const rows=allocationRows(input,p.amount);
    const invoices=await this.validateRows(manager,p,rows,before,confirmed);
    if (p.payer_customer_id != null) {
      const customer=await manager.findOne(Customer,{where:{id:receiptId(p.payer_customer_id),kit_id:p.kit_id}});
      if(!customer) throw new Error('实际付款方不属于当前套账');
      p.payer_name=null;
    }
    if (p.reminder_date) p.reminder_date=receiptDate(p.reminder_date);
    if (rows.reduce((n,row)=>n+cents(row.amount),0)===cents(p.amount)) p.reminder_date=null;
    if (!['cash','bank_transfer','check','credit_card','other'].includes(p.payment_method)) throw new Error('收款方式无效');
    if (!['completed','pending','failed'].includes(p.status)) throw new Error('收款状态无效');
    if ((p.payer_name?.length || 0)>200 || (p.reference_number?.length || 0)>100) throw new Error('付款方或流水号过长');
    p.invoice_id=rows.length===1 && cents(rows[0].amount)===cents(p.amount)?rows[0].invoice_id:null;
    await manager.save(Payment,p);
    if (before.length) await manager.delete(PaymentAllocation,{payment_id:p.id,kit_id:p.kit_id});
    if (rows.length) await manager.insert(PaymentAllocation,rows.map(row=>({...row,payment_id:p.id,kit_id:p.kit_id})));
    for (const invoice of invoices.values()) await this.recalculatePaymentStatus(manager,invoice);
    return this.formatReceipt(Object.assign(p,{allocations:rows}));
  }

  private formatReceipt(p: Payment) {
    const allocated = p.allocations.reduce((n,row)=>n+cents(row.amount),0);
    return {...DateUtil.formatEntityResponse(p,['payment_date']),allocated_amount:allocated/100,unallocated_amount:(cents(p.amount)-allocated)/100};
  }

  async createPayment(dto:CreatePaymentDto, kitId:number) {
    receiptId(kitId);
    const amount=positiveAmount(dto.amount);
    const result = await this.transact(async manager => {
      let input = dto.allocations ?? [];
      let payer = dto.payer_customer_id ?? null;
      if (dto.invoice_id != null) {
        if (dto.allocations!==undefined) throw new Error('请勿同时提交单票和分配明细');
        const invoice=await this.lockInvoice(manager,receiptId(dto.invoice_id),kitId);
        input=[{contract_id:invoice.contract_id, invoice_id:invoice.id, amount}];
        if (payer==null && !dto.payer_name) {
          const contract=await manager.findOneBy(Contract,{id:invoice.contract_id,kit_id:kitId});
          payer=contract?.customer_id ?? null;
        }
      } else if (!payer && !dto.payer_name?.trim()) throw new Error('请填写实际付款方');
      const payment=manager.create(Payment,{
        amount, kit_id: kitId, status:'completed', revision:1, check_status:'unchecked',
        payment_date:DateUtil.parseDate(receiptDate(dto.payment_date)), payment_method:dto.payment_method,
        reference_number:dto.reference_number, notes:dto.notes,
        payer_customer_id:payer,payer_name:dto.payer_name?.trim() || null,
        reminder_date:dto.reminder_date || null,
      });
      return this.store(manager,payment,input,[],dto.confirm_overpayment===true);
    });
    this.statisticsService?.invalidatePaymentCache?.();
    return result;
  }

  private query(kitId: number) {
    return this.paymentRepository.createQueryBuilder('payment')
      .leftJoinAndSelect('payment.payer_customer', 'payer', 'payer.kit_id=payment.kit_id')
      .leftJoinAndSelect('payment.allocations', 'a', 'a.kit_id=payment.kit_id')
      .leftJoinAndSelect('a.contract', 'contract', 'contract.kit_id=payment.kit_id')
      .leftJoinAndSelect('contract.customer', 'customer', 'customer.kit_id=payment.kit_id')
      .leftJoinAndSelect('a.invoice', 'invoice', 'invoice.kit_id=payment.kit_id AND invoice.contract_id=contract.id')
      .leftJoinAndSelect('a.plan', 'plan', 'plan.kit_id=payment.kit_id AND plan.contract_id=contract.id')
      .where('payment.kit_id=:kitId', {kitId:receiptId(kitId)});
  }

  async getPayments(query: ReceiptQuery, kitId: number) {
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    const limit = Math.min(200, Math.max(1, Math.trunc(Number(query.limit) || 10)));
    const qb = this.query(kitId);
    if (query.status) qb.andWhere('payment.status=:status', {status: query.status});
    if (query.checkStatus) qb.andWhere('payment.check_status=:checkStatus', {checkStatus: query.checkStatus});
    const linked = 'FROM payment_allocations x WHERE x.payment_id=payment.id AND x.kit_id=payment.kit_id';
    if (query.invoiceId || query.contractId) {
      let filter = linked;
      if (query.invoiceId) filter+=' AND x.invoice_id=:invoiceId';
      if (query.contractId) filter+=' AND x.contract_id=:contractId';
      qb.andWhere('EXISTS (SELECT 1 '+filter+')', {invoiceId: Number(query.invoiceId), contractId: Number(query.contractId)});
    }
    if (String(query.unallocated)==='true') qb.andWhere('payment.amount > (SELECT COALESCE(SUM(x.amount),0) '+linked+')');
    if (query.keyword?.trim()) {
      const term=query.keyword.trim();
      qb.andWhere('(payment.id=:num OR payment.reference_number LIKE :term OR payment.payer_name LIKE :term OR payer.name LIKE :term)',
        {num:Number(term.replace(/^PAY-/i,''))||0,term:'%'+term+'%'});
    }
    const by=['id','created_at','payment_date','amount'].includes(query.sortBy) ? query.sortBy : 'created_at';
    qb.orderBy('payment.'+by, query.sortOrder==='ASC'?'ASC':'DESC');
    if(by!=='id') qb.addOrderBy('payment.id','DESC');
    const [items,total]=await qb.skip((page-1)*limit).take(limit).getManyAndCount();
    return { items:items.map(p=>this.formatReceipt(p)), total, page, limit, totalPages:Math.ceil(total/limit) };
  }

  async getPaymentById(id: number, kitId: number) {
    const p=await this.query(kitId).andWhere('payment.id=:id',{id:receiptId(id)}).orderBy('a.id','ASC').getOne();
    if(!p) return null;
    const history = await this.dataSource.query(
      `SELECT h.revision, h.changed_by, h.created_at, h.reason, h.previous_data,
              COALESCE(NULLIF(TRIM(u.full_name), ''), NULLIF(TRIM(u.username), '')) AS changed_by_name
       FROM payment_changes h
       LEFT JOIN user_kits uk ON uk.user_id = h.changed_by AND uk.kit_id = h.kit_id
       LEFT JOIN users u ON u.id = uk.user_id
       WHERE h.kit_id = ? AND h.payment_id = ? ORDER BY h.revision DESC`,
      [kitId, id]
    );
    for (const change of history) {
      if (typeof change.previous_data === 'string') change.previous_data = JSON.parse(change.previous_data);
    }
    return { ...this.formatReceipt(p), history };
  }

  private async recordChange(manager:EntityManager, p:Payment, rows:PaymentAllocation[], userId:number, reason:string) {
    await manager.query('INSERT INTO payment_changes (kit_id,payment_id,revision,changed_by,reason,previous_data) VALUES (?,?,?,?,?,?)',
      [p.kit_id,p.id,p.revision,receiptId(userId),reason,JSON.stringify({...p,allocations:rows})]);
  }

  async updatePayment(id:number,dto:UpdatePaymentDto,kitId:number,userId:number) {
    const updated = await this.transact(async manager => {
      const p=await this.lockReceipt(manager,id,kitId);
      if (!p) return null;
      if (dto.revision!==p.revision) throw new Error('收款已变更，请刷新后重新编辑');
      if(dto.invoice_id!==undefined && dto.invoice_id!==p.invoice_id) throw new Error('不允许修改发票ID，请调整分配明细');
      const before=await this.allocations(manager,p);
      const amount=dto.amount===undefined ? Number(p.amount) : positiveAmount(dto.amount);
      const reason=dto.correction_reason?.trim();
      if (reason?.length>500) throw new Error('更正说明最多500字');
      const changing=['payment_date','payment_method','status','reference_number','payer_name','payer_customer_id','notes'].some(key=>dto[key]!==undefined && dto[key]!==p[key]) || amount!==Number(p.amount);
      const protectedRow=['approved','pending','exempt'].includes(p.check_status);
      if(changing && protectedRow) await revokeCheck(manager,p,userId,reason);
      await this.recordChange(manager,p,before,userId,reason || (changing?'编辑收款':'调整分配或提醒'));
      if(changing && protectedRow) p.check_status='unchecked';
      p.amount=amount;
      if(dto.payment_date!==undefined) p.payment_date=DateUtil.parseDate(receiptDate(dto.payment_date));
      if(dto.payment_method!==undefined) p.payment_method=dto.payment_method;
      if(dto.reference_number!==undefined) p.reference_number=dto.reference_number;
      if(dto.notes!==undefined) p.notes=dto.notes;
      if(dto.status!==undefined) p.status=dto.status;
      if(dto.reminder_date!==undefined) p.reminder_date=dto.reminder_date||null;
      if(dto.payer_customer_id!==undefined) p.payer_customer_id=dto.payer_customer_id;
      if(dto.payer_name!==undefined) p.payer_name=dto.payer_name?.trim()||null;
      if(!p.payer_name && !p.payer_customer_id && (dto.payer_name!==undefined||dto.payer_customer_id!==undefined)) throw new Error('请填写实际付款方');
      p.revision++;
      const input=dto.allocations===undefined ? before : dto.allocations;
      return this.store(manager,p,input,before,dto.confirm_overpayment===true);
    });
    if(updated) this.statisticsService?.invalidatePaymentCache?.();
    return updated;
  }

  async deletePayment(id:number,kitId:number,userId:number) {
    const deleted = await this.transact(async manager => {
      const p=await this.lockReceipt(manager,id,kitId);
      if(!p) return false;
      if(p.check_status!=='unchecked'||await manager.countBy(PaymentCheck,{payment_id:id,kit_id:kitId})||await manager.countBy(ReconciliationDetail,{payment_id:id})) throw new Error('已有核对历史，请更正收款，不可删除');
      const before=await this.allocations(manager,p);
      const invoices=await this.validateRows(manager,p,[],before,false);
      await this.recordChange(manager,p,before,userId,'删除收款');
      await manager.delete(PaymentAllocation,{payment_id:id,kit_id:kitId});
      const result=await manager.delete(Payment,{id,kit_id:kitId});
      for (const invoice of invoices.values()) await this.recalculatePaymentStatus(manager,invoice);
      return result.affected===1;
    });
    if(deleted) this.statisticsService?.invalidatePaymentCache?.();
    return deleted;
  }

  async getPaymentsByInvoiceId(invoiceId:number,kitId:number) {
    return this.dataSource.manager.find(InvoiceReceipt,{
      where:{invoice_id:receiptId(invoiceId),kit_id:receiptId(kitId)},
      order:{payment_date:'DESC',id:'DESC'},
    });
  }

  private async recalculatePaymentStatus(
    manager: EntityManager,
    invoice: Invoice
  ): Promise<void> {
    const totalPaid =
      (await manager.sum(InvoiceReceipt, 'amount', {
        invoice_id: invoice.id,
        kit_id: invoice.kit_id,
        status: 'completed',
      })) ?? 0;

    if (invoice.status === 'bad_debt' && cents(totalPaid) + cents(invoice.bad_debt_amount) >= cents(invoice.total_amount)) return;
    let newStatus = invoice.status;
    if (
      totalPaid > 0 &&
      Math.round(totalPaid * 100) >= Math.round(invoice.total_amount * 100)
    ) {
      newStatus = 'paid';
    } else if (totalPaid > 0 || invoice.status === 'paid' || invoice.status === 'bad_debt') {
      newStatus = 'sent';
    }

    if (newStatus !== invoice.status) {
      await manager.update(
        Invoice,
        { id: invoice.id, kit_id: invoice.kit_id },
        { status: newStatus }
      );
      if (invoice.status === 'draft') {
        await this.invoicePlanAllocationService.recalcPlansForInvoice(
          invoice.id,
          manager,
          invoice.kit_id
        );
      }
    }

    const contractKey = { id: invoice.contract_id, kit_id: invoice.kit_id };
    const contract = await manager.findOne(Contract, {
      where: contractKey,
      relations: ['invoices'],
    });
    if (!contract) {
      return;
    }

    let status = contract.status;
    if (contract.status === 'active' || contract.status === 'draft') {
      status = this.shouldCompleteContract(contract) ? 'completed' : 'active';
    } else if (
      contract.status === 'completed' &&
      invoice.status === 'paid' &&
      newStatus === 'sent'
    ) {
      status = 'active';
    }

    if (status !== contract.status) {
      await manager.update(
        Contract,
        { ...contractKey, status: contract.status },
        { status }
      );
    }
  }

  private shouldCompleteContract(contract: Contract): boolean {
    if (
      !contract.end_date ||
      businessDay(new Date(contract.end_date)) >= businessDay()
    ) {
      return false;
    }

    // 排除已作废的发票
    const activeInvoices = contract.invoices.filter(
      invoice =>
        invoice.kit_id === contract.kit_id && invoice.status !== 'cancelled'
    );
    if (activeInvoices.length === 0) {
      return false;
    }

    // 检查所有有效发票是否都已付款
    const allInvoicesPaid = activeInvoices.every(
      invoice => invoice.status === 'paid'
    );

    if (!allInvoicesPaid) {
      return false;
    }

    // 计算有效发票总额（排除已作废）
    const totalInvoiceAmount = activeInvoices.reduce((sum, invoice) => {
      return sum + parseFloat(invoice.total_amount.toString());
    }, 0);

    // 检查发票总额是否达到或超过合同金额
    const contractAmount = parseFloat(contract.total_amount.toString());

    return totalInvoiceAmount >= contractAmount;
  }

  /**
   * 获取支付统计信息（优化版本）
   */
  async getPaymentStats(year?: number, kitId?: number): Promise<any> {
    receiptId(kitId);
    // 基础统计信息
    const basicStatsQueryBuilder = this.paymentRepository
      .createQueryBuilder('payment')
      .leftJoin('payment.invoice', 'invoice', 'invoice.kit_id=payment.kit_id')
      .select([
        'COUNT(*) as total',
        "SUM(CASE WHEN payment.status = 'completed' THEN 1 ELSE 0 END) as completed",
        "SUM(CASE WHEN payment.status = 'pending' THEN 1 ELSE 0 END) as pending",
        "SUM(CASE WHEN payment.status = 'failed' THEN 1 ELSE 0 END) as failed",
        "SUM(CASE WHEN payment.status = 'completed' THEN payment.amount ELSE 0 END) as totalAmount",
      ])
      .where("(payment.invoice_id IS NULL OR invoice.status <> 'cancelled')");

    if (kitId) {
      basicStatsQueryBuilder.andWhere('payment.kit_id = :kitId', { kitId });
    }

    if (year) {
      basicStatsQueryBuilder.andWhere('YEAR(payment.payment_date) = :year', {
        year,
      });
    }

    const basicStats = await basicStatsQueryBuilder.getRawOne();

    // 按支付方式统计
    const paymentMethodQueryBuilder = this.paymentRepository
      .createQueryBuilder('payment')
      .leftJoin('payment.invoice', 'invoice', 'invoice.kit_id=payment.kit_id')
      .select('payment.payment_method', 'method')
      .addSelect('COUNT(*)', 'count')
      .addSelect('SUM(payment.amount)', 'amount')
      .where('payment.status = :status', { status: 'completed' })
      .andWhere("(payment.invoice_id IS NULL OR invoice.status <> 'cancelled')");

    if (kitId) {
      paymentMethodQueryBuilder.andWhere('payment.kit_id = :kitId', { kitId });
    }

    if (year) {
      paymentMethodQueryBuilder.andWhere('YEAR(payment.payment_date) = :year', {
        year,
      });
    }

    const paymentMethodStats = await paymentMethodQueryBuilder
      .groupBy('payment.payment_method')
      .getRawMany();

    return {
      total: parseInt(basicStats.total) || 0,
      completed: parseInt(basicStats.completed) || 0,
      pending: parseInt(basicStats.pending) || 0,
      failed: parseInt(basicStats.failed) || 0,
      totalAmount: parseFloat(basicStats.totalAmount) || 0,
      paymentMethodStats,
    };
  }
}
