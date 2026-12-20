import { createContext, useContext } from 'react'
import type { NumberOpts } from './format'
import type { EnglishMessages, Lang, MessageKey } from './index'
import type { ArgsFor } from './types'

export interface I18n {
  lang: Lang
  setLang: (lang: Lang) => void
  t: <K extends MessageKey>(key: K, ...args: ArgsFor<EnglishMessages[K]>) => string
  fmtDate: (iso: string) => string
  /** An ISO timestamp as the user's local day. */
  fmtStamp: (timestamp: string) => string
  fmtWeekday: (iso: string) => string
  fmtMonth: (iso: string) => string
  fmtNumber: (n: number, opts?: NumberOpts) => string
  fmtBytes: (bytes: number) => string
}

export const I18nContext = createContext<I18n | null>(null)

export function useI18n(): I18n {
  const v = useContext(I18nContext)
  if (!v) throw new Error('useI18n needs an I18nProvider')
  return v
}
