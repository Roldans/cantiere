import { describe, expect, it } from 'vitest'
import { LANGS } from './index'
import { en } from './messages/en'
import type { Message } from './types'

const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const forms = (m: Message): [string, string][] => (typeof m === 'string' ? [['', m]] : Object.entries(m).map(([k, v]) => [k, v as string]))

describe('message tables', () => {
  const keys = Object.keys(en).sort()
  for (const l of LANGS) {
    describe(l.code, () => {
      it('has exactly the English key set', () => {
        expect(Object.keys(l.messages).sort()).toEqual(keys)
      })
      it('keeps the same placeholders per key (and per plural form)', () => {
        for (const k of keys) {
          const a = (en as Record<string, Message>)[k]
          const b = l.messages[k as keyof typeof l.messages]
          expect(typeof b === 'string', k).toBe(typeof a === 'string')
          if (typeof a === 'string') expect(names(b as string), k).toEqual(names(a))
          else for (const f of ['one', 'other'] as const) expect(names((b as Record<string, string>)[f]), `${k}.${f}`).toEqual(names(a[f]))
        }
      })
      it('has non-empty messages, and every plural has "other"', () => {
        for (const k of keys) {
          const m = l.messages[k as keyof typeof l.messages]
          for (const [f, text] of forms(m)) expect(text.trim().length, `${k}.${f}`).toBeGreaterThan(0)
          if (typeof m !== 'string') expect(m.other, k).toBeTruthy()
        }
      })
    })
  }
  it('registry entries are unique, have labels and valid locales', () => {
    const codes = LANGS.map((l) => l.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const l of LANGS) {
      expect(l.label.length).toBeGreaterThan(0)
      expect(Intl.getCanonicalLocales(l.locale)).toHaveLength(1)
    }
    expect(LANGS.map((l) => l.label)).toEqual(['English', 'Italiano'])
  })
  it('plural messages that mention {count} use it in every form', () => {
    for (const [k, m] of Object.entries(en as Record<string, Message>)) {
      if (typeof m === 'string') continue
      const uses = forms(m).map(([, t]) => names(t).includes('count'))
      expect(new Set(uses).size, k).toBe(1)
    }
  })
})
