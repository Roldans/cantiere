import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatBytes, formatDate, formatStamp, formatNumber, monthLabel, weekdayName } from './format'
import type { Lang } from './index'
import { resolveLang, writeLang } from './langStore'
import { translate } from './translate'
import { I18nContext, type I18n } from './useI18n'

export function I18nProvider({ initial, children }: { initial?: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? resolveLang())
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const value = useMemo<I18n>(() => ({
    lang,
    setLang: (next) => {
      writeLang(next)
      setLangState(next)
    },
    t: (key, ...args) => translate(lang, key, ...args),
    fmtDate: (iso) => formatDate(iso, lang),
    fmtStamp: (timestamp) => formatStamp(timestamp, lang),
    fmtWeekday: (iso) => weekdayName(iso, lang),
    fmtMonth: (iso) => monthLabel(iso, lang),
    fmtNumber: (n, opts) => formatNumber(n, lang, opts),
    fmtBytes: (bytes) => formatBytes(bytes, lang),
  }), [lang])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
