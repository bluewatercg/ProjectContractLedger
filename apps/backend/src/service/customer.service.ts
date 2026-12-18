import { Provide, Inject } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { Contract } from '../entity/contract.entity';
import { Customer } from '../entity/customer.entity';
import {
  CreateCustomerDto,
  UpdateCustomerDto,
  PaginationQuery,
  PaginationResult,
} from '../interface';
import { businessDay, lifecycleSql } from '../utils/contract-lifecycle';

const cooperationStatus = `CASE
  WHEN cooperation.active_count > 0 THEN 'active'
  WHEN cooperation.pending_count > 0 THEN 'pending'
  WHEN cooperation.expired_count > 0 THEN 'expired'
  WHEN cooperation.conflict_count > 0 THEN 'conflict'
  WHEN cooperation.history_count > 0 AND cooperation.draft_count > 0 THEN 'draft_pending'
  WHEN DATE(cooperation.last_end) < :oneYearAgo THEN 'dormant'
  WHEN cooperation.history_count > 0 THEN 'inactive'
  ELSE 'none' END`;

@Provide()
export class CustomerService {
  @InjectEntityModel(Customer)
  customerRepository: Repository<Customer>;

  @Inject()
  statisticsService: any; // 延迟注入避免循环依赖

  @Inject()
  contractService: any; // 同样使用延迟注入或 dynamic injection 如果必要，但 Midway 默认支持循环依赖处理

  private profile(dto: UpdateCustomerDto) {
    const { name, contact_person, phone, email, address, tax_number, bank_account, bank_name, notes } = dto;
    const fields = { name, contact_person, phone, email, address, tax_number, bank_account, bank_name, notes };
    for (const key of Object.keys(fields)) if (fields[key] === undefined) delete fields[key];
    return fields;
  }

  /**
   * 创建客户
   */
  async createCustomer(
    createCustomerDto: CreateCustomerDto,
    kitId: number,
    createdBy: number
  ): Promise<Customer> {
    if (!kitId || !createdBy) throw new Error('请登录并选择当前套账');
    const customer = this.customerRepository.create({
      ...this.profile(createCustomerDto),
      kit_id: kitId,
      created_by: createdBy,
    });
    const savedCustomer = await this.customerRepository.save(customer);

    // 清除相关缓存
    if (this.statisticsService?.invalidateCustomerCache) {
      this.statisticsService.invalidateCustomerCache();
    }

    return savedCustomer;
  }

  private cooperationQuery(kitId?: number) {
    const query = this.customerRepository.createQueryBuilder('customer');
    const today = businessDay();
    const cutoff = new Date(today);
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
    const contracts = query
      .subQuery()
      .select('c.kit_id', 'kit_id')
      .addSelect('c.customer_id', 'customer_id')
      .addSelect('c.end_date', 'end_date')
      .addSelect(lifecycleSql('c'), 'state')
      .from(Contract, 'c')
      .where("c.status <> 'cancelled'");
    if (kitId) {
      query.where('customer.kit_id = :kitId', { kitId });
      contracts.andWhere('c.kit_id = :kitId');
    }
    const summary = query
      .subQuery()
      .select('d.kit_id', 'kit_id')
      .addSelect('d.customer_id', 'customer_id')
      .addSelect(
        "MAX(CASE WHEN d.state <> 'draft' THEN d.end_date END)",
        'last_end'
      )
      .addSelect(
        "MIN(CASE WHEN d.state = 'active' THEN d.end_date END)",
        'nearest_end'
      )
      .addSelect(
        "COUNT(CASE WHEN d.state IN ('completed', 'expired_non_renewed') THEN 1 END)",
        'history_count'
      )
      .from(contracts.getQuery(), 'd')
      .groupBy('d.kit_id, d.customer_id');
    for (const state of ['active', 'pending', 'expired', 'conflict', 'draft']) {
      summary.addSelect(
        `COUNT(CASE WHEN d.state = '${state}' THEN 1 END)`,
        `${state}_count`
      );
    }
    return query
      .leftJoin(
        summary.getQuery(),
        'cooperation',
        'cooperation.customer_id = customer.id AND cooperation.kit_id = customer.kit_id'
      )
      .setParameters({ today, oneYearAgo: cutoff.toISOString().slice(0, 10) });
  }

