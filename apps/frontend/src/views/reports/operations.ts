import type { ReportKind, Row } from '@/api/operations'

const labels = {
  contractNumber: '合同编号', title: '合同名称', customer: '客户', owner: '负责人', category: '业务类别',
  start: '合同开始日', end: '合同到期日', status: '状态', amount: '合同金额', billed: '已开票',
  unbilled: '未开票', received: '已回款', outstanding: '发票待收', overdue: '逾期金额', badDebt: '坏账',
  overpaid: '超收金额', invoiceNumber: '发票号码',
  phase: '期次', plannedDate: '计划开票日', planned: '计划金额', paymentId: '收款编号',
  payer: '实际付款方', method: '收款方式', reference: '流水号', paidDate: '到账日', unallocated: '待分配',
  notDue: '未到期', days1To30: '逾期 1–30 天', days31To60: '逾期 31–60 天', days61To90: '逾期 61–90 天', over90: '逾期 91 天及以上',
  daysLeft: '剩余天数', decision: '续签判断', count: '发票数', oldestDue: '最早应收日'
}

type Field = keyof typeof labels
const details: Field[] = ['title', 'owner', 'category']
const contract: Field[] = ['contractNumber', 'customer']
export const reports: Record<ReportKind, { label: string; date: string; fields: Field[] }> = {
  ledger: {
    label: '合同台账', date: '合同开始日',
    fields: [...contract, 'amount', 'billed', 'unbilled', 'received', 'outstanding', 'overdue', 'badDebt', 'overpaid', 'start', 'end', 'status', ...details]
  },
  aging: {
    label: '应收账龄', date: '开票日',
    fields: ['customer', 'notDue', 'days1To30', 'days31To60', 'days61To90', 'over90', 'outstanding', 'count']
  },
  plans: {
    label: '开票计划', date: '计划开票日',
    fields: [...contract, 'phase', 'plannedDate', 'planned', 'billed', 'unbilled', 'status', ...details]
  },
  receipts: {
    label: '回款流水', date: '到账日',
    fields: ['paymentId', 'paidDate', 'payer', 'reference', 'received', 'customer', 'contractNumber', 'title', 'invoiceNumber', 'unallocated', 'status', 'method']
  },
  renewals: {
    label: '到期续签', date: '合同到期日',
    fields: [...contract, 'end', 'daysLeft', 'decision', 'amount', 'status', ...details]
  },
  followup: {
    label: '催收跟进', date: '开票日',
    fields: ['customer', 'owner', 'count', 'outstanding', 'overdue', 'oldestDue']
  }
}

const money = ['amount', 'billed', 'unbilled', 'received', 'outstanding', 'overdue', 'badDebt', 'overpaid', 'planned', 'unallocated', 'notDue', 'days1To30', 'days31To60', 'days61To90', 'over90'] as const
const links: Partial<Record<Field, [string, string]>> = {
  contractNumber: ['contracts', 'contractId'], invoiceNumber: ['invoices', 'invoiceId'], paymentId: ['payments', 'paymentId']
}

const receiptLabels = { ...labels, customer: '合同客户', status: '对账状态', received: '到账金额' }

export function reportValue(row: Row, key: Field) {
  return key === 'paymentId' && row.paymentId != null ? `PAY-${row.paymentId}` : row[key]
}

export function columnsFor(kind: ReportKind) {
  return reports[kind].fields.map(key => ({
    key, label: (kind === 'receipts' ? receiptLabels : labels)[key], money: (money as readonly string[]).includes(key), link: links[key],
    width: ['customer', 'title', 'payer', 'reference', 'invoiceNumber'].includes(key) ? 210 : links[key] && key !== 'paymentId' ? 178 : (money as readonly string[]).includes(key) ? 150 : 120
  }))
}

const yuan = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function display(value: Row[string], monetary: boolean) {
  if (value == null || value === '') return '—'
  return monetary ? yuan.format(Number(value) / 100) : String(value)
}

function csvCell(value: Row[string]) {
  const text = String(value ?? '')
  const prefix = typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@\-＝＋＠－\t\r\n]/u.test(text) ? "'" : ''
  return `"${prefix}${text.replace(/"/g, '""')}"`
}

export function reportCsv(kind: ReportKind, rows: Row[], scope: string) {
  const columns = columnsFor(kind)
  const header = columns.map(c => csvCell(c.label + (c.money ? '（元）' : ''))).join(',')
  const body = rows.map(row => columns.map(({ key, money }) => {
    const value = reportValue(row, key)
    return money && typeof value === 'number' ? csvCell(display(value, true)) : csvCell(value)
  }).join(','))
  return '\ufeff' + [csvCell(scope), header, ...body].join('\r\n')
}
