import { Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { SubscriptionRenewalRecord } from '../entity/subscription-renewal-record.entity';
import { SubscriptionRecord } from '../entity/subscription-record.entity';
import { businessDay, dateOnly, period, reminder, subscriptionExpiry, RenewalInput } from './subscription-schedule';
import type { SubscriptionRenewalRecordResponse } from '../interface';

type RenewalResponse = Omit<SubscriptionRenewalRecordResponse, 'reminder_mode'> & Pick<SubscriptionRenewalRecord,
  'reminder_mode' | 'remind_days_after' | 'previous_expiry_date' | 'new_expiry_date' | 'renewal_period_unit' | 'renewal_period_value'>;

@Provide()
export class SubscriptionRenewalRecordService {
  @InjectEntityModel(SubscriptionRenewalRecord)
  renewalRecordRepository: Repository<SubscriptionRenewalRecord>;

  async createRenewalRecord(subscriptionId: number, dto: RenewalInput, kitId: number, operatedBy?: number): Promise<RenewalResponse> {
    return this.renewalRecordRepository.manager.transaction(async manager => {
      const sub = await manager.findOne(SubscriptionRecord, {
        where: { id: subscriptionId, kit_id: kitId }, lock: { mode: 'pessimistic_write' },
      });
      if (!sub) throw new Error('订阅不存在');
      const records = manager.getRepository(SubscriptionRenewalRecord);
      const record = new SubscriptionRenewalRecord();
      record.subscription_id = subscriptionId;
      record.kit_id = kitId;
      record.status = dto.status ?? 'active';
      record.renewal_date = dto.renewal_date ? dateOnly(dto.renewal_date) : businessDay();
      record.fee = dto.fee ?? null;
      record.renewal_method = dto.renewal_method ?? null;
      record.remarks = dto.remarks ?? null;
      record.operated_by = operatedBy ?? null;

      if (record.status !== 'active') {
        if (!['completed', 'voided'].includes(record.status)) throw new Error('续费状态无效');
        record.next_reminder_date = dto.next_reminder_date ? dateOnly(dto.next_reminder_date) : null;
        record.reminder_mode = dto.reminder_mode ?? 'daily';
        record.remind_days_before = dto.remind_days_before ?? 0;
        record.remind_days_after = dto.remind_days_after ?? 0;
        return this.toResponse(await records.save(record));
      }

      if (!sub.current_expiry_date) throw new Error('请先设置当前到期日');
      const previous = dateOnly(sub.current_expiry_date);
      if (dto.previous_expiry_date !== undefined && dateOnly(dto.previous_expiry_date) !== previous) {
        throw new Error('当前到期日已变更，请刷新后重新登记');
      }
      const cycle = period({ renewal_period_value: dto.renewal_period_value, renewal_period_unit: dto.renewal_period_unit }, sub);
      const expiry = dto.new_expiry_date !== undefined ? dateOnly(dto.new_expiry_date)
        : subscriptionExpiry(sub.start_date, cycle.renewal_period_value, cycle.renewal_period_unit, previous);
      if (expiry <= previous) throw new Error('新到期日必须晚于原到期日');
      const schedule = reminder(expiry, {
        reminder_mode: dto.reminder_mode, remind_days_before: dto.remind_days_before,
        remind_days_after: dto.remind_days_after, next_reminder_start_date: dto.next_reminder_date,
      }, sub);
      record.previous_expiry_date = previous;
      record.new_expiry_date = expiry;
      record.next_reminder_date = schedule.next_reminder_start_date;
      record.reminder_mode = schedule.reminder_mode;
      record.remind_days_before = schedule.remind_days_before;
      record.remind_days_after = schedule.remind_days_after;
      Object.assign(record, cycle);
      await records.update({ subscription_id: subscriptionId, kit_id: kitId, status: 'active' }, { status: 'completed' });
      const saved = await records.save(record);
      Object.assign(sub, cycle, schedule, {
        current_expiry_date: expiry, active_renewal_record_id: saved.id, updated_by: operatedBy ?? null,
      });
      await manager.save(sub);
      return this.toResponse(saved);
    });
  }

  async updateRenewalRecord(recordId: number, dto: RenewalInput, kitId: number): Promise<RenewalResponse> {
    const record = await this.renewalRecordRepository.findOne({ where: { id: recordId, kit_id: kitId } });
    if (!record) throw new Error('续费记录不存在');
    if (dto.status !== undefined && dto.status !== record.status) throw new Error('不能通过编辑切换续费状态');
    const fields: Partial<SubscriptionRenewalRecord> = {};
    if (dto.renewal_date !== undefined) fields.renewal_date = dto.renewal_date ? dateOnly(dto.renewal_date) : null;
    if (dto.fee !== undefined) fields.fee = dto.fee;
    if (dto.renewal_method !== undefined) fields.renewal_method = dto.renewal_method;
    if (dto.remarks !== undefined) fields.remarks = dto.remarks;
    const hasPrevious = dto.previous_expiry_date !== undefined;
    const hasNew = dto.new_expiry_date !== undefined;
    if (hasPrevious || hasNew) {
      if (!dto.previous_expiry_date || !dto.new_expiry_date) throw new Error('原到期日和新到期日必须同时填写');
      const previous = dateOnly(dto.previous_expiry_date);
      const next = dateOnly(dto.new_expiry_date);
      if (next <= previous) throw new Error('新到期日必须晚于原到期日');
      if (record.previous_expiry_date && dateOnly(record.previous_expiry_date) !== previous ||
          record.new_expiry_date && dateOnly(record.new_expiry_date) !== next) {
        throw new Error('已记录的到期日不能覆盖');
      }
      fields.previous_expiry_date = previous;
      fields.new_expiry_date = next;
    }
    if (Object.keys(fields).length) {
      const result = await this.renewalRecordRepository.update({
        id: recordId,
        kit_id: kitId,
        previous_expiry_date: record.previous_expiry_date == null ? IsNull() : dateOnly(record.previous_expiry_date),
        new_expiry_date: record.new_expiry_date == null ? IsNull() : dateOnly(record.new_expiry_date),
      }, fields);
      if (result.affected !== 1) throw new Error('续费记录已变更，请刷新后重试');
    }
    return this.getRenewalRecord(recordId, kitId);
  }

  async getRenewalRecord(recordId: number, kitId: number): Promise<RenewalResponse> {
    const record = await this.renewalRecordRepository.findOne({
      where: { id: recordId, kit_id: kitId } as any,
      relations: ['operator'],
    });

    if (!record) {
      throw new Error('续费记录不存在');
    }

    return this.toResponse(record);
  }

  async getRenewalRecordsBySubscription(subscriptionId: number, kitId: number): Promise<RenewalResponse[]> {
    const records = await this.renewalRecordRepository.find({
      where: { subscription_id: subscriptionId, kit_id: kitId } as any,
      order: { created_at: 'DESC', id: 'DESC' },
      relations: ['operator'],
    });

    return records.map(record => this.toResponse(record));
  }

  async getActiveRenewalRecord(subscriptionId: number, kitId: number): Promise<RenewalResponse | null> {
    const record = await this.renewalRecordRepository.findOne({
      where: { subscription_id: subscriptionId, kit_id: kitId, status: 'active' } as any,
      relations: ['operator'],
    });

    return record ? this.toResponse(record) : null;
  }

  async deleteRenewalRecord(recordId: number, kitId: number): Promise<boolean> {
    const record = await this.renewalRecordRepository.findOne({
      where: { id: recordId, kit_id: kitId } as any,
    });

    if (!record) {
      return false;
    }

    await this.renewalRecordRepository.remove(record);
    return true;
  }

  private toResponse(record: SubscriptionRenewalRecord): RenewalResponse {
    const response: RenewalResponse = {
      id: record.id,
      subscription_id: record.subscription_id,
      kit_id: record.kit_id,
      renewal_date: record.renewal_date ? dateOnly(record.renewal_date) : null,
      next_reminder_date: record.next_reminder_date ? dateOnly(record.next_reminder_date) : null,
      previous_expiry_date: record.previous_expiry_date,
      new_expiry_date: record.new_expiry_date,
      renewal_period_unit: record.renewal_period_unit,
      renewal_period_value: record.renewal_period_value,
      remind_days_after: record.remind_days_after,
      remind_days_before: record.remind_days_before,
      reminder_mode: record.reminder_mode,
      fee: record.fee,
      renewal_method: record.renewal_method,
      status: record.status,
      remarks: record.remarks,
      operated_by: record.operated_by,
      created_at: record.created_at.toISOString(),
      updated_at: record.updated_at.toISOString(),
    };

    if (record.operator) {
      response.operator = {
        id: record.operator.id,
        username: record.operator.username,
      };
    }

    return response;
  }
}