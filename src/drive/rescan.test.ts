import { describe, expect, it } from 'vitest'
import { recomputeSchedules } from '../duration'
import { BYTES_PER_MB } from '../duration'
import { DEFAULT_SETTINGS, type DriveStats, type Task } from '../model'
import { movedLaterIds, planShifts } from '../shift'
import { AuthExpiredError, DriveAbortError, DriveHttpError, DriveNetworkError, FolderNotFoundError, IncompleteResultError, MalformedResponseError, ScanLimitError } from './errors'
import { applyStats, rescanEffect, rescanTasks, summarizeRescan } from './rescan'

const stats = (files: number, mb: number): DriveStats => ({ fileCount: files, totalBytes: Math.round(mb * BYTES_PER_MB), checkedAt: '2027-03-01T10:00:00.000Z' })
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, name: id, start: '2027-03-01', end: '2027-03-01', progress: 0, dependsOn: [], fixedDates: true, ...extra })
const linked = (id: string, folder: string, mb: number, extra: Partial<Task> = {}) =>
  task(id, { driveFolderId: folder, driveFolderName: `F-${folder}`, driveStats: stats(10, mb), fixedDates: false, ...extra })

describe('rescanTasks', () => {
  const tasks = [linked('t1', 'folder-one-xx', 20), linked('t2', 'folder-two-xx', 20), task('manual'), linked('t3', 'folder-one-xx', 20)]
  it('scans each folder once, in order, skipping tasks without a link', async () => {
    const calls: string[] = []
    const out = await rescanTasks(tasks, async (id) => (calls.push(id), stats(1, 1)))
    expect(calls).toEqual(['folder-one-xx', 'folder-two-xx'])
    expect(out.stopped).toBeNull()
    expect(out.results.map((r) => [r.folderId, r.taskIds])).toEqual([['folder-one-xx', ['t1', 't3']], ['folder-two-xx', ['t2']]])
  })
  it('isolates a folder that is gone or too big and carries on', async () => {
    const out = await rescanTasks(tasks, async (id) => {
      if (id === 'folder-one-xx') throw new FolderNotFoundError()
      return stats(2, 2)
    })
    expect(out.stopped).toBeNull()
    expect(out.results[0]).toMatchObject({ folderId: 'folder-one-xx', error: 'notFound' })
    expect(out.results[1].stats).toBeDefined()
    const big = await rescanTasks(tasks, async (id) => { if (id === 'folder-two-xx') throw new ScanLimitError(5); return stats(1, 1) })
    expect(big.results[1].error).toBe('tooBig')
  })
  it('isolates an incomplete or unreadable list, which is a problem of that folder only', async () => {
    for (const [error, kind] of [[new IncompleteResultError(), 'incomplete'], [new MalformedResponseError('x'), 'other']] as const) {
      const out = await rescanTasks(tasks, async (id) => { if (id === 'folder-one-xx') throw error; return stats(1, 1) })
      expect(out.stopped).toBeNull()
      expect(out.results[0]).toEqual({ folderId: 'folder-one-xx', taskIds: ['t1', 't3'], error: kind })
      expect(out.results[1].stats).toBeDefined()
    }
  })
  it('a network, rate or permission failure ends the run and applies nothing', async () => {
    for (const [error, kind] of [[new DriveNetworkError(), 'network'], [new DriveHttpError(429, '', 'rate'), 'rate'], [new DriveHttpError(403, '', 'scope'), 'scope']] as const) {
      const out = await rescanTasks(tasks, async (id) => { if (id === 'folder-two-xx') throw error; return stats(1, 1) })
      expect(out).toEqual({ results: [], stopped: kind })
    }
  })
  it('an expired session ends the run and applies nothing', async () => {
    const out = await rescanTasks(tasks, async (id) => {
      if (id === 'folder-two-xx') throw new AuthExpiredError()
      return stats(1, 1)
    })
    expect(out).toEqual({ results: [], stopped: 'auth' })
  })
  it('cancelling ends the run, even between folders, and applies nothing', async () => {
    const c = new AbortController()
    const calls: string[] = []
    const out = await rescanTasks(tasks, async (id) => { calls.push(id); c.abort(); return stats(1, 1) }, { signal: c.signal })
    expect(out).toEqual({ results: [], stopped: 'cancelled' })
    expect(calls).toEqual(['folder-one-xx'])
    const thrown = await rescanTasks(tasks, async () => { throw new DriveAbortError() })
    expect(thrown.stopped).toBe('cancelled')
  })
  it('reports progress with the position and name', async () => {
    const seen: string[] = []
    await rescanTasks(tasks, async (_id, onProgress) => (onProgress({ files: 3, bytes: 9, foldersPending: 0 }), stats(1, 1)), { onProgress: (p) => seen.push(`${p.index}/${p.total} ${p.name} ${p.files}`) })
    expect(seen).toEqual(['1/2 F-folder-one-xx 3', '2/2 F-folder-two-xx 3'])
  })
})