  private async readCustomerPage(
    query: SelectQueryBuilder<Customer>
  ): Promise<Customer[]> {
    const { entities, raw } = await query
      .addSelect(cooperationStatus, 'cooperation_status')
      .addSelect('cooperation.last_end', 'cooperation_last_end')
      .addSelect('cooperation.nearest_end', 'nearest_end')
      .addSelect('cooperation.active_count', 'active_count')
      .getRawAndEntities<{
        customer_id: number;
        cooperation_status: string;
        cooperation_last_end: Date | string | null;
        nearest_end: Date | string | null;
        active_count: number | string | null;
        nearest_number?: string | null;
      }>();

    const byId = new Map<number, (typeof raw)[number]>();
    for (const row of raw) {
      if (!byId.has(row.customer_id) || row.nearest_number)
        byId.set(row.customer_id, row);
    }
    const { driver } = this.customerRepository.manager.connection;
    const endDateColumn =
      this.customerRepository.metadata.findColumnWithPropertyName(
        'last_contract_end_date'
      )!;
    for (const customer of entities) {
      const row = byId.get(customer.id)!;
      customer.status =
        row.cooperation_status === 'active' ? 'active' : 'inactive';
      Object.assign(customer, {
        cooperation_status: row.cooperation_status,
        nearest_contract_number: row.nearest_number,
        active_contract_count: Number(row.active_count),
        nearest_contract_end_date: driver.prepareHydratedValue(
          row.nearest_end,
          endDateColumn
        ),
      });
      customer.last_contract_end_date = driver.prepareHydratedValue(
        row.cooperation_last_end,
        endDateColumn
      );
    }
    return entities;
  }

