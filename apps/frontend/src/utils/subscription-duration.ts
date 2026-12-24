import type { Subscription, SubscriptionRenewalRecord } from '@/api/subscription'

type PeriodUnit = Subscription['renewal_period_unit']
export const DEFAULT_REMIND_DAYS_BEFORE = 45

const toDateParts = (value: string): [number, number, number] => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return [year, month, day]
}

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

const asDay = (date: Date) => date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9999
  ? date.toISOString().slice(0, 10) : ''

export const addSubscriptionPeriod = (expiry: string, value: number, unit: PeriodUnit, anchorDay = 0): string => {
  const date = new Date(expiry)
  if (!expiry || asDay(date) !== expiry || !Number.isSafeInteger(value) || value <= 0) return ''
  const day = date.getUTCDate()
  if (unit === 'day') {
    date.setUTCDate(day + value)
  } else {
    const year = date.getUTCFullYear()
    const month = date.getUTCMonth()
    const clipped = anchorDay > day && day === daysInMonth(year, month + 1)
    const target = month + value * (unit === 'year' ? 12 : 1)
    date.setUTCMonth(target, Math.min(clipped ? anchorDay : day, daysInMonth(year, target + 1)))
  }
  return asDay(date)
}

export const reminderStart = (expiry: string, before = DEFAULT_REMIND_DAYS_BEFORE): string | null => {
  const date = new Date(expiry)
  if (!expiry || asDay(date) !== expiry || !Number.isSafeInteger(before) || before < 0) return null
  date.setUTCDate(date.getUTCDate() - before)
  return asDay(date) || null
}

export function subscriptionExpiry(start: string | null | undefined, value: number, unit: PeriodUnit, previous?: string): string {
  if (!start) return previous ? addSubscriptionPeriod(previous, value, unit) : ''
  const anchor = start.slice(0, 10)
  const from = previous ? addSubscriptionPeriod(previous, 1, 'day') : anchor
  const nextStart = addSubscriptionPeriod(from, value, unit, Number(anchor.slice(-2)))
  return reminderStart(nextStart, 1) || ''
}

type Cycle = Pick<SubscriptionRenewalRecord, 'renewal_period_value' | 'renewal_period_unit'>
type HistoryRecord = Cycle & Pick<SubscriptionRenewalRecord, 'status' | 'previous_expiry_date' | 'new_expiry_date'>

export function renewalHistory<T extends HistoryRecord>(records: readonly T[], sub?: Cycle & Pick<Subscription, 'start_date'> | null) {
  const history: (T & { serviceStart: string; serviceEnd: string; estimated: boolean })[] = []
  const anchor = sub?.start_date?.slice(0, 10)
  let lastEnd: string | undefined
  // 接口按登记时间倒序返回；实际付款日不决定服务期。
  for (let i = records.length - 1; i >= 0; i--) {
    const row = records[i]
    const valid = row.status !== 'voided'
    const previous = row.previous_expiry_date?.slice(0, 10) || (valid ? lastEnd : undefined)
    const from = previous ? addSubscriptionPeriod(previous, 1, 'day') : valid && lastEnd === undefined ? anchor || '' : ''
    const value = row.renewal_period_value ?? sub?.renewal_period_value
    const unit = row.renewal_period_unit ?? sub?.renewal_period_unit
    const serviceEnd = row.new_expiry_date?.slice(0, 10) || (valid && from && value && unit
      ? subscriptionExpiry(anchor, value, unit, previous) : '')
    const serviceStart = serviceEnd && from > serviceEnd && !row.previous_expiry_date ? '' : from
    const estimated = Boolean((serviceStart && !row.previous_expiry_date) || (serviceEnd && !row.new_expiry_date))
    history[i] = { ...row, serviceStart, serviceEnd, estimated }
    if (valid) lastEnd = serviceEnd
  }
  return history
}

export const reminderSummary = (mode?: string, before = DEFAULT_REMIND_DAYS_BEFORE, after = 0) => {
  if (mode === 'none') return '不提醒'
  const timing = before ? `提前 ${before} 天` : '到期当天'
  const extra = after ? ` · 到期次日起再提醒 ${after} 天` : ''
  return `${timing} · ${mode === 'once' ? '仅一次' : '每天'}${extra}`
}

export const formatSubscriptionDuration = (startDate?: string | null, expiryDate?: string | null): string => {
  if (!startDate) return '未设置起始日期'
  if (!expiryDate) return '未设置到期日'

  const [startYear, startMonth, startDay] = toDateParts(startDate)
  const [endYear, endMonth, endDay] = toDateParts(expiryDate)
  const start = Date.UTC(startYear, startMonth - 1, startDay)
  const end = new Date(Date.UTC(endYear, endMonth - 1, endDay + 1))
  const expiry = end.getTime()
  if (start >= expiry) return '日期范围无效'
  const expiryYear = end.getUTCFullYear()
  const expiryMonth = end.getUTCMonth() + 1

  let years = expiryYear - startYear
  let months = expiryMonth - startMonth
  const monthAnchor = (offset: number) => Date.UTC(startYear + years, startMonth - 1 + offset,
    Math.min(startDay, daysInMonth(startYear + years, startMonth + offset)))
  let anchor = monthAnchor(months)
  if (anchor > expiry) {
    months -= 1
    anchor = monthAnchor(months)
  }
  if (months < 0) {
    years -= 1
    months += 12
  }

  const days = Math.round((expiry - anchor) / 86400000)
  const parts: string[] = []
  if (years) parts.push(`${years} 年`)
  if (months) parts.push(`${months} 个月`)
  if (days) parts.push(`${days} 天`)
  return parts.join(' ') || '0 天'
}