describe('applyStats', () => {
  const results = [{ folderId: 'folder-one-xx', taskIds: ['t1'], stats: stats(99, 99) }, { folderId: 'folder-two-xx', taskIds: ['t2'], error: 'notFound' as const }]
  it('changes driveStats only, only on the tasks of a folder that succeeded', () => {
    const before = [linked('t1', 'folder-one-xx', 20), linked('t2', 'folder-two-xx', 20), task('manual')]
    const after = applyStats(before, results)
    expect(after[0]).toEqual({ ...before[0], driveStats: stats(99, 99) })
    expect(after[1]).toBe(before[1])
    expect(after[2]).toBe(before[2])
  })
  it('does not land on a task that was relinked, unlinked or added since the run started', () => {
    const edited = [linked('t1', 'another-folder-x', 20), task('t1b'), linked('t9', 'folder-one-xx', 20)]
    expect(applyStats(edited, results)).toEqual(edited)
    expect(applyStats([task('t1')], results)[0].driveStats).toBeUndefined()
  })
})

describe('what a rescan does to the schedule (real duration and shift rules)', () => {
  const settings = DEFAULT_SETTINGS // 20 MB per working day, round up, minimum 1
  const a = linked('a', 'folder-one-xx', 20, { start: '2027-03-01', end: '2027-03-01' }) // 1 day
  const b = task('b', { start: '2027-03-02', end: '2027-03-02', dependsOn: ['a'] })
  const done = linked('done', 'folder-two-xx', 20, { start: '2027-03-01', end: '2027-03-01', progress: 100 })
  const pinned = linked('pinned', 'folder-three-x', 20, { start: '2027-03-01', end: '2027-03-01', fixedDates: true })

  it('new stats alone move no date', () => {
    const grown = applyStats([a, b, done, pinned], [
      { folderId: 'folder-one-xx', taskIds: ['a'], stats: stats(5, 100) },
      { folderId: 'folder-two-xx', taskIds: ['done'], stats: stats(5, 100) },
      { folderId: 'folder-three-x', taskIds: ['pinned'], stats: stats(5, 100) },
    ])
    expect(grown.map((t) => [t.start, t.end])).toEqual([[a.start, a.end], [b.start, b.end], [done.start, done.end], [pinned.start, pinned.end]])
  })
  it('recalculating changes only automatic, unfinished tasks, and the shift plan moves the dependent task', () => {
    const grown = applyStats([a, b, done, pinned], [
      { folderId: 'folder-one-xx', taskIds: ['a'], stats: stats(5, 100) },
      { folderId: 'folder-two-xx', taskIds: ['done'], stats: stats(5, 100) },
      { folderId: 'folder-three-x', taskIds: ['pinned'], stats: stats(5, 100) },
    ])
    const re = recomputeSchedules(grown, settings)
    expect(re.changed).toBe(1)
    expect(re.tasks.find((t) => t.id === 'a')).toMatchObject({ start: '2027-03-01', end: '2027-03-05' })
    expect(re.tasks.find((t) => t.id === 'done')).toEqual(grown.find((t) => t.id === 'done'))
    expect(re.tasks.find((t) => t.id === 'pinned')).toEqual(grown.find((t) => t.id === 'pinned'))
    const seeds = movedLaterIds(grown, re.tasks)
    expect(seeds).toEqual(['a'])
    const plan = planShifts(re.tasks, seeds, settings)
    expect(plan.moves.map((m) => m.id)).toEqual(['b'])
  })
  it('an empty folder follows the minimum duration, with no NaN', () => {
    const empty = { ...a, driveStats: { fileCount: 0, totalBytes: 0, checkedAt: 'x' } }
    for (const measure of ['size', 'fileCount'] as const) {
      const re = recomputeSchedules([{ ...empty, start: '2027-03-01', end: '2027-03-09' }], { ...settings, measure, minDays: 2 })
      expect(re.tasks[0]).toMatchObject({ start: '2027-03-01', end: '2027-03-02' })
    }
  })
})

