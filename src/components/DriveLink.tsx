import { useEffect, useRef, useState, type Dispatch } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../auth/useAuth'
import { driveBlock } from '../drive/availability'
import { failureKind, ScanLimitError } from '../drive/errors'
import type { LinkEvent, LinkState, Progress } from '../drive/linkDraft'
import type { DriveService, FolderRef } from '../drive/service'
import type { Task } from '../model'
import { useI18n } from '../i18n/useI18n'
import { DriveFolderPicker } from './DriveFolderPicker'
import { BLOCK_MESSAGE, failureText } from './driveMessages'
import { PageNotes } from './PageNotes'

interface Props {
  drive: DriveService
  state: LinkState
  dispatch: Dispatch<LinkEvent>
  /** What Save would store, dates included. */
  view: Task
  /** The project measures pages, so a scan counts them. */
  pages: boolean
}

// The link-and-scan part of the task form. The decisions live in drive/linkDraft; this component starts and aborts
// the real scan. A scan belongs to the form: closing, saving, deleting, unlinking or choosing another folder aborts it.
export function DriveLink({ drive, state, dispatch, view, pages }: Props) {
  const { t, fmtStamp, fmtBytes } = useI18n()
  const auth = useAuth()
  const block = driveBlock(auth, pages)
  const { draft, scan } = state
  const [picking, setPicking] = useState(false)
  const ctrl = useRef<AbortController | null>(null)
  const runs = useRef(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const linked = Boolean(draft.driveFolderId)
  const running = scan.phase === 'running'

  useEffect(() => () => ctrl.current?.abort(), [])

  const stop = () => {
    ctrl.current?.abort()
    ctrl.current = null
  }

  const startScan = (folderId: string, begin: (run: number, at: number) => LinkEvent) => {
    stop()
    const c = new AbortController()
    ctrl.current = c
    const run = ++runs.current
    dispatch(begin(run, Date.now()))
    drive
      .scan(folderId, {
        pages,
        signal: c.signal,
        onProgress: (p) => {
          if (!c.signal.aborted) dispatch({ type: 'progress', run, at: Date.now(), files: p.files, bytes: p.bytes, pdf: p.pdf })
        },
      })
      .then(
        (stats) => {
          if (!c.signal.aborted) dispatch({ type: 'scanned', run, stats })
        },
        (e) => {
          if (!c.signal.aborted) dispatch({ type: 'failed', run, kind: failureKind(e), limit: e instanceof ScanLimitError ? e.limit : 0 })
        },
      )
  }

  const pick = (folder: FolderRef) => {
    setPicking(false)
    trigger.current?.focus()
    startScan(folder.id, (run, at) => ({ type: 'pick', run, at, folder }))
  }

  const unlink = () => {
    stop()
    dispatch({ type: 'unlink', view })
  }

  const cancelScan = () => {
    stop()
    dispatch({ type: 'cancel' })
  }

  const stats = draft.driveStats
  const progressText = (p: Progress) =>
    p.pdf ? t('drive.pages.progress', { done: p.pdf.done, count: p.pdf.total }) : t('drive.progress', { count: p.files, size: fmtBytes(p.bytes) })
  return (
    <>
      {linked && stats ? (
        <p className="muted">
          {t('task.drive.linked', {
            name: draft.driveFolderName ?? t('task.drive.folderDefault'),
            files: t('drive.files', { count: stats.fileCount }),
            size: fmtBytes(stats.totalBytes),
          })}
          {' · '}
          {t('drive.checkedAt', { date: fmtStamp(stats.checkedAt) })}
        </p>
      ) : linked ? (
        <p className="muted">
          {draft.driveFolderName ?? t('task.drive.folderDefault')}: {t('task.drive.notScanned')}
        </p>
      ) : null}

      {linked && stats && pages && !running && <PageNotes stats={stats} />}
      {running && (
        <div className="scan-progress">
          <span aria-hidden="true">{progressText(scan)}</span>
          <button type="button" onClick={cancelScan}>{t('drive.scanCancel')}</button>
        </div>
      )}
      <p className="sr-only" role="status">
        {running ? progressText(scan.announced.value) : ''}
      </p>
      {scan.phase === 'failed' && <p className="error" role="alert">{failureText(t, scan.kind, scan.limit, Boolean(draft.driveStats))}</p>}

      {block && <p className="notice">{t(BLOCK_MESSAGE[block])}</p>}
      <div className="actions">
        <button type="button" ref={trigger} disabled={block !== null} onClick={() => setPicking(true)}>
          {linked ? t('drive.change') : t('drive.choose')}
        </button>
        {linked && <button type="button" disabled={block !== null || running} onClick={() => startScan(draft.driveFolderId as string, (run, at) => ({ type: 'rescan', run, at }))}>{t('drive.rescan')}</button>}
        {linked && <button type="button" className="link" onClick={unlink}>{t('drive.unlink')}</button>}
        {(block === 'scope' || block === 'files') && (
          <button type="button" className="primary" disabled={auth.busy || auth.gis !== 'ready'} onClick={() => auth.signIn({ consent: true, files: pages })}>{t(pages ? 'drive.grantFiles' : 'drive.grant')}</button>
        )}
      </div>
      <p className="muted drive-note">{t('drive.note')}</p>
      {picking && createPortal(<DriveFolderPicker drive={drive} onPick={pick} onClose={() => { setPicking(false); trigger.current?.focus() }} />, document.body)}
    </>
  )
}
