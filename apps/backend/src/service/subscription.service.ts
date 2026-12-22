import { Provide, Inject } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Repository } from 'typeorm';
import { SubscriptionRecord } from '../entity/subscription-record.entity';
import { SubscriptionType } from '../entity/subscription-type.entity';
import { SubscriptionRenewalLog } from '../entity/subscription-renewal-log.entity';
import { SubscriptionRenewalAttachmentService } from './subscription-renewal-attachment.service';
import { SubscriptionPushLog } from '../entity/subscription-push-log.entity';
import { SubscriptionRenewalRecordService } from './subscription-renewal-record.service';
import { businessDay, dateOnly, period, reminder, subscriptionExpiry, RenewalInput, SubscriptionInput, SubscriptionUpdate } from './subscription-schedule';
import {
  SubscriptionQuery,
  PaginationResult,
} from '../interface';

export interface DueSubscription {
  id: number;
  kit_id?: number;
  fee?: number | null;
  push_date?: string;
  name: string;
  subject: string;
  owner_name?: string;
  renewal_url?: string;
  current_expiry_date?: string;
  type?: {
    id: number;
    name: string;
  };
  owner?: {
    id: number;
    username: string;
    full_name: string;
  };
  daysUntilExpiry?: number;
  renewalRecord?: any;
}

@Provide()
export class SubscriptionService {
  @InjectEntityModel(SubscriptionRecord)
  subscriptionRepository: Repository<SubscriptionRecord>;

  @InjectEntityModel(SubscriptionType)
  typeRepository: Repository<SubscriptionType>;

  @InjectEntityModel(SubscriptionRenewalLog)
  renewalLogRepository: Repository<SubscriptionRenewalLog>;

  @InjectEntityModel(SubscriptionPushLog)
  pushLogRepository: Repository<SubscriptionPushLog>;

  @Inject()
  subscriptionRenewalAttachmentService: SubscriptionRenewalAttachmentService;

  @Inject()
  subscriptionRenewalRecordService: SubscriptionRenewalRecordService;

  async getSubscriptionTypes(kitId: number): Promise<SubscriptionType[]> {
    return await this.typeRepository
      .createQueryBuilder('type')
      .where('type.kit_id = :kitId', { kitId })
      .andWhere('type.status = :status', { status: 'active' })
      .orderBy('type.sort_order', 'ASC')
      .addOrderBy('type.id', 'ASC')
      .getMany();
  }

