import { Provide, Inject } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Repository, In } from 'typeorm';
import { Contract } from '../entity/contract.entity';
import { Customer } from '../entity/customer.entity';
import { ContractRelation } from '../entity/contract-relation.entity';
import { BusinessCategory } from '../entity/business-category.entity';
import { PaymentAllocation } from '../entity/payment-allocation.entity';
import {
  CreateContractDto,
  UpdateContractDto,
  PaginationQuery,
  PaginationResult,
  ConfirmNonRenewalDto,
} from '../interface';
import { businessDay, lifecycleSql, lifecycleStatus } from '../utils/contract-lifecycle';
import { cents } from '../utils/invoice-summary';
import { DateUtil } from '../utils/date.util';

const renewalSourceStatuses = ['active', 'completed'];

@Provide()
export class ContractService {
  @InjectEntityModel(Contract)
  contractRepository: Repository<Contract>;

  @InjectEntityModel(Customer)
  customerRepository: Repository<Customer>;

  @InjectEntityModel(ContractRelation)
  contractRelationRepository: Repository<ContractRelation>;

  @Inject()
  statisticsService: any; // 延迟注入避免循环依赖

  /**
   * 格式化合同数据，处理日期字段
   */
  private formatContractResponse(contract: Contract): any {
    return {
      ...DateUtil.formatEntityResponse(contract, ['start_date', 'end_date']),
      lifecycle_status: lifecycleStatus(contract),
    };
  }

  private toTimelineItem(contract: any, currentContractId?: number): any {
    return {
      id: contract.id,
      kit_id: contract.kit_id,
      customer_id: contract.customer_id,
      contract_number: contract.contract_number,
      title: contract.title,
      total_amount: contract.total_amount,
      status: contract.status,
      start_date: contract.start_date,
      end_date: contract.end_date,
      previous_contract_id: contract.previous_contract_id ?? null,
      created_at: contract.created_at,
      updated_at: contract.updated_at,
      isCurrent: currentContractId ? contract.id === currentContractId : false,
    };
  }

  private compareContracts(a: any, b: any): number {
    const aDate = new Date(a.start_date || a.created_at || 0).getTime();
    const bDate = new Date(b.start_date || b.created_at || 0).getTime();
    if (aDate !== bDate) return aDate - bDate;
    return a.id - b.id;
  }

  private sameScope(a: any, b: any): boolean {
    return a.kit_id === b.kit_id && a.customer_id === b.customer_id;
  }

  private createChain(items: any[], currentContractId?: number): any {
    const timelineItems = items.map(item =>
      this.toTimelineItem(item, currentContractId)
    );
    const totalAmount = items.reduce(
      (sum, item) => sum + parseFloat(item.total_amount?.toString() || '0'),
      0
    );
    const activeAmount = items
      .filter(item => item.status === 'active')
      .reduce(
        (sum, item) => sum + parseFloat(item.total_amount?.toString() || '0'),
        0
      );
    const hasBrokenLink = items.some(
      item =>
        item.previous_contract_id &&
        !items.some(prev => prev.id === item.previous_contract_id)
    );

    return {
      chainId: timelineItems.map(item => item.id).join('-'),
      items: timelineItems,
      contractCount: timelineItems.length,
      totalAmount,
      activeAmount,
      rootContractId: timelineItems[0]?.id,
      latestContractId: timelineItems[timelineItems.length - 1]?.id,
      hasBrokenLink,
      hasCycle: false,
    };
  }

  private collectChainFromRoot(
    root: any,
    successorsByPreviousId: Map<number, any[]>,
    visited: Set<number>,
    path: Set<number>,
    result: any[]
  ): boolean {
    if (path.has(root.id)) {
      return true;
    }
    if (visited.has(root.id)) {
      return false;
    }

    visited.add(root.id);
    path.add(root.id);
    result.push(root);

    let hasCycle = false;
    const successors = successorsByPreviousId.get(root.id) || [];
    successors.sort((a, b) => this.compareContracts(a, b));
    for (const successor of successors) {
      hasCycle =
        this.collectChainFromRoot(
          successor,
          successorsByPreviousId,
          visited,
          path,
          result
        ) || hasCycle;
    }

    path.delete(root.id);
    return hasCycle;
  }

