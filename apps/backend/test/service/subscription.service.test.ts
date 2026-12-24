import { SubscriptionService } from '../../src/service/subscription.service';

const createService = () => {
  const service = new SubscriptionService();
  
  // Mock query builder methods
  const mockQueryBuilder = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    getMany: jest.fn().mockResolvedValue([]),
    getOne: jest.fn().mockResolvedValue(null),
    innerJoin: jest.fn().mockReturnThis(),
    innerJoinAndSelect: jest.fn().mockReturnThis(),
  };
  
  service.subscriptionRepository = {
    manager: { transaction: jest.fn(work => work({ getRepository: () => service.subscriptionRepository })) },
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    create: jest.fn(data => data),
    save: jest.fn(async data => ({ id: data.id || 1, ...data })),
    findOne: jest.fn(),
  } as any;
  service.typeRepository = {
    findOne: jest.fn(),
    create: jest.fn(data => data),
    save: jest.fn(async data => ({ id: data.id || 1, ...data })),
    count: jest.fn(),
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
  } as any;
  service.renewalLogRepository = {
    create: jest.fn(data => data),
    save: jest.fn(async data => ({ id: 1, ...data })),
    findOne: jest.fn(),
    remove: jest.fn(async data => data),
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
  } as any;
  service.pushLogRepository = {
    find: jest.fn().mockResolvedValue([]),
    create: jest.fn(data => data),
    save: jest.fn(async data => ({ id: 1, ...data })),
  } as any;
  service.subscriptionRenewalAttachmentService = {
    deleteAttachmentsByRenewalLogId: jest.fn(),
  } as any;
  service.subscriptionRenewalRecordService = {
    createRenewalRecord: jest.fn(),
  } as any;
  return service;
};

describe('SubscriptionService.getSubscriptionTypes', () => {
  it('returns active types for the current kit in display order', async () => {
    const service = createService();
    const types = [{ id: 2, kit_id: 7, name: '域名', sort_order: 1, status: 'active' }];
    const queryBuilder = service.typeRepository.createQueryBuilder('type') as any;
    queryBuilder.getMany.mockResolvedValue(types);

    await expect(service.getSubscriptionTypes(7)).resolves.toEqual(types);
    expect(queryBuilder.where).toHaveBeenCalledWith('type.kit_id = :kitId', { kitId: 7 });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith('type.status = :status', { status: 'active' });
    expect(queryBuilder.orderBy).toHaveBeenCalledWith('type.sort_order', 'ASC');
  });
});

describe('SubscriptionService.createSubscription', () => {
  it('derives the first inclusive term and reminder unless an expiry was supplied', async () => {
    const service = createService();
    (service.typeRepository.findOne as jest.Mock).mockResolvedValue({ id: 1, kit_id: 2, status: 'active' });
    service.getSubscriptionById = jest.fn().mockResolvedValue({ id: 1 });
    const input = { type_id: 1, name: '年费', subject: '主体', owner_name: '负责人', start_date: '2026-12-11',
      renewal_period_value: 1, renewal_period_unit: 'year', remind_days_before: 2 } as const;
    await service.createSubscription(input, 2, 9);
    expect(service.subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      current_expiry_date: '2027-12-10', next_reminder_start_date: '2027-12-08',
    }));
    await service.createSubscription({ ...input, current_expiry_date: '2027-01-01' }, 2, 9);
    expect(service.subscriptionRepository.save).toHaveBeenLastCalledWith(expect.objectContaining({
      current_expiry_date: '2027-01-01', next_reminder_start_date: '2026-12-30',
    }));
  });

  it('creates subscription with correct data', async () => {
    const service = createService();
    (service.typeRepository.findOne as jest.Mock).mockResolvedValue({ id: 1, kit_id: 2, status: 'active' });
    
    // Mock the getSubscriptionById method to return the created subscription
    service.getSubscriptionById = jest.fn().mockResolvedValue({
      id: 1,
      kit_id: 2,
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      provider: '腾讯云',
      owner_name: '张三',
      cc_names: '李四,王五',
      fee: 300,
      notes: '年度认证费用',
      status: 'active',
    });
    
    await service.createSubscription({
      current_expiry_date: '2026-04-01',
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      provider: '腾讯云',
      owner_name: '张三',
      cc_names: '李四,王五',
      fee: 300,
      notes: '年度认证费用',
      status: 'active'
    } as any, 2, 9);

    expect(service.subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      remind_days_before: 45,
      next_reminder_start_date: '2026-02-15',
      kit_id: 2,
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      provider: '腾讯云',
      owner_name: '张三',
      cc_names: '李四,王五',
      fee: 300,
      notes: '年度认证费用',
      status: 'active',
      created_by: 9,
      updated_by: 9
    }));
  });
});

