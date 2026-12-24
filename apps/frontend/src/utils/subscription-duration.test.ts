import { describe, it } from 'node:test'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { formatSubscriptionDuration, addSubscriptionPeriod, reminderStart, subscriptionExpiry, renewalHistory } from './subscription-duration.ts'

describe('formatSubscriptionDuration', () => {
  it('formats a calendar month', () => {
    strictEqual(formatSubscriptionDuration('2026-09-13', '2026-10-12'), '1 个月')
    strictEqual(formatSubscriptionDuration('2026-09-13', '2026-09-13'), '1 天')
  })

  it('reports missing legacy start dates', () => {
    strictEqual(formatSubscriptionDuration(null, '2026-10-13'), '未设置起始日期')
  })

  it('handles remaining days after full months', () => {
    strictEqual(formatSubscriptionDuration('2026-09-13', '2026-10-18'), '1 个月 6 天')
    strictEqual(formatSubscriptionDuration('2026-01-31', '2026-03-05'), '1 个月 6 天')
    strictEqual(formatSubscriptionDuration('2024-12-31', '2025-01-01'), '2 天')
  })
})

describe('subscription renewal dates', () => {
  it('includes the last service day and restores the start day after short months', () => {
    strictEqual(subscriptionExpiry('2026-06-23', 1, 'month'), '2026-07-22')
    strictEqual(subscriptionExpiry('2026-06-23', 1, 'month', '2026-07-22'), '2026-08-22')
    strictEqual(subscriptionExpiry('2026-12-29', 5, 'day'), '2027-01-02')
    strictEqual(subscriptionExpiry('2026-11-08', 3, 'month'), '2027-02-07')
    strictEqual(subscriptionExpiry('2024-02-29', 1, 'year'), '2025-02-27')
    strictEqual(subscriptionExpiry('2024-02-29', 1, 'year', '2027-02-27'), '2028-02-28')
    strictEqual(subscriptionExpiry('2026-01-31', 1, 'month', '2026-02-27'), '2026-03-30')
    strictEqual(subscriptionExpiry('2026-01-01', 1, 'month', '2026-02-28'), '2026-03-31')
    strictEqual(subscriptionExpiry(null, 1, 'month', '2026-01-31'), '2026-02-28')
  })

  it('fills gaps in registration order without moving payments, counting voids or overwriting saved dates', () => {
    const sub = { start_date: '2026-04-09', renewal_period_value: 1, renewal_period_unit: 'month' } as const
    const row = { status: 'completed', previous_expiry_date: null, new_expiry_date: null,
      renewal_period_value: null, renewal_period_unit: null } as const
    const records = [
      { ...row, status: 'active', renewal_date: '2026-06-30', renewal_period_value: 2, renewal_period_unit: 'month' },
      { ...row, renewal_date: '2026-05-25', previous_expiry_date: '2026-06-08', new_expiry_date: '2026-07-11' },
      { ...row, renewal_date: '2026-05-01' },
      { ...row, status: 'voided', renewal_date: '2026-04-25' },
      { ...row, renewal_date: '2026-04-07' }
    ] as const
    const history = renewalHistory(records, sub)
    deepStrictEqual(history.map(r => [r.serviceStart, r.serviceEnd, r.estimated]), [
      ['2026-07-12', '2026-09-11', true], ['2026-06-09', '2026-07-11', false],
      ['2026-05-09', '2026-06-08', true], ['', '', false], ['2026-04-09', '2026-05-08', true]
    ])
    strictEqual(history[2].renewal_date, '2026-05-01')
    strictEqual(history[2].new_expiry_date, null)
    strictEqual(renewalHistory(records, { ...sub, start_date: null })[4].serviceEnd, '')
  })

  it('clamps month ends and leap years and keeps whole calendar days', () => {
    strictEqual(addSubscriptionPeriod('2024-01-31', 1, 'month'), '2024-02-29')
    strictEqual(addSubscriptionPeriod('2024-02-29', 1, 'year'), '2025-02-28')
    strictEqual(addSubscriptionPeriod('2025-12-31', 2, 'day'), '2026-01-02')
    strictEqual(addSubscriptionPeriod('2025-02-29', 1, 'day'), '')
    strictEqual(addSubscriptionPeriod('2025-01-31', 0, 'month'), '')
  })

  it('recomputes the reminder from the edited expiry, including same-day reminders', () => {
    strictEqual(reminderStart('2027-12-12'), '2027-10-28')
    strictEqual(reminderStart('2027-12-12', 30), '2027-11-12')
    strictEqual(reminderStart('2024-03-01', 1), '2024-02-29')
    strictEqual(reminderStart('2024-03-01', 0), '2024-03-01')
    strictEqual(reminderStart('', 1), null)
  })
})
