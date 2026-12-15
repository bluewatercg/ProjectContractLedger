import { Provide, Inject } from '@midwayjs/core';
import { InjectEntityModel, InjectDataSource } from '@midwayjs/typeorm';
import { Repository, DataSource, EntityManager, Not } from 'typeorm';
import { Payment } from '../entity/payment.entity';
import { Invoice } from '../entity/invoice.entity';
import { Contract } from '../entity/contract.entity';
import { Customer } from '../entity/customer.entity';
import {
  CreatePaymentDto,
  UpdatePaymentDto,
  PaginationQuery,
  PaginationResult,
} from '../interface';
import { businessDay } from '../utils/contract-lifecycle';
import { DateUtil } from '../utils/date.util';
import { InvoicePlanAllocationService } from './invoice-plan-allocation.service';

export class OverpaymentError extends Error {}

@Provide()
export class PaymentService {
  @InjectEntityModel(Payment)
  paymentRepository: Repository<Payment>;

  @InjectEntityModel(Invoice)
  invoiceRepository: Repository<Invoice>;

  @InjectEntityModel(Contract)
  contractRepository: Repository<Contract>;

  @InjectEntityModel(Customer)
  customerRepository: Repository<Customer>;

  @InjectDataSource()
  dataSource: DataSource;

  @Inject()
  statisticsService: any; // 延迟注入避免循环依赖

  @Inject()
  invoicePlanAllocationService: InvoicePlanAllocationService;

  private async validateReceipt(
    manager: EntityManager,
    invoice: Invoice,
    amount: number,
    status: string,
    confirmed?: boolean,
    paymentId?: number
  ): Promise<void> {
    const cents = Math.round(Number(amount) * 100);
    if (
      (typeof amount !== 'number' && typeof amount !== 'string') ||
      !Number.isSafeInteger(cents) ||
      cents <= 0 ||
      cents / 100 !== Number(amount)
    ) {
      throw new Error('支付金额必须大于零且最多保留两位小数');
    }
    if (status !== 'completed' || confirmed === true) return;

    const paid =
      (await manager.sum(Payment, 'amount', {
        invoice_id: invoice.id,
        kit_id: invoice.kit_id,
        status: 'completed',
        ...(paymentId !== undefined ? { id: Not(paymentId) } : {}),
      })) ?? 0;
    const excess =
      Math.round(paid * 100) + cents - Math.round(invoice.total_amount * 100);
    if (excess > 0) {
      throw new OverpaymentError(
        `保存后该发票将超收 ${(excess / 100).toFixed(2)} 元，是否继续？`
      );
    }
  }

  /**
   * 格式化支付数据，处理日期字段
   */
  private formatPaymentResponse(payment: any): any {
    const formatted = DateUtil.formatEntityResponse(payment, ['payment_date']);
    if (payment.payer_customer) {
      formatted.payer_customer = payment.payer_customer;
    }
    return formatted;
  }

  /**
   * 获取发票对应的合同客户ID（用于默认付款方）
   */
  private async getContractCustomerId(
    invoiceId: number,
    kitId: number
  ): Promise<number | null> {
    const invoice = await this.invoiceRepository.findOne({
      where: { id: invoiceId, kit_id: kitId },
      relations: ['contract'],
    });
    return invoice?.contract?.customer_id ?? null;
  }

  /**
   * 校验客户是否属于同一kit
   */
  private async validateCustomerInKit(
    customerId: number,
    kitId: number
  ): Promise<boolean> {
    const customer = await this.customerRepository.findOne({
      where: { id: customerId, kit_id: kitId },
    });
    return !!customer;
  }

