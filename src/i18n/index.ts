import { en } from './messages/en'
import { it } from './messages/it'
import type { Message } from './types'

export type MessageKey = keyof typeof en
export type EnglishMessages = typeof en

interface LangEntry {
  code: string
  /** Shown in the selector, always in the language's own name. */
  label: string
  locale: string
  date: Intl.DateTimeFormatOptions
  messages: Record<MessageKey, Message>
}

// Adding a language: one messages file plus one line here; tsc and the parity test then demand every key.
export const LANGS = [
  { code: 'en', label: 'English', locale: 'en-GB', date: { day: 'numeric', month: 'short', year: 'numeric' }, messages: en },
  { code: 'it', label: 'Italiano', locale: 'it-IT', date: { day: '2-digit', month: '2-digit', year: 'numeric' }, messages: it },
] as const satisfies readonly LangEntry[]

export type Lang = (typeof LANGS)[number]['code']
export const DEFAULT_LANG: Lang = 'en'

export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.code === v)
export const langEntry = (lang: Lang): LangEntry => LANGS.find((l) => l.code === lang) ?? LANGS[0]