describe('SubscriptionService.updateSubscription', () => {
  it('rejects edits based on the previous term after a renewal', async () => {
    const service = createService();
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue({
      id: 5, kit_id: 2, current_expiry_date: '2027-01-31',
    });
    await expect(service.updateSubscription(5, {
      previous_expiry_date: '2026-01-31', current_expiry_date: '2026-01-31',
    }, 2, 9)).rejects.toThrow('当前到期日已变更');
    expect(service.subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('updates subscription with correct data', async () => {
    const service = createService();
    const subscription = {
      id: 5,
      kit_id: 2,
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      provider: '腾讯云',
      owner_name: '张三',
      cc_names: '李四,王五',
      fee: 300,
      notes: '年度认证费用',
      status: 'active',
    };
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue(subscription);
    
    // Mock the getSubscriptionById method to return the updated subscription
    service.getSubscriptionById = jest.fn().mockResolvedValue({
      ...subscription,
      name: '企微认证更新',
      fee: 400,
      status: 'inactive',
    });

    await service.updateSubscription(5, { 
      name: '企微认证更新', 
      fee: 400,
      status: 'inactive'
    }, 2, 9);

    expect(service.subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({ 
      name: '企微认证更新',
      fee: 400,
      status: 'inactive',
      updated_by: 9
    }));
  });

  it('updates expiry and renewal period fields from the edit form', async () => {
    const service = createService();
    const subscription = {
      id: 5,
      kit_id: 2,
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      current_expiry_date: '2026-10-13',
      renewal_period_value: 1,
      renewal_period_unit: 'month',
      remind_days_before: 30,
      reminder_mode: 'daily',
      status: 'active',
    };
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue(subscription);
    service.getSubscriptionById = jest.fn().mockResolvedValue(subscription);

    await service.updateSubscription(5, {
      current_expiry_date: '2026-11-13',
      renewal_period_value: 2,
      renewal_period_unit: 'month',
    }, 2, 9);

    expect(service.subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      current_expiry_date: '2026-11-13',
      next_reminder_start_date: '2026-10-14',
      renewal_period_value: 2,
      renewal_period_unit: 'month',
    }));
  });
  it('saves a nullable subscription start date', async () => {
    const service = createService();
    const subscription = {
      id: 5,
      kit_id: 2,
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      current_expiry_date: '2026-10-13',
      start_date: null,
      status: 'active',
    };
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue(subscription);
    service.getSubscriptionById = jest.fn().mockResolvedValue(subscription);

    await service.updateSubscription(5, { start_date: '2026-09-13' }, 2, 9);

    expect(service.subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      start_date: '2026-09-13',
    }));
  });

  it('preserves a null start date for legacy subscriptions', async () => {
    const service = createService();
    const subscription = {
      id: 5,
      kit_id: 2,
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      current_expiry_date: '2026-10-13',
      start_date: null,
      status: 'active',
    };
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue(subscription);
    service.getSubscriptionById = jest.fn().mockResolvedValue(subscription);

    await service.updateSubscription(5, { notes: '旧订阅' }, 2, 9);

    expect(service.subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({ start_date: null }));
  });
  it('rejects a start date later than the expiry date', async () => {
    const service = createService();
    const subscription = {
      id: 5,
      kit_id: 2,
      current_expiry_date: new Date('2026-10-13'),
      start_date: null,
      status: 'active',
    };
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue(subscription);

    await expect(service.updateSubscription(5, { start_date: '2026-11-13' }, 2, 9))
      .rejects.toThrow('订阅起始日期不能晚于当前到期日');
    expect(service.subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('does not change status when updating without specifying status', async () => {
    const service = createService();
    const subscription = {
      id: 5,
      kit_id: 2,
      type_id: 1,
      name: '企微认证',
      subject: '主体',
      provider: '腾讯云',
      owner_name: '张三',
      cc_names: '李四,王五',
      fee: 300,
      notes: '年度认证费用',
      status: 'inactive',
    };
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue(subscription);
    
    // Mock the getSubscriptionById method to return the subscription with same status
    service.getSubscriptionById = jest.fn().mockResolvedValue({
      ...subscription,
      status: 'inactive',
    });

    await service.updateSubscription(5, { notes: '已重新续费' }, 2, 9);

    expect(service.subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'inactive' }));
  });

  it('toggles status without writing a stale expiry over a concurrent renewal', async () => {
    const service = createService();
    await service.disableSubscription(5, 2, 9);
    expect(service.subscriptionRepository.update).toHaveBeenCalledWith(
      { id: 5, kit_id: 2 }, { status: 'inactive', updated_by: 9 }
    );
    await service.enableSubscription(5, 2, 9);
    expect(service.subscriptionRepository.update).toHaveBeenCalledWith(
      { id: 5, kit_id: 2 }, { status: 'active', updated_by: 9 }
    );
  });
});

