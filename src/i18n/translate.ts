import { en } from './messages/en'
import { langEntry, type Lang, type MessageKey } from './index'
import { formatNumber } from './format'
import type { ArgsFor, Message, ParamValue } from './types'

// Pure, no React. An unknown key or a missing parameter throws in tests and degrades to the key in production.

function fail(what: string, key: string): string {
  if (import.meta.env.PROD) return key
  throw new Error(`i18n: ${what} (${key})`)
}

export function translate<K extends MessageKey>(lang: Lang, key: K, ...args: ArgsFor<(typeof en)[K]>): string {
  const entry = langEntry(lang)
  const message: Message | undefined = entry.messages[key]
  if (message === undefined) return fail('unknown key', key)
  const params = (args[0] ?? {}) as Record<string, ParamValue>
  let text: string
  if (typeof message === 'string') text = message
  else {
    const count = params.count
    if (typeof count !== 'number') return fail('plural without a numeric count', key)
    text = message[new Intl.PluralRules(entry.locale).select(count) as keyof typeof message] ?? message.other
  }
  let missing = ''
  const out = text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = params[name]
    if (v === undefined) {
      missing = name
      return ''
    }
    return typeof v === 'number' ? formatNumber(v, lang) : v
  })
  return missing ? fail(`missing parameter "${missing}"`, key) : out
}
