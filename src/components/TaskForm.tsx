import { useState } from 'react'
import { addDays, daysBetween, isIsoDay, isValidRate, type DurationSettings, type Task } from '../model'
import { canBeAutomatic, changeStart, decideSave, formatCalc, isAutomatic, toggleFixedDates, type DateSpan } from '../duration'
import { formatBytes } from '../format'

interface Props {
  task: Task
  others: Task[]
  isNew: boolean
  settings: DurationSettings
  onSave: (task: Task) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export function TaskForm({ task, others, isNew, settings, onSave, onDelete, onClose }: Props) {
  const [draft, setDraft] = useState<Task>(task)
  const set = <K extends keyof Task>(k: K, v: Task[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const [manualDates, setManualDates] = useState<DateSpan | null>(null)
  const [rateText, setRateText] = useState(() => {
    const o = task.rateOverride?.[settings.measure]
    return o === undefined ? '' : String(o).replace('.', ',')
  })
  const rateInvalid = rateText.trim() !== '' && !isValidRate(Number(rateText.trim().replace(',', '.')))
  const unit = settings.measure === 'size' ? 'MB' : 'file'

  const auto = isAutomatic(draft)
  // The dates shown are exactly the dates that Save will store.
  const decision = decideSave(draft, isNew ? null : task, settings)
  const view: Task = decision.task
  const stale = decision.recalculated
  const snapped = auto && isIsoDay(view.start) && view.start !== draft.start
  const calc = draft.driveStats ? formatCalc(draft, settings) : null
  const startBad = !isIsoDay(view.start)
  const endBad = !auto && !isIsoDay(view.end)
  const orderBad = !startBad && isIsoDay(view.end) && view.end < view.start
  const invalid = !view.name.trim() || startBad || endBad || orderBad || rateInvalid

  const setRate = (text: string) => {
    setRateText(text)
    const t = text.trim()
    const n = Number(t.replace(',', '.'))
    setDraft((d) => {
      const o = { ...d.rateOverride }
      if (t === '') delete o[settings.measure]
      else if (isValidRate(n)) o[settings.measure] = n
      else return d
      return { ...d, rateOverride: Object.keys(o).length > 0 ? o : undefined }
    })
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalid) onSave({ ...view, name: view.name.trim(), fixedDates: canBeAutomatic(view) ? view.fixedDates === true : true })
        }}
      >
        <h2>{isNew ? 'Nuova attività' : 'Modifica attività'}</h2>
        <label>
          Nome
          <input autoFocus value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Es. Consolidamento della pellicola pittorica" />
        </label>
        <div className="row2">
          <label>
            Inizio
            <input type="date" value={view.start} required aria-invalid={startBad}
              onChange={(e) => {
                const start = e.target.value
                setDraft((d) => changeStart(d, start))
              }} />
          </label>
          <label>
            Fine
            <input type="date" value={view.end} min={isIsoDay(view.start) ? view.start : undefined} required disabled={auto} aria-invalid={endBad}
              onChange={(e) => set('end', e.target.value)} />
          </label>
        </div>
        {startBad && <p className="error">Inserisci una data di inizio valida.</p>}
        {endBad && <p className="error">Inserisci una data di fine valida.</p>}
        {orderBad && <p className="error">La fine non può essere prima dell’inizio.</p>}
        {auto && <p className="muted">La fine è calcolata dalla cartella di Drive.</p>}
        {auto && stale && (
          <p className="notice">
            Le date attuali restano invariate (inizio {fmt(draft.start)}, fine {fmt(draft.end)}). Con le impostazioni attuali sarebbero {fmt(stale.start)} - {fmt(stale.end)}.{' '}
            <button type="button" className="link"
              onClick={() => setDraft((d) => ({ ...d, start: stale.start, end: stale.end }))}>
              Ricalcola questa attività
            </button>
          </p>
        )}
        {snapped && (
          <p className="notice">
            L’inizio cadeva nel fine settimana: spostato al {fmt(view.start)} (primo giorno lavorativo).
          </p>
        )}
        <label>
          Avanzamento: {draft.progress}%
          <input type="range" min={0} max={100} step={5} value={draft.progress} onChange={(e) => set('progress', Number(e.target.value))} />
        </label>
        {others.length > 0 && (
          <fieldset>
            <legend>Dopo quali attività?</legend>
            <div className="deps">
              {others.map((o) => (
                <label key={o.id} className="check">
                  <input type="checkbox" checked={draft.dependsOn.includes(o.id)}
                    onChange={(e) => set('dependsOn', e.target.checked ? [...draft.dependsOn, o.id] : draft.dependsOn.filter((x) => x !== o.id))} />
                  {o.name}
                </label>
              ))}
            </div>
            {draft.dependsOn.length > 0 && (
              <button type="button" className="link"
                onClick={() => {
                  const last = others.filter((o) => draft.dependsOn.includes(o.id)).map((o) => o.end).sort().at(-1)!
                  const len = isIsoDay(view.start) && isIsoDay(view.end) ? Math.max(0, daysBetween(view.start, view.end)) : 0
                  const start = addDays(last, 1)
                  setDraft((d) => ({ ...d, start, end: addDays(start, len) }))
                }}>
                Sposta subito dopo
              </button>
            )}
          </fieldset>
        )}
        <fieldset>
          <legend>Cartella di Google Drive</legend>
          {draft.driveStats ? (
            <p className="muted">
              {draft.driveFolderName ?? 'Cartella collegata'}: {draft.driveStats.fileCount} file, {formatBytes(draft.driveStats.totalBytes)}
            </p>
          ) : draft.driveFolderId ? (
            <p className="muted">Cartella non ancora analizzata: le date si impostano a mano.</p>
          ) : (
            <p className="muted">Il collegamento con Drive arriva nella prossima versione.</p>
          )}
          {draft.driveFolderId && draft.driveStats && (
            <>
              <label className="check">
                <input type="checkbox" checked={draft.fixedDates === true}
                  onChange={(e) => {
                    const r = toggleFixedDates(draft, view, e.target.checked, manualDates)
                    setDraft(r.draft)
                    setManualDates(r.remembered)
                  }} />
                Date fisse
              </label>
              <label>
                Ritmo per questa attività ({unit} al giorno)
                <input inputMode="decimal" value={rateText} onChange={(e) => setRate(e.target.value)}
                  placeholder={`Predefinito: ${String(settings.ratePerDay[settings.measure]).replace('.', ',')}`}
                  aria-invalid={rateInvalid} />
              </label>
              {rateInvalid && <p className="error">Inserisci un numero maggiore di zero.</p>}
              {calc && <p className="calc">{auto ? calc : `Con date automatiche: ${calc}`}</p>}
            </>
          )}
        </fieldset>
        <label>
          Note
          <textarea rows={3} value={draft.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </label>
        <div className="actions">
          {!isNew && (
            <button type="button" className="danger" onClick={() => confirmDelete(draft, onDelete)}>
              Elimina
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>Annulla</button>
          <button type="submit" className="primary" disabled={invalid}>Salva</button>
        </div>
      </form>
    </div>
  )
}

const fmt = (iso: string) => iso.split('-').reverse().join('/')

function confirmDelete(task: Task, onDelete: (id: string) => void) {
  if (window.confirm(`Eliminare "${task.name}"?`)) onDelete(task.id)
}
