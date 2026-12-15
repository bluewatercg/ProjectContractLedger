import { Workbook } from 'exceljs';
import { ExportService } from '../../src/service/export.service';
import { ReportService } from '../../src/service/report.service';
import { StatisticsService } from '../../src/service/statistics.service';

it('clears reports when contracts change', () => {
  const stats = new StatisticsService();
  stats.reportService = new ReportService();
  const clear = jest.spyOn(stats.reportService, 'clearCache');
  stats.invalidateContractCache();
  expect(clear).toHaveBeenCalled();
});

it('uses calendar quarters and includes the entire last day for reconciliation', async () => {
  const reports = new ReportService();
  const query = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    clone: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getRawOne: async () => ({}),
    getRawMany: async () => [],
  };
  Object.assign(reports, {
    reconciliationRepository: { createQueryBuilder: () => query },
  });
  await reports.getReconciliationReport({
    kitId: 1,
    groupBy: 'quarter',
    endDate: '2024-12-31',
  });
  expect(query.select).toHaveBeenCalledWith(
    expect.stringContaining('QUARTER(reconciliation.reconciled_at)'),
    'period'
  );
  expect(
    query.andWhere.mock.calls.filter(
      ([sql, params]) =>
        sql.includes('reconciled_at < :') &&
        Object.values(params).includes('2025-01-01')
    )
  ).toHaveLength(3);
});

const invoice = {
  summary: {
    totalCount: 1,
    totalAmount: 100,
    paidCount: 1,
    paidAmount: 120.25,
    overpaidAmount: 20.25,
    unpaidAmount: 0,
    overdueCount: 0,
    overdueAmount: 0,
  },
  trend: [{ periodLabel: '2024-Q1', count: 1, amount: 100 }],
  statusDistribution: [
    { statusLabel: '已支付', count: 1, amount: 100, percentage: 100 },
  ],
};
const exporter = new ExportService();
it('keeps Excel summary, trend and distribution amounts numeric', async () => {
  const book = new Workbook();
  await book.xlsx.load(await exporter.exportToExcel(invoice, 'invoice'));
  const rows = new Map();
  book.worksheets[0].eachRow(row => rows.set(row.getCell(1).value, row));
  expect(rows.get('发票总额').getCell(2).value).toBe(100);
  expect(rows.get('超收金额').getCell(2).value).toBe(20.25);
  expect(rows.get('2024-Q1').getCell(3).value).toBe(100);
  expect(rows.get('已支付').getCell(3).value).toBe(100);
});
it('exports excess receipts separately in CSV', async () => {
  expect((await exporter.exportToCsv(invoice, 'invoice')).toString()).toContain(
    '超收金额,20.25'
  );
});
