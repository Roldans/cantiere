import type { DriveStats, Task } from '../model'
import { followReading } from '../reading'
import { throttleAnnounce, type Announced } from './announce'
import type { FailureKind } from './errors'

// The decisions behind the "link a Drive folder" part of the task form, with no React and no Drive in it:
// the current draft plus one event gives the next draft. The component only starts and aborts the real scan.
// A scan result is applied only when it belongs to the run that is still current and the draft is still
// linked to the folder that was scanned; anything else is dropped.

export interface Progress {
  files: number
  bytes: number
  /** PDFs whose pages were counted, once that has started. */
  pdf?: { done: number; total: number }
}

export type ScanState =
  | { phase: 'idle' }
  | { phase: 'running'; run: number; folderId: string; files: number; bytes: number; pdf?: Progress['pdf']; announced: Announced<Progress> }
  | { phase: 'failed'; kind: FailureKind; limit: number }

export interface LinkState {
  draft: Task
  /** "Fixed dates" of the folder that was replaced, so that a failed change does not flip the task to automatic. */
  keepFixed: boolean | undefined
  scan: ScanState
}

export type LinkEvent =
  | { type: 'edit'; update: (d: Task) => Task }
  | { type: 'pick'; run: number; at: number; folder: { id: string; name: string } }
  | { type: 'rescan'; run: number; at: number }
  | { type: 'progress'; run: number; at: number; files: number; bytes: number; pdf?: Progress['pdf'] }
  | { type: 'scanned'; run: number; stats: DriveStats }
  | { type: 'failed'; run: number; kind: FailureKind; limit: number }
  | { type: 'cancel' }
  | { type: 'unlink'; view: Task }

export const initialLinkState = (draft: Task): LinkState => ({ draft, keepFixed: undefined, scan: { phase: 'idle' } })

const running = (run: number, folderId: string, at: number): ScanState => ({
  phase: 'running',
  run,
  folderId,
  files: 0,
  bytes: 0,
  announced: { key: 'scan', value: { files: 0, bytes: 0 }, at },
})

export function linkReducer(state: LinkState, e: LinkEvent): LinkState {
  const { draft, scan } = state
  switch (e.type) {
    case 'edit':
      return { ...state, draft: e.update(draft) }

    case 'pick': {
      if (e.folder.id === draft.driveFolderId) {
        return { ...state, draft: { ...draft, driveFolderName: e.folder.name }, scan: running(e.run, e.folder.id, e.at) }
      }
      let keepFixed = state.keepFixed
      if (!draft.driveFolderId) keepFixed = undefined
      else if (draft.driveStats) keepFixed = draft.fixedDates === true
      // Other documents: what was read of the old ones says nothing about them.
      const { driveStats: _old, read: _read, ...rest } = draft
      return { draft: { ...rest, driveFolderId: e.folder.id, driveFolderName: e.folder.name }, keepFixed, scan: running(e.run, e.folder.id, e.at) }
    }

    case 'rescan':
      if (!draft.driveFolderId) return state
      return { ...state, scan: running(e.run, draft.driveFolderId, e.at) }

    case 'progress': {
      if (scan.phase !== 'running' || scan.run !== e.run) return state
      const now: Progress = { files: e.files, bytes: e.bytes, ...(e.pdf ? { pdf: e.pdf } : {}) }
      return { ...state, scan: { ...scan, ...now, announced: throttleAnnounce(scan.announced, e.pdf ? 'pdf' : 'scan', now, e.at) } }
    }

    case 'scanned': {
      if (scan.phase !== 'running' || scan.run !== e.run) return state
      const next: Task =
        draft.driveFolderId === scan.folderId
          ? followReading({ ...draft, driveStats: e.stats, fixedDates: draft.driveStats ? draft.fixedDates : (state.keepFixed ?? false) })
          : draft
      return { draft: next, keepFixed: undefined, scan: { phase: 'idle' } }
    }

    case 'failed':
      if (scan.phase !== 'running' || scan.run !== e.run) return state
      return { ...state, scan: { phase: 'failed', kind: e.kind, limit: e.limit } }

    case 'cancel':
      return scan.phase === 'running' ? { ...state, scan: { phase: 'failed', kind: 'cancelled', limit: 0 } } : state

    case 'unlink': {
      const { driveFolderId: _id, driveFolderName: _name, driveStats: _stats, read: _read, readToday: _today, ...rest } = draft
      return { draft: { ...rest, start: e.view.start, end: e.view.end, fixedDates: true }, keepFixed: undefined, scan: { phase: 'idle' } }
    }
  }
}