  /**
   * 锁定发票并校验作废终态（事务内使用）
   */
  private async lockInvoiceOrThrow(
    manager: EntityManager,
    invoiceId: number,
    kitId: number
  ): Promise<Invoice> {
    const invoice = await manager.findOne(Invoice, {
      where: { id: invoiceId, kit_id: kitId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!invoice) {
      throw new Error('发票不存在');
    }
    if (invoice.status === 'cancelled') {
      throw new Error('该发票已作废，无法操作');
    }
    return invoice;
  }

  /**
   * 根据ID获取发票信息
   */
  async getInvoiceById(
    invoiceId: number,
    kitId: number
  ): Promise<Invoice | null> {
    return await this.invoiceRepository.findOne({
      where: { id: invoiceId, kit_id: kitId },
    });
  }

  /**
   * 创建支付记录
   */
  async createPayment(
    createPaymentDto: CreatePaymentDto & { payer_customer_id?: number },
    kitId: number
  ): Promise<any> {
    if (!kitId) {
      throw new Error('kitId 不能为空');
    }

    return await this.dataSource.transaction(async manager => {
      // 锁定发票并校验终态
      const invoice = await this.lockInvoiceOrThrow(
        manager,
        createPaymentDto.invoice_id,
        kitId
      );

      await this.validateReceipt(
        manager,
        invoice,
        createPaymentDto.amount,
        'completed',
        createPaymentDto.confirm_overpayment
      );

      // 默认付款方为合同客户
      let payerCustomerId = createPaymentDto.payer_customer_id ?? null;
      if (payerCustomerId == null) {
        payerCustomerId = await this.getContractCustomerId(
          createPaymentDto.invoice_id,
          kitId
        );
      }

      // 同kit校验
      if (payerCustomerId != null) {
        const valid = await this.validateCustomerInKit(payerCustomerId, kitId);
        if (!valid) {
          throw new Error('付款方客户不属于当前套账');
        }
      }

      // 显式字段白名单，防止 raw body 注入
      const payment = this.paymentRepository.create({
        invoice_id: createPaymentDto.invoice_id,
        amount: createPaymentDto.amount,
        payment_date: DateUtil.parseDate(createPaymentDto.payment_date),
        payment_method: createPaymentDto.payment_method,
        reference_number: createPaymentDto.reference_number,
        notes: createPaymentDto.notes,
        payer_customer_id: payerCustomerId,
        kit_id: kitId,
      });
      const savedPayment = await manager.save(payment);

      await this.recalculatePaymentStatus(manager, invoice);

      // 清除相关缓存
      if (this.statisticsService?.invalidatePaymentCache) {
        this.statisticsService.invalidatePaymentCache();
      }

      // 重新加载带关系的记录用于返回
      const fullPayment = await manager.findOne(Payment, {
        where: { id: savedPayment.id, kit_id: kitId },
        relations: ['payer_customer'],
      });
      return this.formatPaymentResponse(fullPayment || savedPayment);
    });
  }

  /**
   * 获取支付记录列表（分页）
   */
  async getPayments(
    query: PaginationQuery & { invoiceId?: number; status?: string },
    kitId?: number
  ): Promise<PaginationResult<Payment>> {
    const {
      page = 1,
      limit = 10,
      sortBy = 'created_at',
      sortOrder = 'DESC',
      invoiceId,
      status,
    } = query;

    const queryBuilder = this.paymentRepository
      .createQueryBuilder('payment')
      .leftJoinAndSelect('payment.invoice', 'invoice')
      .leftJoinAndSelect('invoice.contract', 'contract')
      .leftJoinAndSelect('contract.customer', 'customer')
      .leftJoinAndSelect('payment.payer_customer', 'payer_customer');

    // 按kit_id过滤
    if (kitId) {
      queryBuilder.where('payment.kit_id = :kitId', { kitId });
    }

    // 过滤条件
    if (invoiceId) {
      queryBuilder.andWhere('payment.invoice_id = :invoiceId', { invoiceId });
    }

    if (status) {
      queryBuilder.andWhere('payment.status = :status', { status });
    }

    // 排序
    queryBuilder.orderBy(`payment.${sortBy}`, sortOrder);

    // 分页
    const offset = (page - 1) * limit;
    queryBuilder.skip(offset).take(limit);

    const [items, total] = await queryBuilder.getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * 根据ID获取支付记录
   */
  async getPaymentById(id: number, kitId?: number): Promise<Payment | null> {
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    return await this.paymentRepository.findOne({
      where: whereCondition,
      relations: [
        'invoice',
        'invoice.contract',
        'invoice.contract.customer',
        'payer_customer',
      ],
    });
  }

  /**
   * 更新支付记录
   */
  async updatePayment(
    id: number,
    updatePaymentDto: UpdatePaymentDto & { payer_customer_id?: number },
    kitId: number
  ): Promise<Payment | null> {
    if (!kitId) {
      throw new Error('kitId 不能为空');
    }
    const payment = await this.dataSource.manager.findOneBy(Payment, {
      id,
      kit_id: kitId,
    });
    if (!payment) return null;

    return await this.dataSource.transaction(async manager => {
      // 锁定发票并校验终态
      const invoice = await this.lockInvoiceOrThrow(
        manager,
        payment.invoice_id,
        kitId
      );

      // 锁后重新读取 payment，避免并发 delete 后旧 payment save 复活
      const currentPayment = await manager.findOne(Payment, {
        where: { id, kit_id: kitId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!currentPayment) {
        return null;
      }

      // 如果 DTO 包含 invoice_id，必须与原值一致
      if (
        updatePaymentDto.invoice_id !== undefined &&
        updatePaymentDto.invoice_id !== currentPayment.invoice_id
      ) {
        throw new Error('不允许修改发票ID');
      }

      if (
        updatePaymentDto.amount !== undefined ||
        updatePaymentDto.status !== undefined
      ) {
        await this.validateReceipt(
          manager,
          invoice,
          updatePaymentDto.amount === undefined
            ? currentPayment.amount
            : updatePaymentDto.amount,
          updatePaymentDto.status ?? currentPayment.status,
          updatePaymentDto.confirm_overpayment,
          currentPayment.id
        );
      }

      // 同kit校验（如果修改了payer_customer_id）
      if (updatePaymentDto.payer_customer_id != null) {
        const valid = await this.validateCustomerInKit(
          updatePaymentDto.payer_customer_id,
          kitId
        );
        if (!valid) {
          throw new Error('付款方客户不属于当前套账');
        }
        currentPayment.payer_customer_id = updatePaymentDto.payer_customer_id;
      }

      // 显式字段白名单
      const allowedFields = [
        'amount',
        'payment_date',
        'payment_method',
        'reference_number',
        'status',
        'notes',
        'payer_customer_id',
      ];
      for (const field of allowedFields) {
        if (updatePaymentDto[field] !== undefined) {
          Object.assign(currentPayment, { [field]: updatePaymentDto[field] });
        }
      }
      const updatedPayment = await manager.save(currentPayment);

      // 如果支付金额或状态发生变化，更新发票状态
      if (
        updatePaymentDto.amount !== undefined ||
        updatePaymentDto.status !== undefined
      ) {
        await this.recalculatePaymentStatus(manager, invoice);
      }

      // 清除相关缓存
      if (this.statisticsService?.invalidatePaymentCache) {
        this.statisticsService.invalidatePaymentCache();
      }

      // 重新加载带关系的记录用于返回
      const fullPayment = await manager.findOne(Payment, {
        where: { id: updatedPayment.id, kit_id: kitId },
        relations: ['payer_customer'],
      });
      return fullPayment || updatedPayment;
    });
  }

  /**
   * 删除支付记录
   */
  async deletePayment(id: number, kitId: number): Promise<boolean> {
    if (!kitId) {
      throw new Error('kitId 不能为空');
    }
    const payment = await this.dataSource.manager.findOneBy(Payment, {
      id,
      kit_id: kitId,
    });
    if (!payment) return false;

    return await this.dataSource.transaction(async manager => {
      // 锁定发票并校验终态
      const invoice = await this.lockInvoiceOrThrow(
        manager,
        payment.invoice_id,
        kitId
      );

      // 锁后重新读取 payment，避免并发操作后使用过期数据
      const currentPayment = await manager.findOne(Payment, {
        where: { id, kit_id: kitId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!currentPayment) {
        return false;
      }

      const result = await manager.delete(Payment, { id, kit_id: kitId });

      // 更新发票状态
      if (result.affected > 0) {
        await this.recalculatePaymentStatus(manager, invoice);

        // 清除相关缓存
        if (this.statisticsService?.invalidatePaymentCache) {
          this.statisticsService.invalidatePaymentCache();
        }
      }

      return result.affected > 0;
    });
  }

  /**
   * 根据发票ID获取支付记录
   */
  async getPaymentsByInvoiceId(
    invoiceId: number,
    kitId: number
  ): Promise<Payment[]> {
    return await this.paymentRepository.find({
      where: { invoice_id: invoiceId, kit_id: kitId },
      order: { payment_date: 'DESC' },
    });
  }

  private async recalculatePaymentStatus(
    manager: EntityManager,
    invoice: Invoice
  ): Promise<void> {
    const totalPaid =
      (await manager.sum(Payment, 'amount', {
        invoice_id: invoice.id,
        kit_id: invoice.kit_id,
        status: 'completed',
      })) ?? 0;

    let newStatus = invoice.status;
    if (
      totalPaid > 0 &&
      Math.round(totalPaid * 100) >= Math.round(invoice.total_amount * 100)
    ) {
      newStatus = 'paid';
    } else if (totalPaid > 0 || invoice.status === 'paid') {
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
    // 基础统计信息
    const basicStatsQueryBuilder = this.paymentRepository
      .createQueryBuilder('payment')
      .innerJoin('payment.invoice', 'invoice')
      .select([
        'COUNT(*) as total',
        "SUM(CASE WHEN payment.status = 'completed' THEN 1 ELSE 0 END) as completed",
        "SUM(CASE WHEN payment.status = 'pending' THEN 1 ELSE 0 END) as pending",
        "SUM(CASE WHEN payment.status = 'failed' THEN 1 ELSE 0 END) as failed",
        "SUM(CASE WHEN payment.status = 'completed' THEN payment.amount ELSE 0 END) as totalAmount",
      ])
      .where("invoice.status <> 'cancelled'");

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
      .innerJoin('payment.invoice', 'invoice')
      .select('payment.payment_method', 'method')
      .addSelect('COUNT(*)', 'count')
      .addSelect('SUM(payment.amount)', 'amount')
      .where('payment.status = :status', { status: 'completed' })
      .andWhere("invoice.status <> 'cancelled'");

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
