import { StatisticsController } from '../../src/controller/statistics.controller';
import { StatisticsService } from '../../src/service/statistics.service';

it('isolates cached cash by kit and year and replaces stale data on refresh', async () => {
  const controller = new StatisticsController();
  const stats = new StatisticsService();
  controller.statisticsService = stats;
  const state = { kitId: 0 };
  Object.assign(controller, { ctx: { state } });
  let balance = 20;
  Object.assign(stats, {
    customerService: { getCustomerStats: async () => ({ active: 1 }) },
    contractService: {
      checkAndCompleteEligibleContracts: async () => 0,
      getContractStats: async () => ({ totalAmount: 200, active: 1 }),
    },
    invoiceService: { getInvoiceStats: async () => ({ totalAmount: 100, paidAmount: 0, unpaidAmount: 100 }) },
    paymentService: { getPaymentStats: async (year: number, kit: number) => ({ totalAmount: balance * kit + year - 2024 }) },
    unallocatedAmount: async () => balance,
  });
  expect(await controller.getDashboardStats(2024)).toMatchObject({ success: false, code: 400 });
  state.kitId = 1;
  expect(await controller.getDashboardStats(0)).toMatchObject({ success: false, code: 400 });
  expect((await controller.getDashboardStats(2024)).data.summary.paidAmount).toBe(20);
  balance = 30;
  expect((await controller.getDashboardStats(2025)).data.summary.paidAmount).toBe(31);
  state.kitId = 2;
  expect((await controller.getDashboardStats(2024)).data.summary.paidAmount).toBe(60);
  state.kitId = 1;
  expect((await controller.getDashboardStats(2024, 'true')).data.summary).toMatchObject({ paidAmount: 30, unpaidAmount: 100 });
  expect((await controller.getDashboardStats(2024)).data.summary.paidAmount).toBe(30);
});
