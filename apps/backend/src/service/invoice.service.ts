import { Provide, Inject } from '@midwayjs/core';
import { InjectEntityModel, InjectDataSource } from '@midwayjs/typeorm';
import { Repository, DataSource, EntityManager, In } from 'typeorm';
import { cents, invoiceSummary, issuedInvoice } from '../utils/invoice-summary';
import { Invoice } from '../entity/invoice.entity';
import { Contract } from '../entity/contract.entity';
import { Customer } from '../entity/customer.entity';
import { InvoiceReceipt } from '../entity/invoice-receipt.entity';
import { InvoicePlanAllocation } from '../entity/invoice-plan-allocation.entity';
import { InvoicePaymentAllocation } from '../entity/invoice-payment-allocation.entity';
import {
  CreateInvoiceDto,
  UpdateInvoiceDto,
  PaginationQuery,
  PaginationResult,
} from '../interface';
import { DateUtil } from '../utils/date.util';

@Provide()
export class InvoiceService {
  @InjectEntityModel(Invoice)
  invoiceRepository: Repository<Invoice>;

  @InjectEntityModel(Contract)
  contractRepository: Repository<Contract>;

  @InjectEntityModel(InvoicePaymentAllocation)
  allocationRepository: Repository<InvoicePaymentAllocation>;

  @InjectDataSource()
  dataSource: DataSource;

  @Inject()
  statisticsService: any; // 延迟注入避免循环依赖

  @Inject()
  contractService: any; // 延迟注入避免循环依赖

  @Inject()
  contractInvoicePlanService: any; // 合同开票计划服务

  @Inject()
  invoicePlanAllocationService: any; // 发票-计划分摊服务

  /**
   * 格式化发票数据，处理日期字段
   */
  private formatInvoiceResponse(invoice: Invoice): any {
    return DateUtil.formatEntityResponse(invoice, ['issue_date', 'due_date']);
  }

  /**
   * 根据ID获取合同信息
   */
  async getContractById(contractId: number): Promise<Contract | null> {
    return await this.contractRepository.findOne({
      where: { id: contractId },
    });
  }

  /**
   * 创建发票
   */
  async createInvoice(
    createInvoiceDto: CreateInvoiceDto,
    kitId: number
  ): Promise<any> {
    if (!kitId) throw new Error('请选择当前套账');
    const allowedFields = [
      'contract_id',
      'plan_allocations',
      'amount',
      'tax_rate',
      'issue_date',
      'due_date',
      'description',
      'notes',
    ];
    if (
      Object.keys(createInvoiceDto).some(key => !allowedFields.includes(key))
    ) {
      throw new Error('创建发票包含不允许的字段');
    }
    return await this.dataSource.transaction(async manager => {
      const contract = await manager.findOne(Contract, {
        where: { id: createInvoiceDto.contract_id, kit_id: kitId },
      });
      if (!contract) throw new Error('合同不存在或不属于当前套账');
      // 检查并更新合同状态
      await this.checkAndUpdateContractStatusOnInvoiceCreate(
        manager,
        createInvoiceDto.contract_id
      );

      // 生成发票编号
      const invoiceNumber = await this.generateInvoiceNumber();

      const { amount, tax_rate = 0 } = createInvoiceDto;
      const tax_amount = Math.round(cents(amount) * Number(tax_rate) / 100) / 100;
      const total_amount = (cents(amount) + cents(tax_amount)) / 100;

      const { plan_allocations, ...invoiceFields } = createInvoiceDto;

      const invoice = this.invoiceRepository.create({
        ...invoiceFields,
        invoice_number: invoiceNumber,
        kit_id: kitId,
        tax_amount,
        total_amount,
        issue_date: DateUtil.parseDate(createInvoiceDto.issue_date),
        due_date: DateUtil.parseDate(createInvoiceDto.due_date),
        // 默认为草稿状态，上传附件后自动变为已开票
        status: 'draft',
      });

      const savedInvoice = await manager.save(Invoice, invoice);

      // 写入开票计划分摊并重算相关计划
      if (plan_allocations && plan_allocations.length) {
        await this.invoicePlanAllocationService.replaceInvoiceAllocations(
          savedInvoice,
          kitId,
          plan_allocations,
          manager
        );
      }

      // 清除相关缓存
      if (this.statisticsService?.invalidateInvoiceCache) {
        this.statisticsService.invalidateInvoiceCache();
      }

      // 自动更新合同状态：有发票 -> active（执行中）
      if (this.contractService?.updateContractStatusByAttachmentsOrInvoices) {
        try {
          await this.contractService.updateContractStatusByAttachmentsOrInvoices(
            createInvoiceDto.contract_id
          );
        } catch (statusError) {
          console.error('更新合同状态失败:', statusError.message);
          // 不影响发票创建的成功，只记录错误
        }
      }

      // 格式化返回数据，处理日期字段
      return this.formatInvoiceResponse(savedInvoice);
    });
  }

