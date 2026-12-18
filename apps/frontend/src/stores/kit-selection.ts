import type { Kit } from '../api/kit'

export function selectAccessibleKit(list: Kit[], savedId: string | null, defaultId?: number) {
  const kits = list.filter(k => Number.isSafeInteger(k.id) && k.id > 0 && k.status === 'active')
  const current = kits.find(k => String(k.id) === savedId)
    ?? kits.find(k => k.id === defaultId)
    ?? kits.find(k => k.is_default)
    ?? kits[0] ?? null
  return { kits, current }
}
