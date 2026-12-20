import { useEffect, useRef, useState } from 'react'
import { throttleAnnounce, type Announced } from '../drive/announce'
import { rescanTasks, type RescanOutcome, type RescanProgress } from '../drive/rescan'
import type { DriveService } from '../drive/service'
import type { Task } from '../model'
import { useI18n } from '../i18n/useI18n'

interface Props {
  drive: DriveService
  /** The linked tasks as they were when the run started. */
  tasks: Task[]
  /** Count the pages of the PDFs too. */
  pages: boolean
  onFinish: (outcome: RescanOutcome) => void
}

const FOCUSABLE = 'button:not([disabled])'

// Blocks the screen while every linked folder is scanned, so nothing else can be edited meanwhile.
// Cancel (or Escape) stops the run and applies nothing.
export function RescanAllSheet({ drive, tasks, pages, onFinish }: Props) {
  const { t, fmtBytes } = useI18n()
  const [shown, setShown] = useState<{ progress: RescanProgress | null; announced: Announced<RescanProgress> | null }>({ progress: null, announced: null })
  const { progress, announced } = shown
  const ctrl = useRef<AbortController | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const finish = useRef(onFinish)
  useEffect(() => {
    finish.current = onFinish
  })

  useEffect(() => {
    const c = new AbortController()
    ctrl.current = c
    void rescanTasks(tasks, (id, onProgress) => drive.scan(id, { pages, signal: c.signal, onProgress }), {
      signal: c.signal,
      onProgress: (p) => {
        const now = Date.now()
        setShown((prev) => ({ progress: p, announced: throttleAnnounce(prev.announced, `${p.index}${p.pdf ? ':pdf' : ''}`, p, now) }))
      },
    }).then((outcome) => {
      if (!c.signal.aborted) finish.current(outcome)
    })
    return () => c.abort()
  }, [drive, tasks, pages])

  const amount = (p: RescanProgress) =>
    p.pdf ? t('drive.pages.progress', { done: p.pdf.done, count: p.pdf.total }) : t('drive.all.files', { count: p.files, size: fmtBytes(p.bytes) })
  const cancel = () => {
    ctrl.current?.abort()
    finish.current({ results: [], stopped: 'cancelled' })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        ctrl.current?.abort()
        finish.current({ results: [], stopped: 'cancelled' })
      } else if (e.key === 'Tab' && dialog.current) {
        e.preventDefault()
        dialog.current.querySelector<HTMLElement>(FOCUSABLE)?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <div className="sheet-backdrop">
      <div className="sheet" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="rescan-title">
        <h2 id="rescan-title">{t('drive.all.title')}</h2>
        <div aria-hidden="true">
          {!progress && <p className="muted">{t('drive.pick.loading')}</p>}
          {progress && (
            <>
              <p>{t('drive.all.progress', { index: progress.index, total: progress.total, name: progress.name })}</p>
              <p className="muted">{amount(progress)}</p>
            </>
          )}
        </div>
        <p className="sr-only" role="status">
          {announced
            ? `${t('drive.all.progress', { index: announced.value.index, total: announced.value.total, name: announced.value.name })}. ${amount(announced.value)}`
            : t('drive.pick.loading')}
        </p>
        <div className="actions">
          <span className="spacer" />
          <button type="button" autoFocus onClick={cancel}>{t('drive.scanCancel')}</button>
        </div>
      </div>
    </div>
  )
}