describe('SubscriptionService.renewSubscription', () => {
  it('creates renewal record when renewing subscription', async () => {
    const service = createService();
    const subscription = {
      id: 5,
      kit_id: 2,
      name: '企微认证',
      subject: '主体',
      provider: '腾讯云',
      owner_name: '张三',
      cc_names: '李四,王五',
      fee: 300,
      notes: '年度认证费用',
      status: 'active',
    };
    (service.subscriptionRepository.findOne as jest.Mock).mockResolvedValue(subscription);
    
    // Mock the getSubscriptionById method to return the renewed subscription
    service.getSubscriptionById = jest.fn().mockResolvedValue(subscription);

    await service.renewSubscription(5, {
      renewal_date: '2024-01-15',
      next_reminder_date: '2024-12-01',
      remind_days_before: 30,
      reminder_mode: 'daily',
      fee: 400,
      renewal_method: '在线支付',
      remarks: '已续费'
    }, 2, 9);

    expect(service.subscriptionRenewalRecordService.createRenewalRecord).toHaveBeenCalledWith(5, {
      renewal_date: '2024-01-15',
      next_reminder_date: '2024-12-01',
      remind_days_before: 30,
      reminder_mode: 'daily',
      fee: 400,
      renewal_method: '在线支付',
      remarks: '已续费',
      status: 'active'
    }, 2, 9);
  });
});

describe('SubscriptionService.deleteRenewalLog', () => {
  it('deletes renewal attachments before removing the renewal log', async () => {
    const service = createService();
    const log = { id: 7, subscription_id: 3, kit_id: 2 };
    (service.renewalLogRepository.findOne as jest.Mock).mockResolvedValue(log);

    const result = await service.deleteRenewalLog(3, 7, 2);

    expect(result).toBe(true);
    expect(service.subscriptionRenewalAttachmentService.deleteAttachmentsByRenewalLogId).toHaveBeenCalledWith(7, 2);
    expect(service.renewalLogRepository.remove).toHaveBeenCalledWith(log);
  });

  it('returns false when deleting a missing renewal log', async () => {
    const service = createService();
    (service.renewalLogRepository.findOne as jest.Mock).mockResolvedValue(null);

    const result = await service.deleteRenewalLog(3, 7, 2);

    expect(result).toBe(false);
    expect(service.subscriptionRenewalAttachmentService.deleteAttachmentsByRenewalLogId).not.toHaveBeenCalled();
  });
});