  public buildContractHistory(
    contracts: any[],
    currentContractId?: number
  ): any {
    const scopeSource =
      contracts.find(contract => contract.id === currentContractId) ||
      contracts[0];
    const scopedContracts = scopeSource
      ? contracts
          .filter(contract => this.sameScope(contract, scopeSource))
          .sort((a, b) => this.compareContracts(a, b))
      : [];
    const contractById = new Map(
      scopedContracts.map(contract => [contract.id, contract])
    );
    const successorsByPreviousId = new Map<number, any[]>();

    scopedContracts.forEach(contract => {
      const previous = contract.previous_contract_id
        ? contractById.get(contract.previous_contract_id)
        : null;
      if (previous && this.sameScope(previous, contract)) {
        const successors = successorsByPreviousId.get(previous.id) || [];
        successors.push(contract);
        successorsByPreviousId.set(previous.id, successors);
      }
    });

    const standaloneContracts = scopedContracts
      .filter(contract => {
        const hasPrevious = Boolean(contract.previous_contract_id);
        const hasSuccessor = Boolean(
          successorsByPreviousId.get(contract.id)?.length
        );
        return !hasPrevious && !hasSuccessor;
      })
      .sort((a, b) => this.compareContracts(b, a));

    const visited = new Set<number>();
    const contractChains: any[] = [];
    const roots = scopedContracts.filter(contract => {
      if (!contract.previous_contract_id) {
        return Boolean(successorsByPreviousId.get(contract.id)?.length);
      }
      const previous = contractById.get(contract.previous_contract_id);
      return !previous || !this.sameScope(previous, contract);
    });

    roots.sort((a, b) => this.compareContracts(a, b));
    for (const root of roots) {
      if (visited.has(root.id)) continue;
      const items: any[] = [];
      const hasCycle = this.collectChainFromRoot(
        root,
        successorsByPreviousId,
        visited,
        new Set<number>(),
        items
      );
      if (items.length > 0) {
        contractChains.push({
          ...this.createChain(items, currentContractId),
          hasCycle,
        });
      }
    }

    for (const contract of scopedContracts) {
      if (
        visited.has(contract.id) ||
        standaloneContracts.some(item => item.id === contract.id)
      ) {
        continue;
      }
      const items: any[] = [];
      let current = contract;
      let hasCycle = false;
      const path = new Set<number>();

      while (current) {
        if (path.has(current.id)) {
          hasCycle = true;
          break;
        }
        if (visited.has(current.id)) {
          break;
        }
        path.add(current.id);
        visited.add(current.id);
        items.push(current);
        const successors = successorsByPreviousId.get(current.id) || [];
        current = successors.sort((a, b) => this.compareContracts(a, b))[0];
      }

      if (items.length > 0) {
        items.sort((a, b) => this.compareContracts(a, b));
        contractChains.push({
          ...this.createChain(items, currentContractId),
          hasCycle,
        });
      }
    }

    return {
      contractChains,
      standaloneContracts,
    };
  }

  public buildContractTimeline(
    contracts: any[],
    currentContractId: number
  ): any {
    const history = this.buildContractHistory(contracts, currentContractId);
    const chain = history.contractChains.find(item =>
      item.items.some(contract => contract.id === currentContractId)
    );
    if (chain) {
      return chain;
    }

    const current = history.standaloneContracts.find(
      contract => contract.id === currentContractId
    );
    const items = current
      ? [this.toTimelineItem(current, currentContractId)]
      : [];
    return {
      chainId: current ? String(current.id) : '',
      items,
      contractCount: items.length,
      totalAmount: current
        ? parseFloat(current.total_amount?.toString() || '0')
        : 0,
      activeAmount:
        current?.status === 'active'
          ? parseFloat(current.total_amount?.toString() || '0')
          : 0,
      rootContractId: current?.id,
      latestContractId: current?.id,
      hasBrokenLink: false,
      hasCycle: false,
    };
  }

  private async validateCategory(id: number | null | undefined, kitId: number) {
    if (id == null) return;
    if (!kitId || !await this.contractRepository.manager.countBy(BusinessCategory, { id, kit_id: kitId })) {
      throw new Error('业务分类不属于当前套账');
    }
  }

  private contractFields(dto: UpdateContractDto) {
    const { customer_id, title, project_owner, description, total_amount, start_date, end_date,
      terms, notes, is_renewable, renewal_reminder_days, business_category_id,
      previous_contract_id, contract_type } = dto;
    const fields = { customer_id, title, project_owner, description, total_amount, start_date, end_date,
      terms, notes, is_renewable, renewal_reminder_days, business_category_id,
      previous_contract_id, contract_type };
    for (const key of Object.keys(fields)) if (fields[key] === undefined) delete fields[key];
    return fields;
  }

