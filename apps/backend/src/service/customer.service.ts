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

const cooperationContracts = ['active', 'completed', 'expired_non_renewed'];

interface CustomerContractSummary {
  active: string;
  lastEnd: string;
}

@Provide()
export class CustomerService {
  @InjectEntityModel(Customer)
  customerRepository: Repository<Customer>;

  @Inject()
  statisticsService: any; // 延迟注入避免循环依赖

  @Inject()
  contractService: any; // 同样使用延迟注入或 dynamic injection 如果必要，但 Midway 默认支持循环依赖处理

  /**
   * 创建客户
   */
  async createCustomer(
    createCustomerDto: CreateCustomerDto,
    kitId: number,
    createdBy: number
  ): Promise<Customer> {
    const customer = this.customerRepository.create({
      ...createCustomerDto,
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

  private customerContractSummary(
    query: SelectQueryBuilder<Customer>
  ): CustomerContractSummary {
    const contracts = query
      .subQuery()
      .from(Contract, 'cooperation_contract')
      .where('cooperation_contract.customer_id = customer.id')
      .andWhere('cooperation_contract.kit_id = customer.kit_id');

    const activeContract = contracts
      .clone()
      .select('1')
      .andWhere("cooperation_contract.status = 'active'");

    return {
      active: `EXISTS ${activeContract.getQuery()}`,
      lastEnd: contracts
        .select('MAX(cooperation_contract.end_date)')
        .andWhere('cooperation_contract.status IN (:...cooperationStatuses)')
        .getQuery(),
    };
  }

  private async readCustomerPage(
    query: SelectQueryBuilder<Customer>,
    summary: CustomerContractSummary
  ): Promise<Customer[]> {
    const { entities, raw } = await query
      .addSelect(
        `CASE WHEN ${summary.active} THEN 'active' ELSE 'inactive' END`,
        'cooperation_status'
      )
      .addSelect(summary.lastEnd, 'cooperation_last_end')
      .setParameter('cooperationStatuses', cooperationContracts)
      .getRawAndEntities<{
        customer_id: number;
        cooperation_status: string;
        cooperation_last_end: Date | string | null;
      }>();

    const byId = new Map<number, (typeof raw)[number]>();
    for (const row of raw) byId.set(row.customer_id, row);
    const { driver } = this.customerRepository.manager.connection;
    const endDateColumn = this.customerRepository.metadata.findColumnWithPropertyName('last_contract_end_date')!;
    for (const customer of entities) {
      const row = byId.get(customer.id)!;
      customer.status = row.cooperation_status;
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

    const queryBuilder = this.customerRepository.createQueryBuilder('customer');

    // 按kit_id过滤
    if (kitId) {
      queryBuilder.where('customer.kit_id = :kitId', { kitId });
    }

    const summary = this.customerContractSummary(queryBuilder);
    queryBuilder.setParameter('cooperationStatuses', cooperationContracts);
    if (status === 'active') {
      queryBuilder.andWhere(summary.active);
    } else if (status === 'inactive' || status === 'dormant') {
      const oneYearAgo = new Date();
      oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
      const comparison = status === 'inactive' ? '>=' : '<';
      queryBuilder.andWhere(`NOT ${summary.active}`);
      queryBuilder.andWhere(`${summary.lastEnd} ${comparison} :oneYearAgo`, {
        oneYearAgo,
      });
    } else if (status) {
      queryBuilder.andWhere('customer.status = :status', { status });
    }

    // 如果需要筛选有未完全收款发票的客户
    if (hasUnpaidInvoices) {
      queryBuilder
        .innerJoin('customer.contracts', 'contract')
        .innerJoin('contract.invoices', 'invoice')
        .leftJoin(
          'invoice.payments',
          'payment',
          'payment.status = :paymentStatus',
          { paymentStatus: 'completed' }
        )
        .andWhere('invoice.status IN (:...invoiceStatuses)', {
          invoiceStatuses: ['draft', 'sent', 'overdue'],
        })
        .groupBy(
          'customer.id, customer.kit_id, customer.name, customer.contact_person, customer.phone, customer.email, customer.address, customer.status, customer.last_contract_end_date, customer.created_at, customer.updated_at'
        )
        .having('COALESCE(SUM(payment.amount), 0) < SUM(invoice.total_amount)');
    }

    // 如果需要筛选有活跃合同的客户
    if (hasActiveContracts && !hasUnpaidInvoices) {
      queryBuilder
        .innerJoin('customer.contracts', 'contract')
        .andWhere('contract.status IN (:...contractStatuses)', {
          contractStatuses: ['draft', 'active', 'signed'],
        })
        .groupBy(
          'customer.id, customer.kit_id, customer.name, customer.contact_person, customer.phone, customer.email, customer.address, customer.status, customer.last_contract_end_date, customer.created_at, customer.updated_at'
        );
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
    queryBuilder.skip(offset).take(limit);

    const [items, total] = await Promise.all([
      this.readCustomerPage(queryBuilder.clone(), summary),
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
    const whereCondition: any = { id };
    if (kitId) {
      whereCondition.kit_id = kitId;
    }

    const customer = await this.customerRepository.findOne({
      where: whereCondition,
      relations: [
        'contracts',
        'contracts.invoices',
        'contracts.invoices.payments',
      ],
    });

    if (!customer) return null;

    let lastContractEnd: Date | null = null;
    customer.status = 'inactive';
    for (const contract of customer.contracts || []) {
      if (
        contract.kit_id !== customer.kit_id ||
        !cooperationContracts.includes(contract.status)
      ) {
        continue;
      }
      if (contract.status === 'active') customer.status = 'active';
      if (
        contract.end_date && (!lastContractEnd || contract.end_date > lastContractEnd)
      ) {
        lastContractEnd = contract.end_date;
      }
    }
    customer.last_contract_end_date = lastContractEnd;

    // 丰富合同的财务信息
    if (customer.contracts && customer.contracts.length > 0) {
      customer.contracts = customer.contracts.map(contract => {
        const stats = this.contractService.calculateFinancialStats(contract);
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

    Object.assign(customer, updateCustomerDto);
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
    const query = this.customerRepository.createQueryBuilder('customer');
    query.where(this.customerContractSummary(query).active);
    if (kitId) query.andWhere('customer.kit_id = :kitId', { kitId });
    return query.getCount();
  }

  /**
   * 根据状态获取客户列表
   */
  async getCustomersByStatus(
    status: string,
    kitId?: number
  ): Promise<Customer[]> {
    const query = this.customerRepository.createQueryBuilder('customer');
    const summary = this.customerContractSummary(query);
    if (status === 'active' || status === 'inactive') {
      query.where(status === 'active' ? summary.active : `NOT ${summary.active}`);
    } else {
      query.where('customer.status = :status', { status });
    }
    if (kitId) query.andWhere('customer.kit_id = :kitId', { kitId });
    return this.readCustomerPage(
      query.orderBy('customer.created_at', 'DESC'),
      summary
    );
  }

  /**
   * 获取客户统计信息（优化版本）
   */
  async getCustomerStats(kitId?: number): Promise<any> {
    const queryBuilder = this.customerRepository.createQueryBuilder('customer');
    const { active } = this.customerContractSummary(queryBuilder);
    queryBuilder.select('COUNT(*)', 'total');
    queryBuilder.addSelect(`SUM(CASE WHEN ${active} THEN 1 ELSE 0 END)`, 'active');

    if (kitId) {
      queryBuilder.where('customer.kit_id = :kitId', { kitId });
    }

    const result = await queryBuilder.getRawOne();
    const total = Number(result.total) || 0;
    const activeCount = Number(result.active) || 0;

    return {
      total,
      active: activeCount,
      inactive: total - activeCount,
    };
  }
}