describe('rescanEffect and summarizeRescan (what finishing "rescan all" does)', () => {
  const settings = DEFAULT_SETTINGS
  const ok = (folderId: string, taskIds: string[], mb: number) => ({ folderId, taskIds, stats: stats(5, mb) })
  const a = linked('a', 'folder-one-xx', 20, { start: '2027-03-01', end: '2027-03-01' })
  const staleOther = linked('stale', 'folder-two-xx', 100, { start: '2027-03-01', end: '2027-03-01' }) // would be 5 days under today's rate
  const done = linked('done', 'folder-three-x', 20, { start: '2027-03-01', end: '2027-03-01', progress: 100 })
  const pinned = linked('pinned', 'folder-four-xx', 20, { start: '2027-03-01', end: '2027-03-01', fixedDates: true })
  const manual = task('manual')
  const all = [a, staleOther, done, pinned, manual]

  it('apply: stats land on the scanned tasks; dates move only for scanned automatic unfinished tasks', () => {
    const results = [ok('folder-one-xx', ['a'], 100), ok('folder-three-x', ['done'], 100), ok('folder-four-xx', ['pinned'], 100)]
    const e = rescanEffect(all, results, settings)
    expect(e.changed).toBe(1)
    expect(e.withStats.map((t) => [t.start, t.end])).toEqual(all.map((t) => [t.start, t.end]))
    expect(e.recomputed.find((t) => t.id === 'a')).toMatchObject({ start: '2027-03-01', end: '2027-03-05', driveStats: stats(5, 100) })
    for (const id of ['done', 'pinned', 'manual']) expect(e.recomputed.find((t) => t.id === id)).toEqual(e.withStats.find((t) => t.id === id))
  })
  it('a task that was stale for another reason keeps its dates when its folder was not scanned in this run', () => {
    const e = rescanEffect(all, [ok('folder-one-xx', ['a'], 100)], settings)
    expect(e.changed).toBe(1)
    expect(e.recomputed.find((t) => t.id === 'stale')).toBe(all.find((t) => t.id === 'stale'))
    const failedFolder = rescanEffect(all, [ok('folder-one-xx', ['a'], 100), { folderId: 'folder-two-xx', taskIds: ['stale'], error: 'notFound' as const }], settings)
    expect(failedFolder.changed).toBe(1)
    expect(failedFolder.recomputed.find((t) => t.id === 'stale')).toBe(all.find((t) => t.id === 'stale'))
  })
  it('a task relinked since the run started is neither updated nor recalculated', () => {
    const relinked = { ...a, driveFolderId: 'someplace-else' }
    const e = rescanEffect([relinked], [ok('folder-one-xx', ['a'], 100)], settings)
    expect(e.changed).toBe(0)
    expect(e.recomputed).toEqual([relinked])
  })
  it('confirm vs keep: the count is what is asked, and declining leaves the stats-only tasks', () => {
    const e = rescanEffect(all, [ok('folder-one-xx', ['a'], 100), ok('folder-two-xx', ['stale'], 100)], settings)
    expect(e.changed).toBe(2)
    expect(e.withStats.find((t) => t.id === 'a')).toMatchObject({ end: '2027-03-01', driveStats: stats(5, 100) })
    expect(e.recomputed.find((t) => t.id === 'a')).toMatchObject({ end: '2027-03-05' })
    expect(e.recomputed.find((t) => t.id === 'stale')).toMatchObject({ end: '2027-03-05' })
    expect(e.withStats.find((t) => t.id === 'stale')).toMatchObject({ end: '2027-03-01' })
  })
  it('a run that was cancelled or stopped has no results, so it changes nothing', () => {
    const e = rescanEffect(all, [], settings)
    expect(e.changed).toBe(0)
    expect(e.withStats).toEqual(all)
    expect(e.recomputed).toEqual(all)
  })
  it('an empty folder is applied with zero files and the minimum duration', () => {
    const empty = { folderId: 'folder-one-xx', taskIds: ['a'], stats: { fileCount: 0, totalBytes: 0, checkedAt: '2027-03-02T10:00:00.000Z' } }
    const e = rescanEffect([{ ...a, end: '2027-03-09' }], [empty], settings)
    expect(e.withStats[0].driveStats).toEqual(empty.stats)
    expect(e.recomputed[0]).toMatchObject({ start: '2027-03-01', end: '2027-03-01' })
    expect(e.changed).toBe(1)
  })
  it('summary counts folders and names the failures once, using the folder name, else the task name', () => {
    const t1 = linked('t1', 'folder-one-xx', 1)
    const t2 = linked('t2', 'folder-two-xx', 1, { driveFolderName: undefined, name: 'Wall' })
    const outcome = { stopped: null, results: [ok('folder-one-xx', ['t1'], 1), { folderId: 'folder-two-xx', taskIds: ['t2'], error: 'tooBig' as const }] }
    expect(summarizeRescan(outcome, [t1, t2])).toEqual({ done: 1, failedCount: 1, failedNames: ['Wall'] })
  })
})
