import { existsSync } from 'fs';
import { Provide } from '@midwayjs/core';
import * as ExcelJS from 'exceljs';
import * as PDFDocument from 'pdfkit';

import { ReportQueryParams } from '../interface';

const titles = { contract: '合同报表', invoice: '发票报表', payment: '收款报表', reconciliation: '对账报表', financial: '财务汇总' };
const basis = {
  contract: '按合同开始日，不含草稿和已取消合同',
  invoice: '按开票日，不含草稿和作废发票；累计已收为所选发票截至查询时的实际分配额，含跨期收款，超收不抵扣其他欠款',
  payment: '按到账日，已完成收款每笔计一次，含无票和未分配款',
  reconciliation: '按到账日统计已完成收款当前核对状态；免审已核对，驳回待核对，待审批不计入已核对',
};
type Cell = string | number | { amount: number };
const money = (amount: number) => ({ amount });
const percent = (n: number) => n.toFixed(2) + '%';
const format = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = (cell: Cell) => typeof cell === 'object' ? format.format(cell.amount) : String(cell ?? '');
function reportRows(data: any, type: string, params: ReportQueryParams): Cell[][] {
  if (!Object.prototype.hasOwnProperty.call(titles, type)) throw new Error('不支持的报表类型');
  const { kitId, startDate, endDate, groupBy = 'month' } = params;
  const range = startDate || endDate ? `${startDate || '不限'} 至 ${endDate || '不限'}（含首尾）` : '全部时间';
  const rows: Cell[][] = [[titles[type]], [`${kitId ? `套账 #${kitId} · ` : ''}${range} · ${ {day:'按日', month:'按月', quarter:'按季度', year:'按年'}[groupBy] } · 单位：元`]];
  function append(kind: string, report: any) {
    const s = report.summary;
    rows.push([], [basis[kind]]);
    if (kind === 'contract') rows.push(['合同总额', money(s.totalAmount)], ['有效合同', s.totalCount], ['履约中', s.activeCount], ['已完成', s.completedCount], ['平均合同金额', money(s.averageAmount)]);
    if (kind === 'invoice') rows.push(['发票总额', money(s.totalAmount)], ['有效发票', s.totalCount], ['已结清', s.paidCount], ['所选发票累计已收', money(s.paidAmount)], ['待收款', money(s.unpaidAmount)], ['超收金额', money(s.overpaidAmount)], ['逾期数量', s.overdueCount], ['逾期金额', money(s.overdueAmount)]);
    if (kind === 'payment') rows.push(['期间到账', money(s.totalAmount)], ['收款笔数', s.totalCount], ['平均每笔', money(s.averageAmount)], ['已分配到合同', money(s.allocatedAmount)], ['其中暂未开票', money(s.uninvoicedAmount)], ['仍待分配', money(s.unallocatedAmount)]);
    const checks = kind === 'reconciliation';
    if (checks) rows.push(['期间收款', s.totalCount], ['已核对', s.checkedCount], ['待审批', s.pendingCount], ['待核对', s.uncheckedCount]);
    if (type === 'financial') return;
    rows.push([], checks ? ['统计周期', '到账笔数', '已核对', '待审批', '待核对', '已核对占比', '日期范围'] : ['统计周期', '数量', '金额（元）', '金额占比', '日期范围']);
    for (const item of report.trend) {
      const share = item.percentage ?? (s.totalAmount ? item.amount / s.totalAmount * 100 : 0);
      rows.push(checks ? [item.periodLabel, item.count, item.checkedCount, item.pendingCount, item.uncheckedCount, percent(share), item.dateRange] : [item.periodLabel, item.count, money(item.amount), percent(share), item.dateRange]);
    }
    rows.push([], checks ? ['核对状态', '笔数', '笔数占比'] : [kind === 'payment' ? '收款方式' : '状态', '数量', '金额（元）', '数量占比']);
    for (const item of report.methodDistribution || report.statusDistribution) {
      rows.push(checks ? [item.statusLabel, item.count, percent(item.percentage)] : [item.methodLabel || item.statusLabel, item.count, money(item.amount), percent(item.percentage)]);
    }
  }
  if (type === 'financial') {
    const h = data.financialHealth;
    rows.push(['履约中合同占比', percent(h.activeRate)], ['已开票回收率', percent(h.collectionEfficiency)], ['合同分配进度', percent(h.allocationRate)], ['已核对占比', percent(h.checkedRate)]);
    for (const kind of Object.keys(basis)) append(kind, data[kind + 's']);
    rows.push([], ['统计周期', '合同金额（元）', '开票金额（元）', '实际到账（元）']);
    for (const item of data.trend) {
      rows.push([item.periodLabel, money(item.contractAmount), money(item.invoiceAmount), money(item.paymentAmount)]);
    }
  } else append(type, data);
  return rows;
}

@Provide()
export class ExportService {
  async exportToExcel(data: any, reportType: string, params: ReportQueryParams = {}): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('报表数据');
    for (const cells of reportRows(data, reportType, params)) {
      const row = sheet.addRow(cells.map(cell => typeof cell === 'object' ? cell.amount : cell));
      if (cells.length === 1) {
        sheet.mergeCells(`A${row.number}:G${row.number}`);
        row.getCell(1).font = { bold: true };
      }
      cells.forEach((cell, i) => {
        if (typeof cell === 'object') row.getCell(i + 1).numFmt = '#,##0.00';
      });
    }
    sheet.columns.forEach(column => { column.width = 28; });
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  async exportToCsv(data: any, reportType: string, params: ReportQueryParams = {}): Promise<Buffer> {
    const csv = reportRows(data, reportType, params).map(row => row.map(cell => {
      const value = text(cell);
      return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    }).join(',')).join('\r\n');
    return Buffer.from('\uFEFF' + csv, 'utf-8');
  }

  async exportToPdf(data: any, reportType: string, params: ReportQueryParams = {}): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks: Buffer[] = [];

      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const font = [
        process.env.REPORT_PDF_FONT,
        '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
        'C:/Windows/Fonts/msyh.ttc',
        '/System/Library/Fonts/PingFang.ttc',
      ].find(path => path && existsSync(path));
      if (!font) throw new Error('请安装中文字体或配置 REPORT_PDF_FONT');
      if (font.toLowerCase().endsWith('.ttc')) {
        const family = font.endsWith('msyh.ttc')
          ? 'MicrosoftYaHei'
          : font.endsWith('PingFang.ttc')
          ? 'PingFangSC-Regular'
          : 'NotoSansCJKsc-Regular';
        doc.font(font, process.env.REPORT_PDF_FONT_FAMILY || family);
      } else {
        doc.font(font);
      }

      for (const row of reportRows(data, reportType, params)) {
        if (!row.length) doc.moveDown();
        else doc.fontSize(row.length === 1 ? 12 : 10).text(row.map(text).join('    '));
      }
      doc.end();
    });
  }
}
