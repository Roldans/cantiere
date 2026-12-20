import { DriveAbortError, failureKind, type FailureKind } from './errors'
import { recomputeSchedules } from '../duration'
import type { DriveStats, DurationSettings, Task } from '../model'
import { followReading } from '../reading'
import type { ScanProgress } from './scan'

// Rescans every linked task. A folder shared by several tasks is scanned once. Only a problem of one
// folder (gone, too big, or an incomplete or unreadable list) is isolated to its own tasks; anything that would also stop the next folder (expired
// session, rate limit, network, cancel) ends the whole run and applies nothing.

export interface FolderResult {
  folderId: string
  /** The tasks that were linked to this folder when the run started. */
  taskIds: string[]
  stats?: DriveStats
  error?: FailureKind
}

export interface RescanOutcome {
  results: FolderResult[]
  /** Set when the run stopped early; no result may be applied. */
  stopped: FailureKind | null
}

const ISOLATED = new Set<FailureKind>(['notFound', 'tooBig', 'incomplete', 'other'])

export interface RescanProgress extends ScanProgress {
  /** 1-based position of the folder being scanned. */
  index: number
  total: number
  name: string
}

export async function rescanTasks(
  tasks: readonly Task[],
  scan: (folderId: string, onProgress: (p: ScanProgress) => void) => Promise<DriveStats>,
  opts: { signal?: AbortSignal; onProgress?: (p: RescanProgress) => void } = {},
): Promise<RescanOutcome> {
  const folders = new Map<string, { name: string; taskIds: string[] }>()
  for (const t of tasks) {
    if (!t.driveFolderId) continue
    const entry = folders.get(t.driveFolderId) ?? { name: t.driveFolderName ?? t.name, taskIds: [] }
    entry.taskIds.push(t.id)
    folders.set(t.driveFolderId, entry)
  }
  const results: FolderResult[] = []
  let index = 0
  for (const [folderId, { name, taskIds }] of folders) {
    index++
    try {
      if (opts.signal?.aborted) throw new DriveAbortError()
      const stats = await scan(folderId, (p) => opts.onProgress?.({ ...p, index, total: folders.size, name }))
      results.push({ folderId, taskIds, stats })
    } catch (e) {
      const kind = failureKind(e)
      if (!ISOLATED.has(kind)) return { results: [], stopped: kind }
      results.push({ folderId, taskIds, error: kind })
    }
  }
  return { results, stopped: null }
}

/** Sets driveStats (and the progress that follows from the pages read) only on a task that was in the run AND is still linked to the folder that was scanned. Everything else stays as it is. */
export function applyStats(tasks: Task[], results: readonly FolderResult[]): Task[] {
  const byTask = new Map<string, { folderId: string; stats: DriveStats }>()
  for (const r of results) if (r.stats) for (const id of r.taskIds) byTask.set(id, { folderId: r.folderId, stats: r.stats })
  return tasks.map((t) => {
    const hit = byTask.get(t.id)
    return hit && t.driveFolderId === hit.folderId ? followReading({ ...t, driveStats: hit.stats }) : t
  })
}

/** Ids of the tasks that applyStats updates: in a successful result AND still linked to that folder. */
export function scannedTaskIds(tasks: readonly Task[], results: readonly FolderResult[]): Set<string> {
  const ids = new Set<string>()
  for (const r of results) {
    if (!r.stats) continue
    for (const id of r.taskIds) if (tasks.find((t) => t.id === id)?.driveFolderId === r.folderId) ids.add(id)
  }
  return ids
}

export interface RescanEffect {
  /** The tasks with the new stats and nothing else changed. */
  withStats: Task[]
  /** The same, with dates recalculated for the tasks scanned in this run only. */
  recomputed: Task[]
  /** How many of the scanned tasks would move. */
  changed: number
}

/** What a finished run does to the latest tasks. Tasks that were not scanned in this run keep their dates, stale or not. */
export function rescanEffect(tasks: Task[], results: readonly FolderResult[], settings: DurationSettings): RescanEffect {
  const withStats = applyStats(tasks, results)
  const r = recomputeSchedules(withStats, settings, scannedTaskIds(tasks, results))
  return { withStats, recomputed: r.tasks, changed: r.changed }
}

/** The folders that worked and the names of those that did not, for the note after a run. */
export function summarizeRescan(outcome: RescanOutcome, runTasks: readonly Task[]): { done: number; failedCount: number; failedNames: string[] } {
  const done = outcome.results.filter((r) => r.stats).length
  const failed = outcome.results.filter((r) => r.error)
  const names = failed.map((r) => {
    const t = runTasks.find((x) => x.driveFolderId === r.folderId)
    return t?.driveFolderName ?? t?.name ?? ''
  })
  return { done, failedCount: failed.length, failedNames: [...new Set(names)] }
}