  /**
   * 创建合同
   */
  async createContract(
    createContractDto: CreateContractDto,
    kitId: number,
    createdBy: number
  ): Promise<any> {
    if (!kitId || !createdBy || !createContractDto.customer_id) throw new Error('请选择套账与客户');
    if (!await this.customerRepository.countBy({id: createContractDto.customer_id, kit_id: kitId})) {
      throw new Error('客户或旧合同不属于当前套账');
    }
    await this.validateCategory(createContractDto.business_category_id, kitId);
    if (createContractDto.previous_contract_id && createContractDto.contract_type !== 'renewal') {
      throw new Error('只有续签合同可指定旧合同');
    }
    // 生成合同编号
    const contractNumber = await this.generateContractNumber();

    const contract = this.contractRepository.create({
      ...this.contractFields(createContractDto),
      contract_number: contractNumber,
      kit_id: kitId,
      created_by: createdBy,
      start_date: DateUtil.parseDate(createContractDto.start_date),
      end_date: DateUtil.parseDate(createContractDto.end_date),
      business_category_id: createContractDto.business_category_id ?? null,
    });

    const savedContract = contract.contract_type === 'renewal'
      ? await this.saveRenewal(contract)
      : await this.contractRepository.save(contract);

    // 同步企业活跃度
    await this.syncCustomerStatus(contract.customer_id);

    // 清除相关缓存
    if (this.statisticsService?.invalidateContractCache) {
      this.statisticsService.invalidateContractCache();
    }

    // 格式化返回数据，处理日期字段
    return this.formatContractResponse(savedContract);
  }

