const toDateParts = (value: string): [number, number, number] => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return [year, month, day]
}

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

const asDay = (date: Date) => date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9999
  ? date.toISOString().slice(0, 10) : ''

export const addSubscriptionPeriod = (expiry: string, value: number, unit: 'day' | 'month' | 'year'): string => {
  const date = new Date(expiry)
  if (!expiry || asDay(date) !== expiry || !Number.isSafeInteger(value) || value <= 0) return ''
  const day = date.getUTCDate()
  if (unit === 'day') {
    date.setUTCDate(day + value)
  } else {
    const month = date.getUTCMonth() + value * (unit === 'year' ? 12 : 1)
    date.setUTCMonth(month, Math.min(day, daysInMonth(date.getUTCFullYear(), month + 1)))
  }
  return asDay(date)
}

export const reminderStart = (expiry: string, before: number): string | null => {
  const date = new Date(expiry)
  if (!expiry || asDay(date) !== expiry || !Number.isSafeInteger(before) || before < 0) return null
  date.setUTCDate(date.getUTCDate() - before)
  return asDay(date) || null
}

export const reminderSummary = (mode?: string, before = 0, after = 0) => {
  if (mode === 'none') return '不提醒'
  const timing = before ? `提前 ${before} 天` : '到期当天'
  const extra = after ? ` · 到期次日起再提醒 ${after} 天` : ''
  return `${timing} · ${mode === 'once' ? '仅一次' : '每天'}${extra}`
}

export const formatSubscriptionDuration = (startDate?: string | null, expiryDate?: string | null): string => {
  if (!startDate) return '未设置起始日期'
  if (!expiryDate) return '未设置到期日'

  const [startYear, startMonth, startDay] = toDateParts(startDate)
  const [expiryYear, expiryMonth, expiryDay] = toDateParts(expiryDate)
  const start = Date.UTC(startYear, startMonth - 1, startDay)
  const expiry = Date.UTC(expiryYear, expiryMonth - 1, expiryDay)
  if (start > expiry) return '日期范围无效'
  if (start === expiry) return '0 天'

  let years = expiryYear - startYear
  let months = expiryMonth - startMonth
  let anchorDay = startDay
  if (anchorDay > daysInMonth(startYear + years, startMonth + months)) {
    anchorDay = daysInMonth(startYear + years, startMonth + months)
  }
  let anchor = Date.UTC(startYear + years, startMonth - 1 + months, anchorDay)
  if (anchor > expiry) {
    months -= 1
    anchorDay = Math.min(startDay, daysInMonth(startYear + years, startMonth - 1 + months))
    anchor = Date.UTC(startYear + years, startMonth - 1 + months, anchorDay)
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
