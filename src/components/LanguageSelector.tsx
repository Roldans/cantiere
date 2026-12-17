import { LANGS, isLang } from '../i18n'
import { useI18n } from '../i18n/useI18n'

export function LanguageSelector() {
  const { lang, setLang, t } = useI18n()
  return (
    <select className="lang-select" value={lang} aria-label={t('language.label')}
      onChange={(e) => isLang(e.target.value) && setLang(e.target.value)}>
      {LANGS.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}
    </select>
  )
}
