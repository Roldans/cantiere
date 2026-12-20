import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { Task } from '../model'
import { followReading, markRead, type PageRange, type ReadingEntry, type ReadingPlan } from '../reading'
import { pagesOf, rangeText } from './readingText'

interface Props {
  plan: ReadingPlan
  today: string
  /** Several projects are open to the same reader: say which one each task belongs to. */
  showProject: boolean
  onChange: (projectId: string, taskId: string, update: (t: Task) => Task) => void
  onMoveEnd: (projectId: string, taskId: string, end: string) => void
}

interface Undo {
  entry: ReadingEntry
  after: string
}

const readText = (t: Task) => JSON.stringify([t.read, t.readToday])

/** The pages of today, for all the projects, ready to be ticked off without opening a task. */
export function ReadingToday({ plan, today, showProject, onChange, onMoveEnd }: Props) {
  const { t, fmtDate, fmtWeekday } = useI18n()
  const [undo, setUndo] = useState<Undo | null>(null)
  const rows = plan.entries.map((entry) => ({ entry, plan: plan.byTask.get(entry.key)! }))
  const open = rows.filter((r) => r.plan.days.length > 0)
  const due = open.flatMap((r) => (r.plan.days[0].day === today ? [{ ...r, items: r.plan.days[0].items }] : []))
  const late = open.filter((r) => r.plan.late)
  // Offered only while the task still is as the button left it.
  const last = undo && plan.entries.find((e) => e.key === undo.entry.key)
  const canUndo = undo && last && readText(last.task) === undo.after
  if (open.length === 0 && !canUndo) return null

  const nameOf = (e: ReadingEntry) => (showProject ? `${e.projectName} · ${e.task.name}` : e.task.name)
  const ahead = open.flatMap((r) => r.plan.days.filter((d) => d.day > today))
  const nextDay = ahead.reduce<string | null>((min, d) => (min === null || d.day < min ? d.day : min), null)
  const nextPages = pagesOf(ahead.filter((d) => d.day === nextDay).flatMap((d) => d.items))

  const done = (entry: ReadingEntry, items: PageRange[]) => {
    setUndo({ entry, after: readText(markRead(entry.task, items, today)) })
    onChange(entry.projectId, entry.task.id, (task) => markRead(task, items, today))
  }
  const takeBack = () => {
    if (!undo) return
    const { read, readToday, progress } = undo.entry.task
    onChange(undo.entry.projectId, undo.entry.task.id, (task) => followReading({ ...task, read, readToday, progress }))
    setUndo(null)
  }

  return (
    <section className="reading-today" aria-labelledby="reading-today">
      <h2 id="reading-today">{t('read.today.title')}</h2>
      {due.length > 0 ? (
        <>
          <p className="muted">{t('read.today.pages', { count: pagesOf(due.flatMap((d) => d.items)) })}</p>
          <ul>
            {due.map(({ entry, items }) => (
              <li key={entry.key}>
                <div>
                  <strong>{nameOf(entry)}</strong>
                  {items.map((i) => <span key={i.id}>{rangeText(t, i)}</span>)}
                </div>
                <button type="button" className="primary" aria-label={t('read.doneLabel', { name: nameOf(entry) })} onClick={() => done(entry, items)}>{t('read.done')}</button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>{plan.readToday > 0 ? t('read.today.done', { count: plan.readToday }) : t('read.today.none')}</p>
      )}
      {due.length === 0 && nextDay && <p className="muted">{t('read.today.next', { weekday: fmtWeekday(nextDay), date: fmtDate(nextDay), count: nextPages })}</p>}
      <div role="status">
        {canUndo && (
          <p className="reading-line">
            {t('read.marked', { name: nameOf(undo.entry) })}{' '}
            <button type="button" className="link" onClick={takeBack}>{t('read.undo')}</button>
          </p>
        )}
      </div>
      {late.map(({ entry, plan: p }) => (
        <p key={entry.key} className="reading-line late">
          {t('read.late', { name: nameOf(entry), finish: fmtDate(p.finish!), end: fmtDate(entry.task.end) })}{' '}
          <button type="button" className="link" onClick={() => onMoveEnd(entry.projectId, entry.task.id, p.finish!)}>{t('read.moveEnd', { finish: fmtDate(p.finish!) })}</button>
        </p>
      ))}
    </section>
  )
}
