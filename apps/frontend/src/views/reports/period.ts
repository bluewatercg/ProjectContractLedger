import dayjs from 'dayjs'
import type { ReportQueryParams } from '@/api/types'

export const presets = ['本月', '本季度', '本年', '去年', '历年'] as const
export type Preset = typeof presets[number]
export type ReportPeriod = {
  dates: [string, string] | null
  groupBy: NonNullable<ReportQueryParams['groupBy']>
}

export function reportRange(preset: Preset, now = new Date()): ReportPeriod['dates'] {
  if (preset === '历年') return null
  const today = dayjs(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(now))
  const year = today.year() - Number(preset === '去年')
  if (preset === '本年' || preset === '去年') return [`${year}-01-01`, `${year}-12-31`]

  const months = preset === '本季度' ? 3 : 1
  const start = today.startOf('month').subtract(today.month() % months, 'month')
  return [start.format('YYYY-MM-DD'), start.add(months - 1, 'month').endOf('month').format('YYYY-MM-DD')]
}

export function reportPeriod(preset: Preset = '本年'): ReportPeriod {
  return {
    dates: reportRange(preset),
    groupBy: preset === '历年' ? 'year' : preset === '本月' ? 'day' : 'month'
  }
}
