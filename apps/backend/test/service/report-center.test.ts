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

it('rejects unscoped and malformed requests before querying', async () => {
  const reports = new ReportService();
  await expect(reports.getFinancialSummary({})).rejects.toThrow('套账');
  await expect(reports.getPaymentReport({ kitId: 0 })).rejects.toThrow('套账');
  await expect(reports.getInvoiceReport({ kitId: 1, endDate: '2025-02-29' })).rejects.toThrow('日期');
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

it('quotes grouped amounts and explains the selected issue period', async () => {
  const data = { ...invoice, summary: { ...invoice.summary, totalAmount: 12345.6 } };
  const csv = (await exporter.exportToCsv(data, 'invoice', { kitId: 1, startDate: '2024-01-01', endDate: '2024-03-31' })).toString();
  expect(csv).toContain('发票总额,"12,345.60"');
  expect(csv).toContain('开票日');
  expect(csv).toContain('2024-01-01 至 2024-03-31');
});
