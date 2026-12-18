import { SubscriptionRenewalRecordService } from '../../src/service/subscription-renewal-record.service';

const setup = (expiry = '2024-01-31') => {
  const service = new SubscriptionRenewalRecordService();
  const subscription = {
    id: 5, kit_id: 2, current_expiry_date: expiry, renewal_period_value: 1,
    renewal_period_unit: 'month', remind_days_before: 3, reminder_mode: 'daily', remind_days_after: 2,
  };
  const records = {
    update: jest.fn(),
    save: jest.fn(async record => ({ ...record, id: 7, created_at: new Date(), updated_at: new Date() })),
  };
  const manager = {
    findOne: jest.fn().mockResolvedValue(subscription),
    getRepository: jest.fn().mockReturnValue(records),
    save: jest.fn(),
  };
  const transaction = jest.fn(work => work(manager));
  service.renewalRecordRepository = { manager: { transaction } } as unknown as typeof service.renewalRecordRepository;
  return { service, manager, records, subscription };
};

describe('SubscriptionRenewalRecordService.createRenewalRecord', () => {
  it('locks within the kit, closes old active rows without removing attachments and rolls from expiry', async () => {
    const { service, manager, records } = setup();
    const record = await service.createRenewalRecord(5, { renewal_date: '2024-02-03', fee: 0 }, 2, 9);
    expect(manager.findOne).toHaveBeenCalledWith(expect.anything(), {
      where: { id: 5, kit_id: 2 }, lock: { mode: 'pessimistic_write' },
    });
    expect(records.update).toHaveBeenCalledWith({ subscription_id: 5, kit_id: 2, status: 'active' }, { status: 'completed' });
    expect(record).toMatchObject({
      id: 7, renewal_date: '2024-02-03', previous_expiry_date: '2024-01-31', new_expiry_date: '2024-02-29',
      next_reminder_date: '2024-02-26', fee: 0, remind_days_after: 2,
    });
    expect(manager.save).toHaveBeenCalledWith(expect.objectContaining({
      current_expiry_date: '2024-02-29', next_reminder_start_date: '2024-02-26', active_renewal_record_id: 7, updated_by: 9,
    }));
  });

  it('uses an edited expiry and clears disabled reminders', async () => {
    const { service, manager } = setup();
    await service.createRenewalRecord(5, {
      new_expiry_date: '2024-03-01', reminder_mode: 'none', renewal_period_value: 2, renewal_period_unit: 'day',
    }, 2, 9);
    expect(manager.save).toHaveBeenCalledWith(expect.objectContaining({
      current_expiry_date: '2024-03-01', next_reminder_start_date: null, reminder_mode: 'none',
    }));
  });

  it('clamps leap days, and supports calendar days across year boundaries', async () => {
    const first = await setup('2024-02-29').service.createRenewalRecord(5, { renewal_period_unit: 'year' }, 2, 9);
    expect(first.new_expiry_date).toBe('2025-02-28');
    const second = await setup('2024-12-31').service.createRenewalRecord(5, { renewal_period_unit: 'day' }, 2, 9);
    expect(second.new_expiry_date).toBe('2025-01-01');
  });

  it('rejects stale, invalid or non-extending submissions before closing any record', async () => {
    const { service, records } = setup();
    for (const dto of [{ previous_expiry_date: '2024-01-01' }, { new_expiry_date: '2024-01-31' },
      { new_expiry_date: '2024-02-30' }, { renewal_period_value: 0 }, { remind_days_after: -1 }]) {
      await expect(service.createRenewalRecord(5, dto, 2, 9)).rejects.toThrow();
    }
    expect(records.update).not.toHaveBeenCalled();
    expect(records.save).not.toHaveBeenCalled();
  });

  it('preserves the current active record when adding completed history', async () => {
    const { service, records, manager } = setup();
    await service.createRenewalRecord(5, { renewal_date: '2023-01-01', status: 'completed' }, 2, 9);
    expect(records.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('propagates main-row errors out of the transaction', async () => {
    const { service, manager } = setup();
    manager.save.mockRejectedValue(new Error('更新失败'));
    await expect(service.createRenewalRecord(5, {}, 2, 9)).rejects.toThrow('更新失败');
  });
});
