import { ContractService } from '../../src/service/contract.service';
import { ReminderService } from '../../src/service/reminder.service';

describe('contract service period', () => {
  beforeEach(() =>
    jest.useFakeTimers().setSystemTime(new Date('2026-12-14T17:00:00Z'))
  );
  afterEach(() => {
    jest.useRealTimers();
  });

  it('reopens a completed contract extended to a current date', async () => {
    const service = new ContractService();
    const contract = {
      id: 1,
      kit_id: 1,
      customer_id: 3,
      status: 'completed',
      end_date: new Date('2026-11-30'),
    };
    service.contractRepository = {
      findOne: async () => contract,
      save: async row => row,
    } as any;
    jest.spyOn(service, 'syncCustomerStatus').mockResolvedValue(undefined);
    const result = await service.updateContract(
      1,
      { end_date: '2027-05-31', status: 'completed' },
      1
    );
    expect(result.status).toBe('active');
  });

  it('keeps the last day in service and flags the following day as expired', async () => {
    const service = new ReminderService();
    const query = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      getMany: async () =>
        ['2026-12-15', '2026-12-14'].map(end_date => ({
          end_date: new Date(end_date),
          contract_number: 'CT',
          status: 'active',
        })),
    };
    service.contractRepository = { createQueryBuilder: () => query } as any;
    const items = await service.getContractFulfillmentReminders(1);
    expect(items.map(item => item.daysUntilDue)).toEqual([0, -1]);
    expect(items[0].title).toContain('今日到期');
    expect(items[1].title).toContain('已到期');
  });
});
