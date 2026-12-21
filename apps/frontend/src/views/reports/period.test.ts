import { it } from 'node:test'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { reportRange } from './period.ts'

it('uses the Shanghai business year, including the UTC New Year boundary', () => {
  const midnight = new Date('2025-12-31T16:00:00Z')
  deepStrictEqual(reportRange('本年', midnight), ['2026-01-01', '2026-12-31'])
  deepStrictEqual(reportRange('去年', midnight), ['2025-01-01', '2025-12-31'])
  deepStrictEqual(reportRange('本季度', midnight), ['2026-01-01', '2026-03-31'])
  deepStrictEqual(reportRange('本月', new Date('2024-02-15T10:00:00Z')), ['2024-02-01', '2024-02-29'])
  strictEqual(reportRange('历年', midnight), null)
})
