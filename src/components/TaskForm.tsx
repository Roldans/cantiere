import { useReducer, useState } from 'react'
import { addDays, daysBetween, isIsoDay, isValidRate, type DurationSettings, type Task } from '../model'
import { canBeAutomatic, changeStart, decideSave, isAutomatic, toggleFixedDates, type DateSpan } from '../duration'
import { formatCalc } from '../i18n/calc'
import { numberText, parseDecimal } from '../i18n/format'
import { useI18n } from '../i18n/useI18n'
import { docChanges, documentsOf, moveEnd, recordRead, type TaskPlan } from '../reading'
import { initialLinkState, linkReducer } from '../drive/linkDraft'
import type { DriveService } from '../drive/service'
import { RATE_LABEL } from './measureLabels'
import { DriveLink } from './DriveLink'
import { ReadingFields } from './ReadingFields'
import { changesText } from './readingText'

interface Props {
  task: Task
  others: Task[]
  isNew: boolean
  settings: DurationSettings
  drive: DriveService
  today: string
  /** The reading plan of this task as it would be with the draft saved. */
  planWith: (draft: Task) => TaskPlan | null
  onSave: (task: Task) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export function TaskForm({ task, others, isNew, settings, drive, today, planWith, onSave, onDelete, onClose }: Props) {
  const { lang, t, fmtDate } = useI18n()
  const [link, dispatch] = useReducer(linkReducer, task, initialLinkState)
  const draft = link.draft
  const setDraft = (update: Task | ((d: Task) => Task)) => dispatch({ type: 'edit', update: typeof update === 'function' ? update : () => update })
  const scanning = link.scan.phase === 'running'
  const set = <K extends keyof Task>(k: K, v: Task[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const [manualDates, setManualDates] = useState<DateSpan | null>(null)
  const [rateText, setRateText] = useState(() => {
    const o = task.rateOverride?.[settings.measure]
    return o === undefined ? '' : numberText(o, lang)
  })
  const rateInvalid = rateText.trim() !== '' && !isValidRate(parseDecimal(rateText))
  const [readTexts, setReadTexts] = useState<Record<string, string>>({})
  const reads = settings.measure === 'pages'
  const docs = reads ? (documentsOf(draft) ?? []) : []
  const validRead = (text: string, pages: number) => /^\d{1,9}$/.test(text.trim()) && Number(text) <= pages
  const readInvalid = docs.some((d) => d.pages !== null && readTexts[d.id] !== undefined && !validRead(readTexts[d.id], d.pages))
  const typeRead = (id: string, text: string) => {
    setReadTexts((all) => ({ ...all, [id]: text }))
    const pages = docs.find((d) => d.id === id)?.pages
    if (typeof pages === 'number' && validRead(text, pages)) setDraft((d) => recordRead(d, { [id]: Number(text) }, task, today))
  }
  const perDay = t(RATE_LABEL[settings.measure])

  const auto = isAutomatic(draft)
  // The dates shown are exactly the dates that Save will store.
  const decision = decideSave(draft, isNew ? null : task, settings)
  const view: Task = decision.task
  const stale = decision.recalculated
  const snapped = auto && isIsoDay(view.start) && view.start !== draft.start
  const calc = draft.driveStats ? formatCalc(draft, settings, lang) : null
  const startBad = !isIsoDay(view.start)
  const endBad = !auto && !isIsoDay(view.end)
  const orderBad = !startBad && isIsoDay(view.end) && view.end < view.start
  const invalid = !view.name.trim() || startBad || endBad || orderBad || rateInvalid || readInvalid

  const plan = reads ? planWith(view) : null
  const followsReading = plan !== null && plan.total > 0 && draft.read !== undefined
  const changes = changesText(t, draft.driveFolderId === task.driveFolderId ? docChanges(task, draft) : null)

  const setRate = (text: string) => {
    setRateText(text)
    const trimmed = text.trim()
    const n = parseDecimal(trimmed)
    setDraft((d) => {
      const o = { ...d.rateOverride }
      if (trimmed === '') delete o[settings.measure]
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
          if (!invalid && !scanning) onSave({ ...view, name: view.name.trim(), fixedDates: canBeAutomatic(view) ? view.fixedDates === true : true })
        }}
      >
        <h2>{t(isNew ? 'task.new' : 'task.edit')}</h2>
        <label>
          {t('task.name')}
          <input autoFocus value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder={t('task.namePlaceholder')} />
        </label>
        <div className="row2">
          <label>
            {t('task.start')}
            <input type="date" value={view.start} required aria-invalid={startBad}
              onChange={(e) => {
                const start = e.target.value
                setDraft((d) => changeStart(d, start))
              }} />
          </label>
          <label>
            {t('task.end')}
            <input type="date" value={view.end} min={isIsoDay(view.start) ? view.start : undefined} required disabled={auto} aria-invalid={endBad}
              onChange={(e) => set('end', e.target.value)} />
          </label>
        </div>
        {startBad && <p className="error">{t('task.err.start')}</p>}
        {endBad && <p className="error">{t('task.err.end')}</p>}
        {orderBad && <p className="error">{t('task.err.order')}</p>}
        {auto && calc && <p className="muted">{t('task.endFromDrive')}</p>}
        {auto && !calc && <p className="notice">{t('task.pagesMissing')}</p>}
        {auto && stale && (
          <p className="notice">
            {t('task.staleDates', { start: fmtDate(draft.start), end: fmtDate(draft.end), newStart: fmtDate(stale.start), newEnd: fmtDate(stale.end) })}{' '}
            <button type="button" className="link"
              onClick={() => setDraft((d) => ({ ...d, start: stale.start, end: stale.end }))}>
              {t('task.recalcThis')}
            </button>
          </p>
        )}
        {snapped && (
          <p className="notice">
            {t('task.snapped', { start: fmtDate(view.start) })}
          </p>
        )}
        {followsReading ? <p className="muted">{t('read.progress', { percent: draft.progress, read: plan.read, total: plan.total })}</p> : (
          <label>
            {t('task.progress', { percent: draft.progress })}
            <input type="range" min={0} max={100} step={5} value={draft.progress} onChange={(e) => set('progress', Number(e.target.value))} />
          </label>
        )}
        {others.length > 0 && (
          <fieldset>
            <legend>{t('task.after.legend')}</legend>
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
                {t('task.moveAfter')}
              </button>
            )}
          </fieldset>
        )}
        <fieldset>
          <legend>{t('task.drive.legend')}</legend>
          <DriveLink drive={drive} state={link} dispatch={dispatch} view={view} pages={settings.measure === 'pages'} />
          {draft.driveFolderId && draft.driveStats && (
            <>
              <label className="check">
                <input type="checkbox" checked={draft.fixedDates === true}
                  onChange={(e) => {
                    const r = toggleFixedDates(draft, view, e.target.checked, manualDates)
                    setDraft(r.draft)
                    setManualDates(r.remembered)
                  }} />
                {t('task.fixedDates')}
              </label>
              <label>
                {t('task.rate', { perDay })}
                <input inputMode="decimal" value={rateText} onChange={(e) => setRate(e.target.value)}
                  placeholder={t('task.ratePlaceholder', { rate: numberText(settings.ratePerDay[settings.measure], lang) })}
                  aria-invalid={rateInvalid} />
              </label>
              {rateInvalid && <p className="error">{t('task.err.rate')}</p>}
              {calc && <p className="calc">{auto ? calc : t('task.calcAuto', { calc })}</p>}
            </>
          )}
          {changes.map((c) => <p key={c} className="notice">{c}</p>)}
        </fieldset>
        {reads && !scanning && (
          <ReadingFields draft={draft} end={view.end} plan={plan} texts={readTexts} invalid={readInvalid} onType={typeRead}
            onMoveEnd={(end) => {
              setManualDates(null)
              setDraft((d) => moveEnd({ ...d, start: view.start }, end))
            }} />
        )}
        <label>
          {t('task.notes')}
          <textarea rows={3} value={draft.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </label>
        {scanning && <p className="notice" id="save-wait">{t('drive.saveWait')}</p>}
        <div className="actions">
          {!isNew && (
            <button type="button" className="danger" onClick={() => confirmDelete(t('task.confirmDelete', { name: draft.name }), () => onDelete(draft.id))}>
              {t('common.delete')}
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="primary" disabled={invalid || scanning} aria-describedby={scanning ? 'save-wait' : undefined}>{t('common.save')}</button>
        </div>
      </form>
    </div>
  )
}

function confirmDelete(message: string, onDelete: () => void) {
  if (window.confirm(message)) onDelete()
}
