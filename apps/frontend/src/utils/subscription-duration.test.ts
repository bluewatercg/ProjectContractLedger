import { describe, it } from 'node:test'
import { strictEqual } from 'node:assert'
import { formatSubscriptionDuration, addSubscriptionPeriod, reminderStart } from './subscription-duration.ts'

describe('formatSubscriptionDuration', () => {
  it('formats a calendar month', () => {
    strictEqual(formatSubscriptionDuration('2026-09-13', '2026-10-13'), '1 个月')
  })

  it('reports missing legacy start dates', () => {
    strictEqual(formatSubscriptionDuration(null, '2026-10-13'), '未设置起始日期')
  })

  it('handles remaining days after full months', () => {
    strictEqual(formatSubscriptionDuration('2026-09-13', '2026-10-18'), '1 个月 5 天')
  })
})

describe('subscription renewal dates', () => {
  it('clamps month ends and leap years and keeps whole calendar days', () => {
    strictEqual(addSubscriptionPeriod('2024-01-31', 1, 'month'), '2024-02-29')
    strictEqual(addSubscriptionPeriod('2024-02-29', 1, 'year'), '2025-02-28')
    strictEqual(addSubscriptionPeriod('2025-12-31', 2, 'day'), '2026-01-02')
    strictEqual(addSubscriptionPeriod('2025-02-29', 1, 'day'), '')
    strictEqual(addSubscriptionPeriod('2025-01-31', 0, 'month'), '')
  })

  it('recomputes the reminder from the edited expiry, including same-day reminders', () => {
    strictEqual(reminderStart('2024-03-01', 1), '2024-02-29')
    strictEqual(reminderStart('2024-03-01', 0), '2024-03-01')
    strictEqual(reminderStart('', 1), null)
  })
})