  private async saveRenewal(contract: Contract): Promise<Contract> {
    const id = contract.previous_contract_id;
    if (!id || !Number.isSafeInteger(id) || id < 1 || !contract.customer_id) {
      throw new Error('请选择需要续签的旧合同');
    }
    return this.contractRepository.manager.transaction(async manager => {
      const previous = await manager.findOne(Contract, {
        select: { id: true },
        where: {
          id,
          kit_id: contract.kit_id,
          customer_id: contract.customer_id,
          status: In(renewalSourceStatuses),
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!previous) throw new Error('旧合同不可续签，请重新选择');
      if (await manager.countBy(Contract, { previous_contract_id: id })) {
        throw new Error('该旧合同已续签，请勿重复创建');
      }
      return manager.save(contract);
    });
  }

  /**
   * 获取合同列表（分页）- 包含财务统计信息
   */
  async getContracts(
    query: PaginationQuery & {
      customerId?: number;
      status?: string;
      billingStatus?: string;
      search?: string;
    },
    kitId?: number
  ): Promise<PaginationResult<any>> {
    const {
      page = 1,
      limit = 10,
      sortBy = 'created_at',
      sortOrder = 'DESC',
      customerId,
      status,
      billingStatus,
      search,
    } = query;

    const queryBuilder = this.contractRepository
      .createQueryBuilder('contract')
      .leftJoinAndSelect('contract.customer', 'customer')
      .loadRelationCountAndMap('contract.successorCount', 'contract.successorContracts')
      .leftJoinAndSelect('contract.invoices', 'invoice')
      .leftJoinAndSelect('invoice.payments', 'payment');

    // 按kit_id过滤
    if (kitId) {
      queryBuilder.where('contract.kit_id = :kitId', { kitId });
    }

    // 过滤条件
    if (customerId) {
      queryBuilder.andWhere('contract.customer_id = :customerId', {
        customerId,
      });
    }

    if (status) {
      queryBuilder.andWhere(`(${lifecycleSql('contract')}) = :status`, {
        status, today: businessDay(),
      });
    }

    if (search) {
      queryBuilder.andWhere(
        '(contract.contract_number LIKE :search OR contract.title LIKE :search OR contract.project_owner LIKE :search)',
        { search: `%${search}%` }
      );
    }

    // 如果有财务状态筛选，需要先获取所有数据进行过滤（因为财务状态是计算出来的）
    if (billingStatus) {
      // 获取所有匹配的合同（不分页）
      const allItems = await queryBuilder.getMany();
      const receipts = await this.receiptsFor(allItems);

      // 格式化并计算财务统计
      const formattedItems = await Promise.all(
        allItems.map(async item => {
          const formatted = this.formatContractResponse(item);
          const financialStats = this.calculateFinancialStats(item, receipts.get(item.id));
          return {
            ...formatted,
            ...financialStats,
          };
        })
      );

      // 按财务状态过滤
      const filteredItems = formattedItems.filter(
        item => item.billingStatus === billingStatus
      );

      // 按优先级排序：待收款 > 待开票 > 其他
      filteredItems.sort((a, b) => {
        const priorityMap = {
          pending_payment: 3,
          pending_invoice: 2,
          partial_invoice: 1,
          completed: 0,
        };
        const priorityA = priorityMap[a.billingStatus] || 0;
        const priorityB = priorityMap[b.billingStatus] || 0;

        if (priorityA !== priorityB) {
          return priorityB - priorityA; // 优先级高的在前
        }

        // 优先级相同，按创建时间排序
        return (
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      });

      // 手动分页
      const total = filteredItems.length;
      const offset = (page - 1) * limit;
      const paginatedItems = filteredItems.slice(offset, offset + limit);

      return {
        items: paginatedItems,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    } else {
      // 没有财务状态筛选，按原逻辑进行数据库分页
      // 排序
      queryBuilder.orderBy(`contract.${sortBy}`, sortOrder);

      // 分页
      const offset = (page - 1) * limit;
      queryBuilder.skip(offset).take(limit);

      const [items, total] = await queryBuilder.getManyAndCount();
      const receipts = await this.receiptsFor(items);

      // 格式化返回数据，添加财务统计信息
      const formattedItems = await Promise.all(
        items.map(async item => {
          const formatted = this.formatContractResponse(item);
          const financialStats = this.calculateFinancialStats(item, receipts.get(item.id));
          return {
            ...formatted,
            ...financialStats,
          };
        })
      );

      // 按优先级排序（客户端排序）
      formattedItems.sort((a, b) => {
        const priorityMap = {
          pending_payment: 3,
          pending_invoice: 2,
          partial_invoice: 1,
          completed: 0,
        };
        const priorityA = priorityMap[a.billingStatus] || 0;
        const priorityB = priorityMap[b.billingStatus] || 0;

        if (priorityA !== priorityB) {
          return priorityB - priorityA;
        }

        // 优先级相同，保持数据库排序
        return 0;
      });

      return {
        items: formattedItems,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    }
  }

  /**
   * 获取可关联旧合同列表
   */
  async getPreviousContractOptions(
    customerId: number,
    currentContractId?: number,
    kitId?: number
  ): Promise<any[]> {
    const queryBuilder = this.contractRepository
      .createQueryBuilder('contract')
      .where('contract.customer_id = :customerId', { customerId });

    if (kitId) {
      queryBuilder.andWhere('contract.kit_id = :kitId', { kitId });
    }

    if (currentContractId) {
      queryBuilder.andWhere('contract.id != :currentContractId', {
        currentContractId,
      });
      queryBuilder.andWhere(
        'NOT EXISTS (SELECT 1 FROM contracts linked WHERE linked.previous_contract_id = contract.id AND linked.id != :currentContractId)',
        { currentContractId }
      );
    } else {
      queryBuilder.andWhere('contract.status IN (:...statuses)', {
        statuses: renewalSourceStatuses,
      });
      queryBuilder.andWhere(
        'NOT EXISTS (SELECT 1 FROM contracts linked WHERE linked.previous_contract_id = contract.id)'
      );
    }

    queryBuilder.orderBy('contract.created_at', 'DESC');

    const contracts = await queryBuilder.getMany();
    return contracts.map(contract => this.formatContractResponse(contract));
  }

  async receiptsFor(contracts: Pick<Contract, 'id' | 'kit_id'>[]) {
    const result = new Map<number, { amount: number; count: number }>();
    if (!contracts.length) return result;
    const rows = await this.contractRepository.manager.createQueryBuilder(PaymentAllocation, 'a')
      .innerJoin('a.payment', 'p', "p.kit_id=a.kit_id AND p.status='completed'")
      .select('a.contract_id', 'id').addSelect('SUM(a.amount)', 'amount')
      .addSelect('COUNT(DISTINCT a.payment_id)', 'count')
      .where('a.kit_id=:kitId AND a.contract_id IN (:...ids)', {
        kitId: contracts[0].kit_id, ids: contracts.map(row => row.id),
      })
      .groupBy('a.contract_id')
      .getRawMany<{id:number; amount:string; count:string}>();
    for (const row of rows) result.set(Number(row.id), {amount: Number(row.amount), count: Number(row.count)});
    return result;
  }

  /**
   * 计算合同的财务统计信息
   */
  public calculateFinancialStats(contract: {total_amount: number; kit_id?: number; invoices: Array<{
    id: number; kit_id?: number; invoice_number: string; total_amount: number; status: string;
    bad_debt_amount?: number; payments?: Array<{kit_id?: number; status: string; amount: number}>;
  }>}, receipt?: { amount: number; count: number }) {
    let billed = 0;
    let received = 0;
    let outstanding = 0;
    let excess = 0;
    let writtenOff = 0;
    const invoiceStats = (contract.invoices || [])
      .filter(invoice => invoice.kit_id === contract.kit_id && !['draft', 'cancelled'].includes(invoice.status))
      .map(invoice => {
        const gross = cents(invoice.total_amount);
        const paid = (invoice.payments || [])
          .filter((payment: {kit_id?: number; status: string}) => payment.kit_id === invoice.kit_id && payment.status === 'completed')
          .reduce((sum: number, payment: {amount: number}) => sum + cents(payment.amount), 0);
        const badDebt = cents(invoice.bad_debt_amount);
        const unpaid = Math.max(0, gross - paid - badDebt);
        const overpaid = Math.max(0, paid - gross);
        billed += gross;
        received += paid;
        writtenOff += badDebt;
        outstanding += unpaid;
        excess += overpaid;
        return {
          id: invoice.id,
          invoice_number: invoice.invoice_number,
          total_amount: gross / 100,
          paidAmount: paid / 100,
          unpaidAmount: unpaid / 100,
          overpaidAmount: overpaid / 100,
          status: invoice.status,
        };
      }).sort((a, b) => a.id - b.id);
    const remaining = Math.max(0, cents(contract.total_amount) - billed);
    let billingStatus = 'completed';
    let billingStatusText = '已结清';
    if (!billed) {
      billingStatus = 'pending_invoice';
      billingStatusText = '待开票';
    } else if (outstanding) {
      billingStatus = 'pending_payment';
      billingStatusText = '待收款';
    } else if (remaining) {
      billingStatus = 'partial_invoice';
      billingStatusText = '剩余待开票';
    } else if (excess || writtenOff) {
      billingStatusText = excess ? '有超收' : '含坏账';
    }
    return {
      invoicedAmount: billed / 100,
      uninvoicedAmount: remaining / 100,
      paidAmount: receipt?.amount ?? received / 100,
      invoicePaidAmount: received / 100,
      receiptCount: receipt?.count ?? 0,
      unpaidAmount: outstanding / 100,
      overpaidAmount: excess / 100,
      badDebtAmount: writtenOff / 100,
      invoiceCount: invoiceStats.length,
      billingStatus,
      billingStatusText,
      invoiceStats,
    };
  }

  /**
   * 根据ID获取合同
   */
  async getContractById(id: number, kitId?: number): Promise<any | null> {
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    const contract = await this.contractRepository.findOne({
      where: whereCondition,
      relations: [
        'customer',
        'invoices',
        'invoices.payments',
        'invoice_plans',
        'businessCategory',
      ],
    });

    if (!contract) {
      return null;
    }

    const relatedContracts = await this.contractRepository.find({
      where: {
        customer_id: contract.customer_id,
        kit_id: contract.kit_id,
      } as any,
    });
    const contractTimeline = this.buildContractTimeline(
      relatedContracts,
      contract.id
    );

    const relations = kitId
      ? await this.getContractRelations(contract.id, kitId)
      : [];

    // 开票计划统一按预计开票日期排序：未填日期的排最后，同日按 id 稳定排序
    // 关系加载不保证顺序，这里显式排序，避免关联发票后列表顺序跳动
    const invoicePlans = [...(contract.invoice_plans || [])].sort((a, b) => {
      const dateA = a.planned_invoice_date;
      const dateB = b.planned_invoice_date;
      if (dateA && dateB) {
        const diff = String(dateA).localeCompare(String(dateB));
        if (diff !== 0) return diff;
      } else if (dateA) {
        return -1;
      } else if (dateB) {
        return 1;
      }
      return a.id - b.id;
    });

    return {
      ...this.formatContractResponse(contract),
      ...this.calculateFinancialStats(contract, (await this.receiptsFor([contract])).get(contract.id)),
      invoice_plans: invoicePlans,
      contractTimeline,
      relations,
    };
  }

  /**
   * 更新合同
   */
  async updateContract(
    id: number,
    updateContractDto: UpdateContractDto,
    kitId?: number
  ): Promise<any | null> {
    if (!kitId) throw new Error('请选择当前套账');
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    const contract = await this.contractRepository.findOne({
      where: whereCondition,
    });

    if (!contract) {
      return null;
    }

    // 处理日期字段
    if (updateContractDto.customer_id !== undefined && updateContractDto.customer_id !== contract.customer_id) {
      if (!updateContractDto.customer_id || !await this.customerRepository.countBy({id: updateContractDto.customer_id, kit_id: kitId})) {
        throw new Error('客户不属于当前套账');
      }
      if (contract.previous_contract_id || await this.contractRepository.countBy({previous_contract_id: id, kit_id: kitId})) {
        throw new Error('续签链中的合同不能直接更换客户');
      }
    }
    if (updateContractDto.previous_contract_id !== undefined &&
        (updateContractDto.previous_contract_id ?? null) !== (contract.previous_contract_id ?? null)) {
      throw new Error('请通过创建续签合同关联旧合同');
    }
    await this.validateCategory(updateContractDto.business_category_id,kitId);
    const updateData: UpdateContractDto = this.contractFields(updateContractDto);
    if (updateContractDto.status !== undefined) updateData.status = updateContractDto.status;
    if (updateData.start_date) {
      updateData.start_date = DateUtil.parseDate(updateData.start_date) as any;
    }
    if (updateData.end_date) {
      updateData.end_date = DateUtil.parseDate(updateData.end_date) as any;
    }

    const oldStatus = contract.status;
    const newEnd = updateData.end_date && new Date(updateData.end_date);
    if (
      oldStatus === 'completed' &&
      (!updateData.status || updateData.status === oldStatus) &&
      newEnd && contract.end_date && newEnd > contract.end_date &&
      newEnd.toISOString().slice(0, 10) >= businessDay()
    ) {
      updateData.status = 'active';
    }

    Object.assign(contract, updateData);
    const savedContract = await this.contractRepository.save(contract);

    // 合同状态变更时同步企业活跃度
    if (updateData.status && updateData.status !== oldStatus) {
      await this.syncCustomerStatus(contract.customer_id);
    }

    // 清除相关缓存
    if (this.statisticsService?.invalidateContractCache) {
      this.statisticsService.invalidateContractCache();
    }

    // 格式化返回数据，处理日期字段
    return this.formatContractResponse(savedContract);
  }

  /**
   * 删除合同
   */
  async deleteContract(id: number, kitId?: number): Promise<boolean> {
    if (!kitId) throw new Error('请选择当前套账');
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    const result = await this.contractRepository.delete(whereCondition);
    return result.affected > 0;
  }

  /**
   * 生成合同编号
   */
  private async generateContractNumber(): Promise<string> {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');

    // 查找当月最大编号
    const prefix = `CT${year}${month}`;
    const lastContract = await this.contractRepository
      .createQueryBuilder('contract')
      .where('contract.contract_number LIKE :prefix', { prefix: `${prefix}%` })
      .orderBy('contract.contract_number', 'DESC')
      .getOne();

    let sequence = 1;
    if (lastContract) {
      const lastNumber = lastContract.contract_number.substring(prefix.length);
      sequence = parseInt(lastNumber) + 1;
    }

    return `${prefix}${String(sequence).padStart(4, '0')}`;
  }

  /**
   * 获取合同统计信息（优化版本）
   */
  async getContractStats(year?: number, kitId?: number): Promise<any> {
    const lifecycle = lifecycleSql('contract');
    const queryBuilder = this.contractRepository
      .createQueryBuilder('contract')
      .setParameter('today', businessDay())
      .select([
        'COUNT(*) as total',
        ...['active','completed','pending','expired','conflict','cancelled','expired_non_renewed'].map(
          state => `SUM(CASE WHEN (${lifecycle}) = '${state}' THEN 1 ELSE 0 END) as ${state}`
        ),
        "SUM(CASE WHEN contract.status = 'draft' THEN 1 ELSE 0 END) as draft",
        "SUM(CASE WHEN contract.status NOT IN ('draft','cancelled') THEN contract.total_amount ELSE 0 END) as totalAmount",
      ]);

    if (kitId) {
      queryBuilder.where('contract.kit_id = :kitId', { kitId });
    }

    if (year) {
      queryBuilder.andWhere('YEAR(contract.start_date) = :year', { year });
    }

    const result = await queryBuilder.getRawOne();

    return {
      total: parseInt(result.total) || 0,
      active: parseInt(result.active) || 0,
      completed: parseInt(result.completed) || 0,
      draft: parseInt(result.draft) || 0,
      pending: Number(result.pending) || 0,
      expired: Number(result.expired) || 0,
      conflict: Number(result.conflict) || 0,
      cancelled: Number(result.cancelled) || 0,
      expired_non_renewed: Number(result.expired_non_renewed) || 0,
      totalAmount: parseFloat(result.totalAmount) || 0,
    };
  }

  /**
   * 检查并自动完成符合条件的合同
   * 条件：执行中 + 到期日期已过 + 金额已结清
   */
  async checkAndCompleteEligibleContracts(kitId?: number): Promise<number> {
    const today = businessDay();

    const queryBuilder = this.contractRepository
      .createQueryBuilder('contract')
      .leftJoinAndSelect(
        'contract.invoices',
        'invoice',
        'invoice.kit_id = contract.kit_id'
      )
      .leftJoinAndSelect(
        'invoice.payments',
        'payment',
        'payment.kit_id = invoice.kit_id'
      )
      .where('contract.status = :status', { status: 'active' })
      .andWhere('contract.end_date < :today', { today })
      .andWhere('contract.renewal_confirmed_at IS NULL');

    if (kitId) {
      queryBuilder.andWhere('contract.kit_id = :kitId', { kitId });
    }

    const contracts = await queryBuilder.getMany();
    let completedCount = 0;

    for (const contract of contracts) {
      if (
        contract.invoices.some(
          invoice => invoice.status !== 'cancelled' && invoice.status !== 'paid'
        )
      ) {
        continue;
      }
      const stats = this.calculateFinancialStats(contract);

      // 有坏账的合同不能自动完成
      if (stats.badDebtAmount > 0) {
        continue;
      }

      // 如果财务状态也是已完成 (说明金额结清)
      if (stats.billingStatus === 'completed') {
        await this.contractRepository.update(contract.id, {
          status: 'completed',
          updated_at: new Date(),
        });
        completedCount++;

        // 同步企业活跃度
        await this.syncCustomerStatus(contract.customer_id);
      }
    }

    if (completedCount > 0 && this.statisticsService?.invalidateContractCache) {
      this.statisticsService.invalidateContractCache();
    }

    return completedCount;
  }

  /**
   * 根据附件或发票自动更新合同状态
   * @param contractId 合同ID
   */
  async updateContractStatusByAttachmentsOrInvoices(
    contractId: number
  ): Promise<void> {
    const contract = await this.contractRepository.findOne({
      where: { id: contractId },
      relations: ['attachments', 'invoices'],
    });

    if (!contract) {
      throw new Error('Contract not found');
    }

    // 只有当前状态是 draft 或 active 时才自动更新
    if (contract.status !== 'draft' && contract.status !== 'active') {
      return; // 如果已经是 completed 或 cancelled，不自动改变状态
    }

    // 判断是否有附件或发票
    const hasAttachments =
      contract.attachments && contract.attachments.length > 0;
    const hasInvoices = contract.invoices && contract.invoices.length > 0;
    const shouldBeActive = hasAttachments || hasInvoices;

    const newStatus = shouldBeActive ? 'active' : 'draft';

    if (contract.status !== newStatus) {
      contract.status = newStatus;
      await this.contractRepository.save(contract);

      // 清除相关缓存
      if (this.statisticsService?.invalidateContractCache) {
        this.statisticsService.invalidateContractCache();
      }

      console.log(
        `Contract #${contractId} status updated: ${
          contract.status
        } -> ${newStatus} (attachments: ${
          contract.attachments?.length || 0
        }, invoices: ${contract.invoices?.length || 0})`
      );
    }
  }

  /**
   * 确认不续签：合同状态变为 expired_non_renewed
   */
  async confirmNonRenewal(
    contractId: number,
    dto: ConfirmNonRenewalDto,
    kitId: number,
    userId: number
  ): Promise<any> {
    const contract = await this.contractRepository.findOne({
      where: { id: contractId, kit_id: kitId },
    });
    if (!contract) {
      throw new Error('合同不存在');
    }
    if (contract.status !== 'active') {
      throw new Error('仅执行中的合同可确认不续签');
    }

    const updateData: Partial<Contract> = {
      status: 'expired_non_renewed',
      non_renewal_reason: dto.reason,
      non_renewal_decided_by: userId,
      non_renewal_decided_at: new Date(),
    };

    if (dto.previous_contract_id) {
      updateData.previous_contract_id = dto.previous_contract_id;
    }

    Object.assign(contract, updateData);
    const savedContract = await this.contractRepository.save(contract);

    // 同步企业活跃度
    await this.syncCustomerStatus(contract.customer_id);

    if (this.statisticsService?.invalidateContractCache) {
      this.statisticsService.invalidateContractCache();
    }

    return this.formatContractResponse(savedContract);
  }

  /**
   * 确认续签：记录续签确认时间，避免自动完成
   */
  async confirmRenewal(
    contractId: number,
    kitId: number,
    userId: number
  ): Promise<any> {
    const contract = await this.contractRepository.findOne({
      where: { id: contractId, kit_id: kitId },
    });
    if (!contract) {
      throw new Error('合同不存在');
    }

    contract.renewal_confirmed_at = new Date();
    const savedContract = await this.contractRepository.save(contract);

    return this.formatContractResponse(savedContract);
  }

  /**
   * 根据合同状态同步企业活跃度（自动驱动，不可手动修改）
   * 规则：
   *   - 有任一 active 合同 → status='active'（履约中）
   *   - 无 active 合同，最后合同在 1年内 → status='inactive'，last_contract_end_date 已设置（前端显示"历史合作"）
   *   - 无 active 合同，最后合同超 1年 → status='inactive'，last_contract_end_date 保留实际日期（前端显示"停用"）
   *   - 从未有过任何合同 → status='inactive'，last_contract_end_date=null（前端显示"未合作"）
   */
  async syncCustomerStatus(customerId: number): Promise<void> {
    const activeCount = await this.contractRepository.count({
      where: { customer_id: customerId, status: 'active' },
    });

    if (activeCount > 0) {
      await this.customerRepository.update(customerId, {
        status: 'active',
      });
      return;
    }

    // 无 active 合同，查找最后到期的合同（所有状态都算）
    const lastContract = await this.contractRepository.findOne({
      where: { customer_id: customerId },
      order: { end_date: 'DESC' },
    });

    if (!lastContract || !lastContract.end_date) {
      // 从未有过合同
      await this.customerRepository.update(customerId, {
        status: 'inactive',
        last_contract_end_date: null,
      });
      return;
    }

    // 有过合同，始终保留最后到期日（用于前端区分"历史合作"和"停用"）
    await this.customerRepository.update(customerId, {
      status: 'inactive',
      last_contract_end_date: new Date(lastContract.end_date),
    });
  }

  /**
   * 批量设置合同业务分类
   */
  async batchSetCategory(
    ids: number[],
    categoryId: number | null,
    kitId: number
  ): Promise<{ updated: number }> {
    await this.validateCategory(categoryId,kitId);
    const result = await this.contractRepository
      .createQueryBuilder()
      .update()
      .set({ business_category_id: categoryId, updated_at: new Date() })
      .where('id IN (:...ids)', { ids })
      .andWhere('kit_id = :kitId', { kitId })
      .execute();

    return { updated: result.affected || 0 };
  }

  async createContractRelation(
    sourceContractId: number,
    targetContractId: number,
    relationType: ContractRelation['relation_type'],
    kitId: number,
    createdBy: number,
    remarks?: string
  ): Promise<ContractRelation> {
    if (sourceContractId === targetContractId) {
      throw new Error('源合同和目标合同不能相同');
    }

    const [source, target] = await Promise.all([
      this.contractRepository.findOne({
        where: { id: sourceContractId, kit_id: kitId },
      }),
      this.contractRepository.findOne({
        where: { id: targetContractId, kit_id: kitId },
      }),
    ]);
    if (!source || !target) {
      throw new Error('合同不存在');
    }

    const existing = await this.contractRelationRepository.findOne({
      where: {
        kit_id: kitId,
        source_contract_id: sourceContractId,
        target_contract_id: targetContractId,
        relation_type: relationType,
      },
    });
    if (existing) {
      throw new Error('该合同关系已存在');
    }

    const relation = this.contractRelationRepository.create({
      kit_id: kitId,
      source_contract_id: sourceContractId,
      target_contract_id: targetContractId,
      relation_type: relationType,
      remarks: remarks ?? null,
      created_by: createdBy,
    });

    const saved = await this.contractRelationRepository.save(relation);

    if (this.statisticsService?.invalidateContractCache) {
      this.statisticsService.invalidateContractCache();
    }

    return saved;
  }

  async getContractRelations(
    contractId: number,
    kitId: number
  ): Promise<
    Array<
      ContractRelation & { sourceContract: Contract; targetContract: Contract }
    >
  > {
    return await this.contractRelationRepository.find({
      where: [
        { kit_id: kitId, source_contract_id: contractId },
        { kit_id: kitId, target_contract_id: contractId },
      ],
      relations: ['sourceContract', 'targetContract'],
      order: { created_at: 'ASC' },
    });
  }

  async deleteContractRelation(
    relationId: number,
    kitId: number
  ): Promise<boolean> {
    const result = await this.contractRelationRepository.delete({
      id: relationId,
      kit_id: kitId,
    });
    if (result.affected && this.statisticsService?.invalidateContractCache) {
      this.statisticsService.invalidateContractCache();
    }
    return result.affected > 0;
  }

  async getContractGroup(
    mainContractId: number,
    kitId: number
  ): Promise<{
    main: Contract;
    related: Array<{ relation: ContractRelation; contract: Contract }>;
  }> {
    const main = await this.contractRepository.findOne({
      where: { id: mainContractId, kit_id: kitId },
    });
    if (!main) {
      throw new Error('主合同不存在');
    }

    const relations = await this.contractRelationRepository.find({
      where: {
        kit_id: kitId,
        source_contract_id: mainContractId,
      },
      order: { created_at: 'ASC' },
    });

    if (relations.length === 0) {
      return { main, related: [] };
    }

    const targetIds = relations.map(r => r.target_contract_id);
    const targets = await this.contractRepository.find({
      where: { id: In(targetIds), kit_id: kitId },
    });
    const targetMap = new Map(targets.map(c => [c.id, c]));

    return {
      main,
      related: relations
        .filter(r => targetMap.has(r.target_contract_id))
        .map(r => ({
          relation: r,
          contract: targetMap.get(r.target_contract_id),
        })),
    };
  }
}