  /**
   * 获取发票列表（分页）
   */
  async getInvoices(
    query: PaginationQuery & {
      contractId?: number;
      customerId?: number;
      status?: string;
    },
    kitId?: number
  ): Promise<PaginationResult<any>> {
    const {
      page = 1,
      limit = 10,
      sortBy = 'created_at',
      sortOrder = 'DESC',
      contractId,
      customerId,
      status,
    } = query;

    const queryBuilder = this.invoiceRepository
      .createQueryBuilder('invoice')
      .leftJoinAndSelect('invoice.contract', 'contract')
      .leftJoinAndSelect('contract.customer', 'customer')
      .leftJoinAndSelect('invoice.payments', 'payments');

    // 按kit_id过滤
    if (kitId) {
      queryBuilder.where('invoice.kit_id = :kitId', { kitId });
    }

    // 过滤条件
    if (contractId) {
      queryBuilder.andWhere('invoice.contract_id = :contractId', {
        contractId,
      });
    }

    if (customerId) {
      queryBuilder.andWhere('contract.customer_id = :customerId', {
        customerId,
      });
    }

    if (status) {
      // 支持多个状态，用逗号分隔
      const statuses = status.split(',').map(s => s.trim());
      queryBuilder.andWhere('invoice.status IN (:...statuses)', { statuses });
    }

    // 排序
    queryBuilder.orderBy(`invoice.${sortBy}`, sortOrder);

    // 分页
    const offset = (page - 1) * limit;
    queryBuilder.skip(offset).take(limit);

    const [items, total] = await queryBuilder.getManyAndCount();

    // 格式化返回数据，处理日期字段
    const formattedItems = items.map(item => this.formatInvoiceResponse(item));

    return {
      items: formattedItems,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * 根据ID获取发票
   */
  async getInvoiceById(id: number, kitId?: number): Promise<any | null> {
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    const invoice = await this.invoiceRepository.findOne({
      where: whereCondition,
      relations: ['contract', 'contract.customer', 'contract.invoice_plans', 'plan_allocations', 'payments'],
    });

    if (!invoice) {
      return null;
    }

    // 格式化返回数据，处理日期字段
    return this.formatInvoiceResponse(invoice);
  }

  /**
   * 更新发票
   */
  async updateInvoice(
    id: number,
    updateInvoiceDto: UpdateInvoiceDto,
    kitId?: number
  ): Promise<any | null> {
    if (!kitId) throw new Error('请选择当前套账');
    const allowedFields = [
      'contract_id',
      'plan_allocations',
      'amount',
      'tax_rate',
      'issue_date',
      'due_date',
      'description',
      'notes',
      'status',
      'tax_amount',
      'total_amount',
    ];
    if (
      Object.keys(updateInvoiceDto).some(key => !allowedFields.includes(key))
    ) {
      throw new Error('更新发票包含不允许的字段');
    }
    if (
      updateInvoiceDto.status !== undefined &&
      !['draft', 'sent', 'paid', 'overdue'].includes(updateInvoiceDto.status)
    ) {
      throw new Error('请使用专用的发票作废或坏账操作');
    }
    return await this.dataSource.transaction(async manager => {
      const whereCondition: any = { id };
      if (kitId) {
        whereCondition.kit_id = kitId;
      }

      const invoice = await manager.findOne(Invoice, {
        where: whereCondition,
        lock: { mode: 'pessimistic_write' },
      });

      if (!invoice) {
        return null;
      }
      if (invoice.status === 'cancelled') throw new Error('已作废发票不可编辑');
      if (updateInvoiceDto.contract_id !== undefined && updateInvoiceDto.contract_id !== invoice.contract_id) {
        throw new Error('请在原合同下编辑发票');
      }
      const { plan_allocations, ...fields } = updateInvoiceDto;
      if (plan_allocations !== undefined && !Array.isArray(plan_allocations)) {
        throw new Error('分摊数据格式不正确');
      }

      // 处理日期字段
      const updateData = { ...fields } as any;
      if (updateData.issue_date) {
        updateData.issue_date = DateUtil.parseDate(
          updateData.issue_date
        ) as any;
      }
      if (updateData.due_date) {
        updateData.due_date = DateUtil.parseDate(updateData.due_date) as any;
      }

      // 如果更新了金额或税率，重新计算
      if (
        updateData.amount !== undefined ||
        updateData.tax_rate !== undefined
      ) {
        const amount = cents(updateData.amount ?? invoice.amount);
        const tax = Math.round(amount * Number(updateData.tax_rate ?? invoice.tax_rate) / 100);
        updateData.tax_amount = tax / 100;
        updateData.total_amount = (amount + tax) / 100;
      }
      if (updateData.total_amount !== undefined && cents(updateData.total_amount) !== cents(invoice.total_amount)) {
        if (plan_allocations === undefined) {
          const allocated = await manager.sum(InvoicePlanAllocation, 'allocated_amount', { invoice_id: id, kit_id: kitId });
          if (cents(allocated) > cents(updateData.total_amount)) {
            throw new Error('发票总额不能低于已分摊金额，请先调整分摊');
          }
        }
        const received = await manager.sum(InvoiceReceipt, 'amount', { invoice_id: id, kit_id: kitId, status: 'completed' });
        if (cents(received) + cents(invoice.bad_debt_amount) > cents(updateData.total_amount)) {
          throw new Error('发票总额不能低于已收款和坏账合计');
        }
        if (received && invoice.status !== 'bad_debt') {
          updateData.status = cents(received) === cents(updateData.total_amount) ? 'paid' : 'sent';
        }
      }

      Object.assign(invoice, updateData);
      const savedInvoice = await manager.save(invoice);

      // 分摊：若提交了 plan_allocations 则整体替换，否则金额或状态变化时重算
      if (plan_allocations !== undefined) {
        await this.invoicePlanAllocationService.replaceInvoiceAllocations(
          savedInvoice,
          kitId,
          plan_allocations,
          manager
        );
      } else if (
        updateData.status !== undefined ||
        updateData.amount !== undefined ||
        updateData.tax_rate !== undefined
      ) {
        await this.invoicePlanAllocationService.recalcPlansForInvoice(
          savedInvoice.id,
          manager,
          kitId
        );
      }

      // 清除相关缓存
      if (this.statisticsService?.invalidateInvoiceCache) {
        this.statisticsService.invalidateInvoiceCache();
      }

      // 格式化返回数据，处理日期字段
      return this.formatInvoiceResponse(savedInvoice);
    });
  }

  async voidInvoice(
    id: number,
    reason: unknown,
    kitId: number,
    userId: number
  ): Promise<Invoice | null> {
    if (!kitId || !userId) throw new Error('请登录并选择当前套账');
    if (
      typeof reason !== 'string' ||
      !reason.trim() ||
      reason.trim().length > 500
    ) {
      throw new Error('作废原因必填且不能超过500字');
    }
    const result = await this.dataSource.transaction(async manager => {
      const invoice = await manager.findOne(Invoice, {
        where: { id, kit_id: kitId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!invoice || invoice.status === 'cancelled') return invoice;
      if (
        invoice.status === 'bad_debt' ||
        Number(invoice.bad_debt_amount) > 0
      ) {
        throw new Error('请先撤销坏账处理后再作废');
      }
      const paymentCount = await manager.count(InvoiceReceipt, {
        where: { invoice_id: id, kit_id: kitId, status: In(['pending', 'completed']) },
      });
      if (invoice.status === 'paid' || paymentCount > 0) {
        throw new Error('发票存在已完成或待处理收款，请先处理收款记录');
      }
      invoice.status = 'cancelled';
      invoice.void_reason = reason.trim();
      invoice.voided_by = userId;
      invoice.voided_at = new Date();
      await manager.save(Invoice, invoice);
      // 作废后重算该发票涉及的全部计划
      await this.invoicePlanAllocationService.recalcPlansForInvoice(
        invoice.id,
        manager,
        kitId
      );
      return invoice;
    });
    if (result) this.statisticsService?.invalidateInvoiceCache();
    return result;
  }

  /**
   * 删除发票
   */
  async deleteInvoice(id: number, kitId?: number): Promise<boolean> {
    if (!kitId) throw new Error('请选择当前套账');
    return await this.dataSource.transaction(async manager => {
      const whereCondition: any = { id };
      if (kitId) {
        whereCondition.kit_id = kitId;
      }

      // 先获取发票以获得 contract_id
      const invoice = await manager.findOne(Invoice, {
        where: whereCondition,
        lock: { mode: 'pessimistic_write' },
      });

      if (!invoice) {
        return false;
      }
      if (invoice.status === 'cancelled')
        throw new Error('已作废发票不可删除，请保留审计记录');

      if (await manager.countBy(InvoiceReceipt, { invoice_id: id, kit_id: kitId })) {
        throw new Error('发票已关联收款，请先解除关联');
      }

      // 记录涉及的计划，删除后需重算
      const affectedPlanIds =
        await this.invoicePlanAllocationService.getPlanIdsForInvoice(
          invoice.id,
          manager
        );

      const result = await manager.delete(Invoice, whereCondition);

      // 清除相关缓存
      if (
        result.affected > 0 &&
        this.statisticsService?.invalidateInvoiceCache
      ) {
        this.statisticsService.invalidateInvoiceCache();
      }

      // 删除后重算受影响的开票计划（分摊记录随发票级联删除）
      for (const planId of affectedPlanIds) {
        await this.invoicePlanAllocationService.recalcPlan(
          planId,
          manager,
          kitId
        );
      }

      // 自动更新合同状态：无发票且无附件 -> draft（草稿）
      if (
        result.affected > 0 &&
        this.contractService?.updateContractStatusByAttachmentsOrInvoices
      ) {
        try {
          await this.contractService.updateContractStatusByAttachmentsOrInvoices(
            invoice.contract_id
          );
        } catch (statusError) {
          console.error('更新合同状态失败:', statusError.message);
          // 不影响发票删除的成功，只记录错误
        }
      }

      return result.affected > 0;
    });
  }

  /**
   * 生成发票编号
   */
  private async generateInvoiceNumber(): Promise<string> {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');

    // 查找当月最大编号
    const prefix = `INV${year}${month}`;
    const lastInvoice = await this.invoiceRepository
      .createQueryBuilder('invoice')
      .where('invoice.invoice_number LIKE :prefix', { prefix: `${prefix}%` })
      .orderBy('invoice.invoice_number', 'DESC')
      .getOne();

    let sequence = 1;
    if (lastInvoice) {
      const lastNumber = lastInvoice.invoice_number.substring(prefix.length);
      sequence = parseInt(lastNumber) + 1;
    }

    return `${prefix}${String(sequence).padStart(4, '0')}`;
  }

  /**
   * 获取发票统计信息（优化版本）
   */
  async getInvoiceStats(year?: number, kitId?: number): Promise<any> {
    const query = this.invoiceRepository.createQueryBuilder('invoice');
    if (kitId) query.where('invoice.kit_id = :kitId', { kitId });
    if (year) {
      query.andWhere('invoice.issue_date >= :start AND invoice.issue_date < :end', {
        start: `${year}-01-01`, end: `${year + 1}-01-01`,
      });
    }
    const [counts, summary] = await Promise.all([
      query.clone().select('invoice.status', 'status').addSelect('COUNT(*)', 'count')
        .groupBy('invoice.status').getRawMany(),
      invoiceSummary(query.andWhere(issuedInvoice)),
    ]);
    const count = (status: string) => Number(counts.find(row => row.status === status)?.count || 0);
    return {
      ...summary,
      total: counts.reduce((sum, row) => sum + Number(row.count), 0),
      draft: count('draft'),
      sent: count('sent'),
      paid: count('paid'),
      overdue: count('overdue'),
      cancelled: count('cancelled'),
      badDebt: count('bad_debt'),
    };
  }

  /**
   * 获取逾期发票
   */
  async getOverdueInvoices(kitId?: number): Promise<Invoice[]> {
    const today = new Date();
    const queryBuilder = this.invoiceRepository
      .createQueryBuilder('invoice')
      .leftJoinAndSelect('invoice.contract', 'contract')
      .leftJoinAndSelect('contract.customer', 'customer');

    if (kitId) {
      queryBuilder.where('invoice.kit_id = :kitId', { kitId });
    }

    return await queryBuilder
      .andWhere('invoice.due_date < :today', { today })
      .andWhere('invoice.status IN (:...statuses)', {
        statuses: ['sent', 'overdue'],
      })
      .orderBy('invoice.due_date', 'ASC')
      .getMany();
  }

  /**
   * 创建发票时检查并更新合同状态
   */
  private async checkAndUpdateContractStatusOnInvoiceCreate(
    manager: any,
    contractId: number
  ): Promise<void> {
    const contract = await manager.findOne(Contract, {
      where: { id: contractId },
    });

    if (!contract) {
      return;
    }

    // 如果合同状态为草稿，创建发票时自动将其更新为执行中
    if (contract.status === 'draft') {
      await manager.update(Contract, contractId, { status: 'active' });
    }
  }

  async updateInvoiceStatusByAttachments(
    invoice: Invoice,
    hasAttachments: boolean,
    manager: EntityManager
  ): Promise<void> {
    if (invoice.status !== 'draft' && invoice.status !== 'sent') return;
    const status = hasAttachments ? 'sent' : 'draft';
    if (invoice.status === status) return;
    if (status === 'draft') {
      const paid = await manager.sum(InvoiceReceipt, 'amount', {
        invoice_id: invoice.id,
        kit_id: invoice.kit_id,
        status: 'completed',
      });
      if (Number(paid) > 0) return;
    }
    await manager.update(
      Invoice,
      { id: invoice.id, kit_id: invoice.kit_id },
      { status }
    );
    await this.invoicePlanAllocationService.recalcPlansForInvoice(
      invoice.id,
      manager,
      invoice.kit_id
    );
    this.statisticsService?.invalidateInvoiceCache();
  }

  /**
   * 获取发票的付款承担方分摊
   */
  async getInvoiceAllocations(
    invoiceId: number,
    kitId: number
  ): Promise<
    Array<{
      id: number;
      invoice_id: number;
      payer_customer_id: number;
      payer_customer_name: string | null;
      allocated_amount: number;
      allocated_ratio: number;
      created_at: Date;
      updated_at: Date;
    }>
  > {
    const allocations = await this.allocationRepository.find({
      where: { invoice_id: invoiceId, kit_id: kitId },
      relations: ['payer_customer'],
      order: { id: 'ASC' },
    });

    return allocations.map(alloc => ({
      id: alloc.id,
      invoice_id: alloc.invoice_id,
      payer_customer_id: alloc.payer_customer_id,
      payer_customer_name: alloc.payer_customer?.name || null,
      allocated_amount: parseFloat(String(alloc.allocated_amount)),
      allocated_ratio: parseFloat(String(alloc.allocated_ratio)),
      created_at: alloc.created_at,
      updated_at: alloc.updated_at,
    }));
  }

  /**
   * 保存发票的付款承担方分摊（全量替换）
   * 比例契约：百分比 0-100，总和必须等于 100
   * 金额使用整数分（厘）安全求和，避免浮点误差
   */
  async saveInvoiceAllocations(
    invoiceId: number,
    allocations: Array<{
      payer_customer_id: number;
      allocated_amount: number;
      allocated_ratio: number;
    }>,
    kitId: number
  ): Promise<
    Array<{
      id: number;
      invoice_id: number;
      payer_customer_id: number;
      allocated_amount: number;
      allocated_ratio: number;
    }>
  > {
    return await this.dataSource.transaction(async manager => {
      const invoice = await manager.findOne(Invoice, {
        where: { id: invoiceId, kit_id: kitId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!invoice) {
        throw new Error('发票不存在');
      }
      if (invoice.status === 'cancelled')
        throw new Error('已作废发票不可修改分摊');

      if (!allocations || allocations.length === 0) {
        throw new Error('至少需要一个付款承担方');
      }

      // 校验：所有付款客户必须属于同一套账
      const payerIds = allocations.map(a => a.payer_customer_id);
      const customers = await manager.find(Customer, {
        where: { id: In(payerIds), kit_id: kitId },
      });

      if (customers.length !== payerIds.length) {
        throw new Error('部分付款客户不存在或不属于当前套账');
      }

      // 校验：每项金额非负、比例在 0-100 之间
      for (const a of allocations) {
        if (a.allocated_amount < 0) {
          throw new Error('分摊金额不能为负数');
        }
        if (a.allocated_ratio < 0 || a.allocated_ratio > 100) {
          throw new Error('分摊比例必须在 0-100 之间');
        }
      }

      // 金额使用整数分（×100）安全求和，避免浮点累积误差
      const totalAmount = parseFloat(String(invoice.total_amount));
      const sumAmountCents = allocations.reduce(
        (sum, a) => sum + Math.round(a.allocated_amount * 100),
        0
      );
      const totalAmountCents = Math.round(totalAmount * 100);
      if (sumAmountCents !== totalAmountCents) {
        throw new Error(
          `分摊金额总和(${(sumAmountCents / 100).toFixed(
            2
          )})必须等于发票总额(${totalAmount.toFixed(2)})`
        );
      }

      // 比例使用整数百分位（×100）安全求和
      const sumRatioCents = allocations.reduce(
        (sum, a) => sum + Math.round(a.allocated_ratio * 100),
        0
      );
      if (sumRatioCents !== 10000) {
        throw new Error(
          `分摊比例总和(${(sumRatioCents / 100).toFixed(2)}%)必须等于100%`
        );
      }

      // 删除旧的分摊记录
      await manager.delete(InvoicePaymentAllocation, {
        invoice_id: invoiceId,
        kit_id: kitId,
      });

      // 创建新的分摊记录
      const newAllocations = allocations.map(alloc =>
        manager.create(InvoicePaymentAllocation, {
          kit_id: kitId,
          invoice_id: invoiceId,
          payer_customer_id: alloc.payer_customer_id,
          allocated_amount: alloc.allocated_amount,
          allocated_ratio: alloc.allocated_ratio,
        })
      );

      const saved = await manager.save(newAllocations);

      return saved.map(alloc => ({
        id: alloc.id,
        invoice_id: alloc.invoice_id,
        payer_customer_id: alloc.payer_customer_id,
        allocated_amount: parseFloat(String(alloc.allocated_amount)),
        allocated_ratio: parseFloat(String(alloc.allocated_ratio)),
      }));
    });
  }

  /**
   * 删除发票的所有付款承担方分摊
   */
  async deleteInvoiceAllocations(
    invoiceId: number,
    kitId: number
  ): Promise<boolean> {
    return this.dataSource.transaction(async manager => {
      const invoice = await manager.findOne(Invoice, {
        where: { id: invoiceId, kit_id: kitId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!invoice) throw new Error('发票不存在');
      if (invoice.status === 'cancelled')
        throw new Error('已作废发票不可修改分摊');
      const result = await manager.delete(InvoicePaymentAllocation, {
        invoice_id: invoiceId,
        kit_id: kitId,
      });
      return (result.affected || 0) > 0;
    });
  }
}