  async getSubscriptions(query: SubscriptionQuery, kitId: number): Promise<PaginationResult<SubscriptionRecord>> {
    const qb = this.subscriptionRepository
      .createQueryBuilder('subscription')
      .leftJoinAndSelect('subscription.type', 'type')
      .leftJoinAndSelect('subscription.creator', 'creator')
      .leftJoinAndSelect('subscription.updater', 'updater')
      .leftJoinAndSelect('subscription.owner', 'owner')
      .where('subscription.kit_id = :kitId', { kitId });

    if (query.search) {
      qb.andWhere('(subscription.name LIKE :search OR subscription.subject LIKE :search OR subscription.notes LIKE :search)', {
        search: `%${query.search}%`,
      });
    }

    if (query.status) {
      qb.andWhere('subscription.status = :status', { status: query.status });
    }

    if (query.type_id) {
      qb.andWhere('subscription.type_id = :typeId', { typeId: query.type_id });
    }

    const page = query.page || 1;
    const limit = query.limit || 20;

    const [items, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .orderBy('subscription.created_at', 'DESC')
      .getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getSubscriptionById(id: number, kitId: number): Promise<SubscriptionRecord> {
    const subscription = await this.subscriptionRepository
      .createQueryBuilder('subscription')
      .leftJoinAndSelect('subscription.type', 'type')
      .leftJoinAndSelect('subscription.creator', 'creator')
      .leftJoinAndSelect('subscription.updater', 'updater')
      .leftJoinAndSelect('subscription.owner', 'owner')
      .leftJoinAndSelect('subscription.kit', 'kit')
      .where('subscription.id = :id', { id })
      .andWhere('subscription.kit_id = :kitId', { kitId })
      .getOne();

    if (!subscription) {
      throw new Error('订阅不存在');
    }

    return subscription;
  }

  async createSubscription(dto: SubscriptionInput, kitId: number, userId: number): Promise<SubscriptionRecord> {
    const cycle = period(dto);
    const expiry = dto.current_expiry_date
      ? dateOnly(dto.current_expiry_date)
      : subscriptionExpiry(dto.start_date, cycle.renewal_period_value, cycle.renewal_period_unit);
    this.validateSubscriptionDateRange(dto.start_date, expiry);
    await this.requireType(dto.type_id, kitId);
    const subscription = new SubscriptionRecord();
    subscription.kit_id = kitId;
    subscription.type_id = dto.type_id;
    subscription.name = dto.name;
    subscription.subject = dto.subject;
    subscription.provider = dto.provider || null;
    subscription.renewal_url = dto.renewal_url || null;
    subscription.start_date = dto.start_date ? dateOnly(dto.start_date) : null;
    subscription.current_expiry_date = expiry;
    Object.assign(subscription, cycle, reminder(expiry, dto));
    subscription.owner_name = dto.owner_name || null;
    subscription.owner_user_id = dto.owner_user_id || null;
    subscription.cc_user_ids = dto.cc_user_ids ? (Array.isArray(dto.cc_user_ids) ? dto.cc_user_ids.join(',') : dto.cc_user_ids) : null;
    subscription.cc_names = dto.cc_names || null;
    subscription.fee = dto.fee ?? null;
    subscription.notes = dto.notes || null;
    subscription.status = dto.status || 'active';
    subscription.created_by = userId;
    subscription.updated_by = userId;

    const saved = await this.subscriptionRepository.save(subscription);
    return await this.getSubscriptionById(saved.id, kitId);
  }

  async updateSubscription(id: number, dto: SubscriptionUpdate, kitId: number, userId: number): Promise<SubscriptionRecord> {
    await this.subscriptionRepository.manager.transaction(async manager => {
      const repository = manager.getRepository(SubscriptionRecord);
      const subscription = await repository.findOne({
        where: { id, kit_id: kitId }, lock: { mode: 'pessimistic_write' },
      });
      if (!subscription) throw new Error('订阅不存在');
      if (dto.previous_expiry_date !== undefined && dto.previous_expiry_date !== subscription.current_expiry_date) {
        throw new Error('当前到期日已变更，请刷新后重新编辑');
      }
      if (dto.type_id !== undefined && dto.type_id !== subscription.type_id) {
        await this.requireType(dto.type_id, kitId, manager.getRepository(SubscriptionType));
      }
      this.applyUpdate(subscription, dto, userId);
      await repository.save(subscription);
    });
    return this.getSubscriptionById(id, kitId);
  }

  private applyUpdate(subscription: SubscriptionRecord, dto: SubscriptionUpdate, userId: number) {
    const startDate = dto.start_date !== undefined ? dto.start_date : subscription.start_date;
    const expiryDate = dto.current_expiry_date !== undefined ? dateOnly(dto.current_expiry_date) : subscription.current_expiry_date;
    this.validateSubscriptionDateRange(startDate, expiryDate);

    if (dto.type_id !== undefined) subscription.type_id = dto.type_id;
    if (dto.name !== undefined) subscription.name = dto.name;
    if (dto.subject !== undefined) subscription.subject = dto.subject;
    if (dto.provider !== undefined) subscription.provider = dto.provider || null;
    if (dto.renewal_url !== undefined) subscription.renewal_url = dto.renewal_url || null;
    if (dto.start_date !== undefined) subscription.start_date = dto.start_date ? dateOnly(dto.start_date) : null;
    if (dto.renewal_period_unit !== undefined || dto.renewal_period_value !== undefined) {
      Object.assign(subscription, period(dto, subscription));
    }
    const recalculate = expiryDate !== subscription.current_expiry_date ||
      (dto.remind_days_before !== undefined && dto.remind_days_before !== subscription.remind_days_before);
    if (recalculate || dto.next_reminder_start_date !== undefined || dto.reminder_mode !== undefined || dto.remind_days_after !== undefined) {
      const manual = dto.next_reminder_start_date;
      const start = recalculate ? (manual === subscription.next_reminder_start_date ? null : manual)
        : manual === undefined ? subscription.next_reminder_start_date : manual;
      Object.assign(subscription, reminder(expiryDate, { ...dto, next_reminder_start_date: start }, subscription));
    }
    subscription.current_expiry_date = expiryDate;
    if (dto.owner_name !== undefined) subscription.owner_name = dto.owner_name || null;
    if (dto.owner_user_id !== undefined) subscription.owner_user_id = dto.owner_user_id || null;
    if (dto.cc_user_ids !== undefined) subscription.cc_user_ids = dto.cc_user_ids ? (Array.isArray(dto.cc_user_ids) ? dto.cc_user_ids.join(',') : dto.cc_user_ids) : null;
    if (dto.cc_names !== undefined) subscription.cc_names = dto.cc_names || null;
    if (dto.fee !== undefined) subscription.fee = dto.fee ?? null;
    if (dto.notes !== undefined) subscription.notes = dto.notes || null;
    if (dto.status !== undefined) subscription.status = dto.status;
    subscription.updated_by = userId;
  }

  private validateSubscriptionDateRange(startDate: string | Date | null | undefined, expiryDate: string | Date | null | undefined): void {
    if (!startDate || !expiryDate) return;
    if (dateOnly(startDate) > dateOnly(expiryDate)) {
      throw new Error('订阅起始日期不能晚于当前到期日');
    }
  }

  private async requireType(id: number, kitId: number, repository = this.typeRepository) {
    if (!Number.isSafeInteger(id) || id <= 0 || !(await repository.findOne({ where: { id, kit_id: kitId } }))) {
      throw new Error('事项类型不存在');
    }
  }


  async disableSubscription(id: number, kitId: number, userId: number): Promise<boolean> {
    const result = await this.subscriptionRepository.update({ id, kit_id: kitId }, { status: 'inactive', updated_by: userId });
    return result.affected > 0;
  }

  async enableSubscription(id: number, kitId: number, userId: number): Promise<boolean> {
    const result = await this.subscriptionRepository.update({ id, kit_id: kitId }, { status: 'active', updated_by: userId });
    return result.affected > 0;
  }

  async renewSubscription(id: number, data: RenewalInput, kitId: number, userId: number): Promise<SubscriptionRecord> {
    await this.subscriptionRenewalRecordService.createRenewalRecord(id, { ...data, status: 'active' }, kitId, userId);

    return await this.getSubscriptionById(id, kitId);
  }

  async getRenewalLogs(subscriptionId: number, kitId: number): Promise<SubscriptionRenewalLog[]> {
    return await this.renewalLogRepository
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.operator', 'operator')
      .leftJoinAndSelect('log.attachments', 'attachments')
      .where('log.subscription_id = :subscriptionId', { subscriptionId })
      .andWhere('log.kit_id = :kitId', { kitId })
      .orderBy('log.operated_at', 'DESC')
      .getMany();
  }

  async deleteRenewalLog(subscriptionId: number, renewalLogId: number, kitId: number): Promise<boolean> {
    const log = await this.renewalLogRepository.findOne({
      where: { id: renewalLogId, subscription_id: subscriptionId, kit_id: kitId } as any,
    });
    if (!log) {
      return false;
    }

    await this.subscriptionRenewalAttachmentService.deleteAttachmentsByRenewalLogId(renewalLogId, kitId);
    await this.renewalLogRepository.remove(log);
    return true;
  }

  async getDueSubscriptionsForPush(kitId: number, today: Date = new Date(), excludePushed = true): Promise<DueSubscription[]> {
    if (!Number.isSafeInteger(kitId) || kitId <= 0) throw new Error('请选择套账');
    const pushDate = businessDay(today);
    const queryBuilder = this.subscriptionRepository.createQueryBuilder('subscription')
      .leftJoinAndSelect('subscription.type', 'type')
      .leftJoinAndSelect('subscription.owner', 'owner')
      .where('subscription.status = :status', { status: 'active' })
      .andWhere('subscription.kit_id = :kitId', { kitId });

    const [subscriptions, pushed] = await Promise.all([
      queryBuilder.orderBy('subscription.current_expiry_date', 'ASC').addOrderBy('subscription.id', 'ASC').getMany(),
      excludePushed ? this.pushLogRepository.find({ where: { kit_id: kitId, push_date: pushDate }, select: ['subscription_id'] }) : [],
    ]);
    const sent = new Set(pushed.map(log => log.subscription_id));
    const result: DueSubscription[] = [];
    for (const sub of subscriptions) {
      if (sub.kit_id !== kitId || sub.status !== 'active' || !sub.current_expiry_date || sub.reminder_mode === 'none' || sent.has(sub.id)) continue;
      const expiry = dateOnly(sub.current_expiry_date);
      const days = (Date.parse(expiry) - Date.parse(pushDate)) / 86400000;
      if (days < 0) {
        if (-days > (sub.remind_days_after ?? 0)) continue;
      } else {
        const start = sub.next_reminder_start_date ? dateOnly(sub.next_reminder_start_date)
          : reminder(expiry, {}, sub).next_reminder_start_date;
        if (sub.reminder_mode === 'once' ? start !== pushDate : start > pushDate) continue;
      }
      sent.add(sub.id);
      result.push({
        id: sub.id, kit_id: kitId, name: sub.name, subject: sub.subject, owner_name: sub.owner_name,
        renewal_url: sub.renewal_url, type: sub.type, owner: sub.owner, current_expiry_date: expiry,
        fee: sub.fee == null ? null : Number(sub.fee), daysUntilExpiry: days, push_date: pushDate,
      });
    }
    return result;
  }

  async markSubscriptionsPushed(items: DueSubscription[], kitId: number): Promise<void> {
    if (!items.length) return;
    if (!Number.isSafeInteger(kitId) || kitId <= 0 || items.some(item => item.kit_id !== undefined && item.kit_id !== kitId)) {
      throw new Error('推送套账不匹配');
    }
    const logs = items.map(item => ({
      subscription_id: item.id, kit_id: kitId, push_date: item.push_date ?? businessDay(),
      push_type: item.daysUntilExpiry < 0 ? 'overdue' as const : 'reminder' as const,
      days_until_expiry: item.daysUntilExpiry ?? null,
    }));
    await this.pushLogRepository.createQueryBuilder().insert().into(SubscriptionPushLog)
      .values(logs).orIgnore().execute();
  }
}