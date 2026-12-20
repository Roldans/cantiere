import { useState } from 'react'
import { recomputeSchedules } from '../duration'
import { numberText, parseDecimal } from '../i18n/format'
import { useI18n } from '../i18n/useI18n'
import { MEASURE_LABEL, RATE_LABEL } from './measureLabels'
import {
  isValidRate, MEASURES, type CalendarMode, type DurationSettings, type Measure, type Rounding, type Task,
} from '../model'

interface Props {
  settings: DurationSettings
  tasks: Task[]
  onSave: (settings: DurationSettings, recalculate: boolean) => void
  onClose: () => void
}

export function ProjectSettings({ settings, tasks, onSave, onClose }: Props) {
  const { lang, t } = useI18n()
  const toText = (n: number) => numberText(n, lang)
  const [measure, setMeasure] = useState<Measure>(settings.measure)
  const [rates, setRates] = useState<Record<Measure, string>>({
    size: toText(settings.ratePerDay.size),
    fileCount: toText(settings.ratePerDay.fileCount),
    pages: toText(settings.ratePerDay.pages),
  })
  const [calendar, setCalendar] = useState<CalendarMode>(settings.calendar)
  const [rounding, setRounding] = useState<Rounding>(settings.rounding)
  const [minText, setMinText] = useState(String(settings.minDays))

  const rateOk = (m: Measure) => rates[m].trim() !== '' && isValidRate(parseDecimal(rates[m]))
  const minNum = Number(minText.trim())
  const minOk = minText.trim() !== '' && Number.isInteger(minNum) && minNum >= 1
  const valid = rateOk(measure) && minOk

  const changeMeasure = (next: Measure) => {
    // Never leave an invalid text behind in the measure being hidden.
    setRates((r) => (rateOk(measure) ? r : { ...r, [measure]: toText(settings.ratePerDay[measure]) }))
    setMeasure(next)
  }

  const submit = () => {
    if (!valid) return
    const next: DurationSettings = {
      measure,
      ratePerDay: {
        size: rateOk('size') ? parseDecimal(rates.size) : settings.ratePerDay.size,
        fileCount: rateOk('fileCount') ? parseDecimal(rates.fileCount) : settings.ratePerDay.fileCount,
        pages: rateOk('pages') ? parseDecimal(rates.pages) : settings.ratePerDay.pages,
      },
      calendar,
      rounding,
      minDays: minNum,
    }
    const { changed } = recomputeSchedules(tasks, next)
    const recalc =
      changed > 0 &&
      window.confirm(t('settings.confirmRecalc', { count: changed }))
    onSave(next, recalc)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <h2>{t('settings.title')}</h2>
        <p className="muted">{t('settings.intro')}</p>
        <label>
          {t('settings.measure')}
          <select value={measure} onChange={(e) => changeMeasure(e.target.value as Measure)}>
            {MEASURES.map((m) => <option key={m} value={m}>{t(MEASURE_LABEL[m])}</option>)}
          </select>
        </label>
        {measure === 'pages' && <p className="notice">{t('settings.pagesNote')}</p>}
        <label>
          {t('settings.rate', { perDay: t(RATE_LABEL[measure]) })}
          <input inputMode="decimal" value={rates[measure]} aria-invalid={!rateOk(measure)}
            onChange={(e) => setRates((r) => ({ ...r, [measure]: e.target.value }))} />
        </label>
        {!rateOk(measure) && <p className="error">{t('task.err.rate')}</p>}
        <label>
          {t('settings.calendar')}
          <select value={calendar} onChange={(e) => setCalendar(e.target.value as CalendarMode)}>
            <option value="working">{t('settings.calendar.working')}</option>
            <option value="calendar">{t('settings.calendar.calendar')}</option>
          </select>
        </label>
        <label>
          {t('settings.rounding')}
          <select value={rounding} onChange={(e) => setRounding(e.target.value as Rounding)}>
            <option value="up">{t('settings.rounding.up')}</option>
            <option value="nearest">{t('settings.rounding.nearest')}</option>
            <option value="down">{t('settings.rounding.down')}</option>
          </select>
        </label>
        <label>
          {t('settings.minDays')}
          <input inputMode="numeric" value={minText} aria-invalid={!minOk} onChange={(e) => setMinText(e.target.value)} />
        </label>
        {!minOk && <p className="error">{t('settings.err.min')}</p>}
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="primary" disabled={!valid}>{t('common.save')}</button>
        </div>
      </form>
    </div>
  )
}
