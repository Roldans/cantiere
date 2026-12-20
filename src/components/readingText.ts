import type { I18n } from '../i18n/useI18n'
import type { DocChanges, PageRange } from '../reading'

const SHOWN = 5

export const namesText = (names: readonly string[]) => names.slice(0, SHOWN).join(', ') + (names.length > SHOWN ? '…' : '')

export const rangeText = (t: I18n['t'], r: PageRange) => t('read.range', { count: r.to - r.from + 1, name: r.name, from: r.from, to: r.to })

export const pagesOf = (items: readonly PageRange[]) => items.reduce((n, r) => n + r.to - r.from + 1, 0)

/** One sentence per kind of change. */
export function changesText(t: I18n['t'], c: DocChanges | null): string[] {
  if (!c) return []
  return [
    ...(c.added.length > 0 ? [t('read.added', { count: c.added.length, names: namesText(c.added) })] : []),
    ...(c.changed.length > 0 ? [t('read.changed', { count: c.changed.length, names: namesText(c.changed) })] : []),
    ...(c.removed.length > 0 ? [t('read.removed', { count: c.removed.length, names: namesText(c.removed) })] : []),
  ]
}
