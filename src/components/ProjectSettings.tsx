import { useState } from 'react'
import { recomputeSchedules } from '../duration'
import {
  isValidRate, MEASURES, type CalendarMode, type DurationSettings, type Measure, type Rounding, type Task,
} from '../model'

interface Props {
  settings: DurationSettings
  tasks: Task[]
  onSave: (settings: DurationSettings, recalculate: boolean) => void
  onClose: () => void
}

const MEASURE_LABEL: Record<Measure, string> = { size: 'Dimensione (MB)', fileCount: 'Numero di file' }
const RATE_LABEL: Record<Measure, string> = { size: 'MB al giorno', fileCount: 'file al giorno' }
const toText = (n: number) => String(n).replace('.', ',')
const parseNum = (t: string) => Number(t.trim().replace(',', '.'))

export function ProjectSettings({ settings, tasks, onSave, onClose }: Props) {
  const [measure, setMeasure] = useState<Measure>(settings.measure)
  const [rates, setRates] = useState<Record<Measure, string>>({
    size: toText(settings.ratePerDay.size),
    fileCount: toText(settings.ratePerDay.fileCount),
  })
  const [calendar, setCalendar] = useState<CalendarMode>(settings.calendar)
  const [rounding, setRounding] = useState<Rounding>(settings.rounding)
  const [minText, setMinText] = useState(String(settings.minDays))

  const rateOk = (m: Measure) => rates[m].trim() !== '' && isValidRate(parseNum(rates[m]))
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
        size: rateOk('size') ? parseNum(rates.size) : settings.ratePerDay.size,
        fileCount: rateOk('fileCount') ? parseNum(rates.fileCount) : settings.ratePerDay.fileCount,
      },
      calendar,
      rounding,
      minDays: minNum,
    }
    const { changed } = recomputeSchedules(tasks, next)
    const recalc =
      changed > 0 &&
      window.confirm(
        `Con le nuove impostazioni cambierebbero le date di ${changed} ${changed === 1 ? 'attività automatica' : 'attività automatiche'}. Ricalcolarle ora?\n\nOK: ricalcola. Annulla: salva le impostazioni senza toccare le date.`,
      )
    onSave(next, recalc)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <h2>Impostazioni del cantiere</h2>
        <p className="muted">Durata delle attività collegate a una cartella di Drive.</p>
        <label>
          Misura
          <select value={measure} onChange={(e) => changeMeasure(e.target.value as Measure)}>
            {MEASURES.map((m) => <option key={m} value={m}>{MEASURE_LABEL[m]}</option>)}
          </select>
        </label>
        <label>
          Ritmo predefinito ({RATE_LABEL[measure]})
          <input inputMode="decimal" value={rates[measure]} aria-invalid={!rateOk(measure)}
            onChange={(e) => setRates((r) => ({ ...r, [measure]: e.target.value }))} />
        </label>
        {!rateOk(measure) && <p className="error">Inserisci un numero maggiore di zero.</p>}
        <label>
          Giorni
          <select value={calendar} onChange={(e) => setCalendar(e.target.value as CalendarMode)}>
            <option value="working">Lavorativi (lun-ven)</option>
            <option value="calendar">Di calendario</option>
          </select>
        </label>
        <label>
          Arrotondamento
          <select value={rounding} onChange={(e) => setRounding(e.target.value as Rounding)}>
            <option value="up">Per eccesso</option>
            <option value="nearest">Al più vicino</option>
            <option value="down">Per difetto</option>
          </select>
        </label>
        <label>
          Durata minima (giorni)
          <input inputMode="numeric" value={minText} aria-invalid={!minOk} onChange={(e) => setMinText(e.target.value)} />
        </label>
        {!minOk && <p className="error">Inserisci un numero intero, almeno 1.</p>}
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>Annulla</button>
          <button type="submit" className="primary" disabled={!valid}>Salva</button>
        </div>
      </form>
    </div>
  )
}