describe('SubscriptionService.getDueSubscriptionsForPush', () => {
  const row = {
    id: 8, kit_id: 2, status: 'active', name: '证书', subject: '主体',
    current_expiry_date: '2026-06-10', remind_days_before: 2, reminder_mode: 'daily',
    remind_days_after: 2, renewal_url: 'https://example.org/renew',
  };

  it('does not start a renewed annual reminder 353 days early, including on the dashboard', async () => {
    const service = createService();
    const annual = { ...row, current_expiry_date: '2027-12-12', next_reminder_start_date: '2026-12-13', remind_days_before: 30 };
    const qb = service.subscriptionRepository.createQueryBuilder();
    (qb.getMany as jest.Mock).mockResolvedValue([annual, { ...annual, id: 9, reminder_mode: 'once' }]);
    const due = (date: string, excludePushed = true) => service.getDueSubscriptionsForPush(2, new Date(date), excludePushed);
    expect(await due('2026-12-24')).toEqual([]);
    expect(await due('2026-12-24', false)).toEqual([]);
    expect(await due('2027-11-11')).toEqual([]);
    expect(await due('2027-11-12')).toMatchObject([{ id: 8, daysUntilExpiry: 30 }, { id: 9, daysUntilExpiry: 30 }]);
    expect(await due('2027-11-13')).toMatchObject([{ id: 8 }]);

    (qb.getOne as jest.Mock).mockResolvedValue(annual);
    (qb.getManyAndCount as jest.Mock).mockResolvedValue([[annual], 1]);
    expect((await service.getSubscriptionById(8, 2)).next_reminder_start_date).toBe('2027-11-12');
    expect((await service.getSubscriptions({}, 2)).items[0].next_reminder_start_date).toBe('2027-11-12');
    expect(service.subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('defaults missing leads to 45 days without overriding explicit same-day or longer leads', async () => {
    const service = createService();
    const qb = service.subscriptionRepository.createQueryBuilder();
    const annual = { ...row, current_expiry_date: '2027-12-12' };
    (qb.getMany as jest.Mock).mockResolvedValue([
      { ...annual, remind_days_before: undefined },
      { ...annual, id: 9, remind_days_before: null, next_reminder_start_date: '2026-12-13' },
      { ...annual, id: 10, remind_days_before: 0, next_reminder_start_date: '2026-12-13' },
      { ...annual, id: 11, remind_days_before: 60 },
    ]);
    const ids = async (day: string) => (await service.getDueSubscriptionsForPush(2, new Date(day))).map(s => s.id);
    expect(await ids('2027-10-27')).toEqual([11]);
    expect(await ids('2027-10-28')).toEqual([8, 9, 11]);
    expect(await ids('2027-12-12')).toEqual([8, 9, 10, 11]);
  });

  it('uses the main expiry and Shanghai calendar even without a renewal', async () => {
    const service = createService();
    const qb = service.subscriptionRepository.createQueryBuilder() as jest.Mocked<ReturnType<typeof service.subscriptionRepository.createQueryBuilder>>;
    qb.getMany.mockResolvedValue([row] as unknown as Awaited<ReturnType<typeof qb.getMany>>);
    const due = (time: string) => service.getDueSubscriptionsForPush(2, new Date(time));
    expect(await due('2026-06-07T15:59:59Z')).toEqual([]);
    expect(await due('2026-06-07T16:00:00Z')).toMatchObject([{
      id: 8, daysUntilExpiry: 2, current_expiry_date: '2026-06-10', renewal_url: row.renewal_url,
    }]);
    expect(await due('2026-06-10')).toMatchObject([{ daysUntilExpiry: 0 }]);
    expect(await due('2026-06-11')).toMatchObject([{ daysUntilExpiry: -1 }]);
    expect(await due('2026-06-12')).toMatchObject([{ daysUntilExpiry: -2 }]);
    expect(await due('2026-06-13')).toEqual([]);
    expect(qb.andWhere).toHaveBeenCalledWith('subscription.kit_id = :kitId', { kitId: 2 });
  });

  it('honors manual starts, once, disabled and finite overdue reminders', async () => {
    const service = createService();
    const qb = service.subscriptionRepository.createQueryBuilder() as jest.Mocked<ReturnType<typeof service.subscriptionRepository.createQueryBuilder>>;
    qb.getMany.mockResolvedValue([
      { ...row, reminder_mode: 'once', next_reminder_start_date: '2026-06-09' },
      { ...row, id: 9, reminder_mode: 'none' },
      { ...row, id: 10, current_expiry_date: null },
      { ...row, id: 11, status: 'inactive' },
      { ...row, id: 12, remind_days_after: 0 },
    ] as unknown as Awaited<ReturnType<typeof qb.getMany>>);
    const ids = async (date: string) => (await service.getDueSubscriptionsForPush(2, new Date(date))).map(x => x.id);
    expect(await ids('2026-06-08')).toEqual([12]);
    expect(await ids('2026-06-09')).toEqual([8, 12]);
    expect(await ids('2026-06-10')).toEqual([12]);
    expect(await ids('2026-06-11')).toEqual([8]);
  });

  it('only suppresses reminders after successful delivery, with the selected business day', async () => {
    const service = createService();
    const qb = service.subscriptionRepository.createQueryBuilder() as jest.Mocked<ReturnType<typeof service.subscriptionRepository.createQueryBuilder>>;
    qb.getMany.mockResolvedValue([row] as unknown as Awaited<ReturnType<typeof qb.getMany>>);
    const logs: unknown[] = [];
    const insert = {
      insert: jest.fn().mockReturnThis(), into: jest.fn().mockReturnThis(),
      values: jest.fn(values => { logs.push(...values); return insert; }),
      orIgnore: jest.fn().mockReturnThis(), execute: jest.fn(),
    };
    service.pushLogRepository.createQueryBuilder = jest.fn().mockReturnValue(insert);
    const query = () => service.getDueSubscriptionsForPush(2, new Date('2026-06-10T16:10:00Z'));
    const items = await query();
    expect(await query()).toEqual(items);
    await service.markSubscriptionsPushed(items, 2);
    expect(logs).toMatchObject([{
      kit_id: 2, push_date: '2026-06-11', subscription_id: 8, push_type: 'overdue', days_until_expiry: -1,
    }]);
    (service.pushLogRepository.find as jest.Mock).mockResolvedValue(logs);
    expect(await query()).toEqual([]);
    expect(await service.getDueSubscriptionsForPush(2, new Date('2026-06-11'), false)).toEqual(items);
  });
});