import { describe, it } from 'node:test'
import { strictEqual } from 'node:assert'
import { formatSubscriptionDuration } from './subscription-duration.ts'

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
