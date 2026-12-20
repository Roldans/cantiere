import { describe, expect, it } from 'vitest'
import { translate } from '../i18n/translate'
import type { I18n } from '../i18n/useI18n'
import { failureText } from './driveMessages'
import type { FailureKind } from '../drive/errors'

const tr = (lang: 'en' | 'it', key: string, ...args: unknown[]) => (translate as (...a: unknown[]) => string)(lang, key, ...args)
const KINDS: FailureKind[] = ['cancelled', 'auth', 'rate', 'network', 'notFound', 'tooBig', 'scope', 'incomplete', 'other']

describe('failureText', () => {
  for (const lang of ['en', 'it'] as const) {
    const t = ((key: string, ...args: unknown[]) => tr(lang, key, ...args)) as I18n['t']
    it(`${lang}: with data the text says nothing was changed; without data it says the folder is linked, unscanned, dates unchanged`, () => {
      for (const kind of KINDS) {
        const kept = failureText(t, kind, 500, true)
        const bare = failureText(t, kind, 500, false)
        expect(kept, kind).toContain(tr(lang, 'drive.err.kept'))
        expect(kept, kind).not.toContain(tr(lang, 'drive.err.linkedNoData'))
        expect(bare, kind).toContain(tr(lang, 'drive.err.linkedNoData'))
        expect(bare, kind).not.toContain(tr(lang, 'drive.err.kept'))
      }
      expect(failureText(t, 'tooBig', 500, true)).toContain('500')
    })
  }
  it('no reason text claims by itself that nothing changed', () => {
    for (const lang of ['en', 'it'] as const) for (const k of ['cancelled', 'auth', 'rate', 'network', 'notFound', 'scope', 'incomplete', 'other']) {
      expect(tr(lang, `drive.err.${k}`)).not.toMatch(/nothing was changed|non è stato modificato/i)
    }
  })
})
