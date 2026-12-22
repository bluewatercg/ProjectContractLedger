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

it('backfills missing expiry snapshots without changing the subscription', async () => {
  const service = new SubscriptionRenewalRecordService();
  const record = {
    id: 11, subscription_id: 3, kit_id: 1, renewal_date: '2026-08-23', next_reminder_date: null,
    previous_expiry_date: null, new_expiry_date: null, renewal_period_value: null, renewal_period_unit: null,
    remind_days_after: 0, remind_days_before: 0, reminder_mode: 'daily', fee: null, renewal_method: null,
    status: 'completed', remarks: null, operated_by: null, created_at: new Date(), updated_at: new Date(), operator: null,
  } as any;
  const updated = { ...record, previous_expiry_date: '2026-08-23', new_expiry_date: '2026-09-23' };
  const repository = {
    findOne: jest.fn().mockResolvedValueOnce(record).mockResolvedValue(updated),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  service.renewalRecordRepository = repository as any;
  const result = await service.updateRenewalRecord(11, {
    previous_expiry_date: '2026-08-23', new_expiry_date: '2026-09-23',
  }, 1);
  const condition = repository.update.mock.calls[0][0];
  expect(condition).toMatchObject({ id: 11, kit_id: 1 });
  expect(condition.previous_expiry_date).toBeDefined();
  expect(condition.new_expiry_date).toBeDefined();
  expect(result).toMatchObject({ previous_expiry_date: '2026-08-23', new_expiry_date: '2026-09-23' });
  await expect(service.updateRenewalRecord(11, { previous_expiry_date: '2026-08-23' }, 1))
    .rejects.toThrow('原到期日和新到期日必须同时填写');
});
it('does not overwrite a renewal date changed concurrently or replace a recorded snapshot', async () => {
  const row = {
    id: 11, subscription_id: 3, kit_id: 1, renewal_date: '2026-08-23', next_reminder_date: null,
    previous_expiry_date: null, new_expiry_date: null, renewal_period_value: null, renewal_period_unit: null,
    remind_days_after: 0, remind_days_before: 0, reminder_mode: 'daily', fee: null, renewal_method: null,
    status: 'completed', remarks: null, operated_by: null, created_at: new Date(), updated_at: new Date(), operator: null,
  } as any;
  const concurrent = new SubscriptionRenewalRecordService();
  const concurrentRepo = {
    findOne: jest.fn().mockResolvedValue(row),
    update: jest.fn().mockResolvedValue({ affected: 0 }),
  };
  concurrent.renewalRecordRepository = concurrentRepo as any;
  await expect(concurrent.updateRenewalRecord(11, {
    previous_expiry_date: '2026-08-23', new_expiry_date: '2026-09-23',
  }, 1)).rejects.toThrow('续费记录已变更，请刷新后重试');
  expect(concurrentRepo.update.mock.calls[0][0]).toMatchObject({ id: 11, kit_id: 1 });
  expect(concurrentRepo.update.mock.calls[0][0].previous_expiry_date).toBeDefined();
  expect(concurrentRepo.update.mock.calls[0][0].new_expiry_date).toBeDefined();

  const recorded = new SubscriptionRenewalRecordService();
  const recordedRepo = {
    findOne: jest.fn().mockResolvedValue({ ...row, previous_expiry_date: '2026-08-23' }),
    update: jest.fn(),
  };
  recorded.renewalRecordRepository = recordedRepo as any;
  await expect(recorded.updateRenewalRecord(11, {
    previous_expiry_date: '2026-07-23', new_expiry_date: '2026-08-23',
  }, 1)).rejects.toThrow('已记录的到期日不能覆盖');
  expect(recordedRepo.update).not.toHaveBeenCalled();
});

describe('SubscriptionRenewalRecordService.createRenewalRecord', () => {
  it('extends from the paid-through date, not the early or late payment date', async () => {
    const { service, subscription } = setup('2026-07-22');
    Object.assign(subscription, { start_date: '2026-06-23' });
    const first = await service.createRenewalRecord(5, { renewal_date: '2026-07-12' }, 2, 9);
    expect(first).toMatchObject({ renewal_date: '2026-07-12', previous_expiry_date: '2026-07-22',
      new_expiry_date: '2026-08-22', next_reminder_date: '2026-08-19' });
    const second = await service.createRenewalRecord(5, { renewal_date: '2026-09-02' }, 2, 9);
    expect(second.new_expiry_date).toBe('2026-09-22');
  });

  it('keeps calendar boundaries through February without permanently shifting the next start', async () => {
    for (const [start, previous, next] of [
      ['2026-01-01', '2026-02-28', '2026-03-31'],
      ['2024-01-31', '2024-02-28', '2024-03-30'],
      ['2026-01-08', '2026-02-11', '2026-03-11'],
    ]) {
      const { service, subscription } = setup(previous);
      Object.assign(subscription, { start_date: start });
      const renewal = await service.createRenewalRecord(5, {}, 2, 9);
      expect(renewal.new_expiry_date).toBe(next);
    }
  });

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