  /**
   * 获取客户列表（分页）
   */
  async getCustomers(
    query: PaginationQuery & {
      search?: string;
      hasUnpaidInvoices?: boolean;
      hasActiveContracts?: boolean;
      status?: string;
    },
    kitId?: number
  ): Promise<PaginationResult<Customer>> {
    const {
      page = 1,
      limit = 10,
      sortBy = 'created_at',
      sortOrder = 'DESC',
      search,
      hasUnpaidInvoices,
      hasActiveContracts,
      status,
    } = query;

    const queryBuilder = this.cooperationQuery(kitId);
    if (status)
      queryBuilder.andWhere(`${cooperationStatus} = :status`, { status });
    if (hasActiveContracts)
      queryBuilder.andWhere('cooperation.active_count > 0');

    // 如果需要筛选有未完全收款发票的客户
    if (hasUnpaidInvoices) {
      const unpaid = queryBuilder
        .subQuery()
        .select('1')
        .from(Contract, 'contract')
        .innerJoin(
          'contract.invoices',
          'invoice',
          'invoice.kit_id = contract.kit_id'
        )
        .leftJoin(
          'invoice.payments',
          'payment',
          "payment.kit_id = invoice.kit_id AND payment.status = 'completed'"
        )
        .where('contract.customer_id = customer.id')
        .andWhere('contract.kit_id = customer.kit_id')
        .andWhere("invoice.status IN ('sent', 'overdue')")
        .groupBy('invoice.id, invoice.total_amount')
        .having(
          'ROUND(COALESCE(SUM(payment.amount), 0), 2) < invoice.total_amount'
        );
      queryBuilder.andWhere(`EXISTS ${unpaid.getQuery()}`);
    }

    // 搜索条件
    if (search) {
      const searchCondition =
        '(customer.name LIKE :search OR customer.contact_person LIKE :search OR customer.phone LIKE :search OR customer.email LIKE :search)';
      queryBuilder.andWhere(searchCondition, { search: `%${search}%` });
    }

    // 排序
    if (sortBy === 'status') {
      queryBuilder.orderBy('cooperation_status', sortOrder);
    } else if (sortBy === 'last_contract_end_date') {
      queryBuilder.orderBy('cooperation_last_end', sortOrder);
    } else {
      queryBuilder.orderBy(`customer.${sortBy}`, sortOrder);
    }

    // 分页
    const offset = (page - 1) * limit;
    queryBuilder.offset(offset).limit(limit);

    const [items, total] = await Promise.all([
      this.readCustomerPage(queryBuilder.clone()),
      queryBuilder.getCount(),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * 根据ID获取客户
   */
  async getCustomerById(id: number, kitId?: number): Promise<any | null> {
    const query = this.cooperationQuery(kitId)
      .andWhere('customer.id = :id', { id })
      .leftJoinAndSelect(
        'customer.contracts',
        'contract',
        'contract.kit_id = customer.kit_id'
      )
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
      .addSelect(
        `CASE WHEN contract.end_date = cooperation.nearest_end AND ${lifecycleSql(
          'contract'
        )} = 'active' THEN contract.contract_number END`,
        'nearest_number'
      );
    const [customer] = await this.readCustomerPage(query);
    if (!customer) return null;

    // 丰富合同的财务信息
    if (customer.contracts && customer.contracts.length > 0) {
      const receipts = await this.contractService.receiptsFor(customer.contracts);
      customer.contracts = customer.contracts.map(contract => {
        const stats = this.contractService.calculateFinancialStats(contract, receipts.get(contract.id));
        return {
          ...contract,
          ...stats,
        };
      });
    }

    const contractHistory = this.contractService.buildContractHistory(
      customer.contracts || []
    );

    return {
      ...customer,
      ...contractHistory,
    };
  }

  /**
   * 更新客户
   */
  async updateCustomer(
    id: number,
    updateCustomerDto: UpdateCustomerDto,
    kitId?: number
  ): Promise<Customer | null> {
    if (!kitId) throw new Error('请选择当前套账');
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    const customer = await this.customerRepository.findOne({
      where: whereCondition,
    });

    if (!customer) {
      return null;
    }

    Object.assign(customer, this.profile(updateCustomerDto));
    const savedCustomer = await this.customerRepository.save(customer);

    // 清除相关缓存
    if (this.statisticsService?.invalidateCustomerCache) {
      this.statisticsService.invalidateCustomerCache();
    }

    return savedCustomer;
  }

  /**
   * 删除客户
   */
  async deleteCustomer(id: number, kitId?: number): Promise<boolean> {
    if (!kitId) throw new Error('请选择当前套账');
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    const result = await this.customerRepository.delete(whereCondition);
    return result.affected > 0;
  }

  /**
   * 获取活跃客户数量
   */
  async getActiveCustomersCount(kitId?: number): Promise<number> {
    return this.cooperationQuery(kitId)
      .andWhere('cooperation.active_count > 0')
      .getCount();
  }

  /**
   * 根据状态获取客户列表
   */
  async getCustomersByStatus(
    status: string,
    kitId?: number
  ): Promise<Customer[]> {
    const query = this.cooperationQuery(kitId)
      .andWhere(`${cooperationStatus} = :status`, { status })
      .orderBy('customer.created_at', 'DESC');
    return this.readCustomerPage(query);
  }

  /**
   * 获取客户统计信息（优化版本）
   */
  async getCustomerStats(kitId?: number): Promise<any> {
    const result = await this.cooperationQuery(kitId)
      .select('COUNT(*)', 'total')
      .addSelect(
        'COUNT(CASE WHEN cooperation.active_count > 0 THEN 1 END)',
        'active'
      )
      .getRawOne();
    const total = Number(result.total) || 0;
    const activeCount = Number(result.active) || 0;

    return {
      total,
      active: activeCount,
      inactive: total - activeCount,
    };
  }
}
