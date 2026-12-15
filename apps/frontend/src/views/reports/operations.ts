import type { ReportKind, Row } from '@/api/operations'

const labels = {
  contractNumber: '合同编号', title: '合同名称', customer: '客户', owner: '负责人', category: '业务类别',
  start: '合同开始日', end: '合同到期日', status: '状态', amount: '合同金额', billed: '已开票',
  unbilled: '未开票', received: '已回款', outstanding: '应收余额', overdue: '逾期金额', badDebt: '坏账',
  overpaid: '超收金额', invoiceNumber: '发票号码', issue: '开票日', due: '应收日', daysLate: '逾期天数',
  bucket: '账龄区间', phase: '期次', plannedDate: '计划开票日', planned: '计划金额', paymentId: '回款 ID',
  payer: '付款方', method: '回款方式', reference: '流水号', paidDate: '回款日', bankGroup: '银行流水组',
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
    fields: ['invoiceNumber', ...contract, 'outstanding', 'bucket', 'daysLate', 'due', 'issue', 'billed', 'received', 'badDebt', ...details]
  },
  plans: {
    label: '开票计划', date: '计划开票日',
    fields: [...contract, 'phase', 'plannedDate', 'planned', 'billed', 'unbilled', 'status', ...details]
  },
  receipts: {
    label: '回款流水', date: '回款日',
    fields: ['paymentId', 'received', 'paidDate', 'payer', 'reference', 'method', 'invoiceNumber', ...contract, ...details, 'bankGroup']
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

const money = new Set(['amount', 'billed', 'unbilled', 'received', 'outstanding', 'overdue', 'badDebt', 'overpaid', 'planned'])
const links: Partial<Record<Field, [string, string]>> = {
  contractNumber: ['contracts', 'contractId'], invoiceNumber: ['invoices', 'invoiceId'], paymentId: ['payments', 'paymentId']
}

export function columnsFor(kind: ReportKind) {
  return reports[kind].fields.map(key => ({
    key, label: labels[key], money: money.has(key), link: links[key],
    width: ['customer', 'title', 'payer', 'reference', 'bankGroup'].includes(key) ? 210 : links[key] && key !== 'paymentId' ? 178 : money.has(key) ? 150 : 120
  }))
}

const yuan = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function display(value: Row[string], monetary: boolean) {
  if (value == null || value === '') return '—'
  return monetary ? yuan.format(Number(value) / 100) : String(value)
}

export function groupReceipts(rows: Row[]) {
  const groups = new Map<Row[string], Row[]>()
  const result: Row[][] = []
  for (const row of rows) {
    const key = row.bankGroup
    const group = groups.get(key)
    if (group) group.push(row)
    else {
      const entries = [row]
      result.push(entries)
      if (key != null && key !== '') groups.set(key, entries)
    }
  }
  return result
}

function csvCell(value: Row[string]) {
  const text = String(value ?? '')
  const prefix = typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@\-＝＋＠－\t\r\n]/u.test(text) ? "'" : ''
  return `"${prefix}${text.replace(/"/g, '""')}"`
}

export function reportCsv(kind: ReportKind, rows: Row[]) {
  const columns = columnsFor(kind)
  const header = columns.map(c => csvCell(c.label + (c.money ? '（元）' : ''))).join(',')
  const body = rows.map(row => columns.map(({ key, money }) => {
    const value = row[key]
    return money && typeof value === 'number' ? (value / 100).toFixed(2) : csvCell(value)
  }).join(','))
  return '\ufeff' + [header, ...body].join('\r\n')
}
