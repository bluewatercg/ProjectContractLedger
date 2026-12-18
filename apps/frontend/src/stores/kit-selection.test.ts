import { describe, it } from 'node:test'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { selectAccessibleKit } from './kit-selection.ts'
import type { Kit } from '../api/kit'

const first: Kit = { id: 1, code: 'A', name: '项目', status: 'active', reconciliation_requires_approval: false }
const second = { ...first, id: 2, is_default: true }
const inactive: Kit = { ...first, id: 3, status: 'inactive' }

describe('active kit selection', () => {
  it('uses a valid saved choice ahead of the default and discards obsolete choices', () => {
    const grants = [first, second, inactive]
    strictEqual(selectAccessibleKit(grants, '1', 2).current, first)
    for (const saved of ['0', '3', '1abc', '99', null]) {
      strictEqual(selectAccessibleKit(grants, saved, 3).current, second)
    }
  })

  it('picks an enabled grant without a default and leaves no context when none remain', () => {
    strictEqual(selectAccessibleKit([inactive, first], null).current, first)
    deepStrictEqual(selectAccessibleKit([inactive, { ...first, id: 0 }], '1', 1), { kits: [], current: null })
  })
})
