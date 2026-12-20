import { useI18n } from '../i18n/useI18n'
import type { Task } from '../model'
import { documentsOf, readOf, type TaskPlan } from '../reading'
import { namesText, rangeText } from './readingText'

interface Props {
  draft: Task
  /** What the dates would be on saving. */
  end: string
  plan: TaskPlan | null
  /** Text being typed, per document; it may not be a valid number yet. */
  texts: Record<string, string>
  invalid: boolean
  onType: (id: string, text: string) => void
  onMoveEnd: (end: string) => void
}

const DAYS_SHOWN = 10

/** The part of the task form with the pages read of each document and what to read next. */
export function ReadingFields({ draft, end, plan, texts, invalid, onType, onMoveEnd }: Props) {
  const { t, fmtDate, fmtWeekday } = useI18n()
  const docs = documentsOf(draft)
  if (!docs) return draft.driveStats?.pdf ? <p className="notice">{t('read.rescanFolder')}</p> : null
  const readable = docs.filter((d) => d.pages !== null)
  const closed = docs.filter((d) => d.pages === null).map((d) => d.name)
  const more = plan ? Math.max(0, plan.days.length - DAYS_SHOWN) : 0
  return (
    <fieldset>
      <legend>{t('read.legend')}</legend>
      <ul className="reading-docs">
        {readable.map((d) => (
          <li key={d.id}>
            <span className="reading-name">{d.name}</span>
            <input inputMode="numeric" aria-label={t('read.docLabel', { name: d.name })} value={texts[d.id] ?? String(readOf(d, draft.read))}
              onFocus={(e) => e.target.select()} onChange={(e) => onType(d.id, e.target.value)} />
            <span className="muted">{t('read.ofTotal', { total: d.pages! })}</span>
            <button type="button" aria-label={t('read.allLabel', { name: d.name })} onClick={() => onType(d.id, String(d.pages))}>{t('read.all')}</button>
          </li>
        ))}
      </ul>
      {invalid && <p className="error" role="alert">{t('read.err')}</p>}
      {closed.length > 0 && <p className="notice">{t('read.notCounted', { count: closed.length, names: namesText(closed) })}</p>}
      {plan && plan.total > 0 && (
        <div className="reading-plan">
          <h3>{t('read.plan')}</h3>
          {plan.days.length === 0 ? <p className="muted">{t('read.planDone')}</p> : (
            <>
              <p className="muted drive-note">{t('read.planNote')}</p>
              <ol>
                {plan.days.slice(0, DAYS_SHOWN).map((d) => (
                  <li key={d.day}>
                    <strong>{fmtWeekday(d.day)} {fmtDate(d.day)}</strong>
                    {d.items.map((i) => <span key={i.id}>{rangeText(t, i)}</span>)}
                  </li>
                ))}
              </ol>
              {more ? <p className="muted">{t('read.more', { count: more })}</p> : null}
            </>
          )}
          {plan.finish && plan.late && (
            <p className="notice">
              {t('read.lateHere', { finish: fmtDate(plan.finish), end: fmtDate(end) })}{' '}
              <button type="button" className="link" onClick={() => onMoveEnd(plan.finish!)}>{t('read.moveEnd', { finish: fmtDate(plan.finish) })}</button>
            </p>
          )}
        </div>
      )}
    </fieldset>
  )
}
