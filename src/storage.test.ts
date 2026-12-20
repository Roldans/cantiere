import { afterEach, describe, expect, it, vi } from 'vitest'
import { BACKUP_KEY, localStore, normalizeProjects } from './storage'
import { recomputeSchedules } from './duration'
import { DEFAULT_SETTINGS, type Project } from './model'

const legacy = () => [{
  id: 'p', name: 'Vecchio', updatedAt: '2026-01-01T00:00:00.000Z',
  tasks: [
    { id: 'l', name: 'collegata', start: '2027-01-09', end: '2027-01-20', progress: 50, dependsOn: [],
      driveFolderId: 'f', driveStats: { fileCount: 3, totalBytes: 100, checkedAt: '' } },
    { id: 'u', name: 'libera', start: '2027-01-04', end: '2027-01-05', progress: 0, dependsOn: ['l'] },
  ],
}]

describe('the reading plan in storage', () => {
  const load = (task: object, pdf: object = {}) => {
    const raw = [{ id: 'p', name: 'n', settings: { measure: 'pages' }, tasks: [{ id: 't', name: 't', start: '2027-01-04', end: '2027-01-05', progress: 0, dependsOn: [], fixedDates: false, driveFolderId: 'f',
      driveStats: { fileCount: 2, totalBytes: 1, checkedAt: '', pdf: { pages: 5, files: 2, unreadable: 1, ...pdf } }, ...task }] }]
    return normalizeProjects(raw)[0].tasks[0]
  }
  it('keeps documents, pages read and what was read today', () => {
    const docs = [{ id: 'a', name: 'a.pdf', pages: 5, md5: 'x' }, { id: 'b', name: 'b.pdf', pages: null }]
    const task = load({ read: { a: 3 }, readToday: { day: '2027-01-04', pages: 3 } }, { docs })
    expect(task.driveStats?.pdf?.docs).toEqual(docs)
    expect(task).toMatchObject({ read: { a: 3 }, readToday: { day: '2027-01-04', pages: 3 } })
  })
  it('drops only the damaged part', () => {
    for (const docs of ['x', [null], [{ id: 'a', name: 'a', pages: -1 }], [{ id: 'a', name: 'a', pages: 1 }, { id: 'a', name: 'b', pages: 1 }]]) {
      expect(load({}, { docs }).driveStats?.pdf).toEqual({ pages: 5, files: 2, unreadable: 1 })
    }
    expect(load({ read: { a: 3, b: -1, c: 'x' } }).read).toEqual({ a: 3 })
    expect(load({ read: 5, readToday: { day: 'nope', pages: 1 } })).not.toHaveProperty('read')
    expect(load({ readToday: { day: 'nope', pages: 1 } })).not.toHaveProperty('readToday')
  })
})

describe('normalizeProjects', () => {
  it('pins legacy linked tasks to fixed dates without touching dates', () => {
    const [p] = normalizeProjects(legacy())
    expect(p.tasks[0].fixedDates).toBe(true)
    expect(p.tasks[0].start).toBe('2027-01-09')
    expect(p.tasks[0].end).toBe('2027-01-20')
    expect(p.tasks[1].fixedDates).toBe(true)
    expect(recomputeSchedules(p.tasks, DEFAULT_SETTINGS).changed).toBe(0)
  })
  it('tolerates garbage', () => {
    for (const raw of [null, undefined, 5, 'x', {}, [null, 3, 'a', []], [{ tasks: 'no' }], [{ tasks: [null, { start: 'nope' }, { start: '2027-02-30' }] }]]) {
      expect(() => normalizeProjects(raw)).not.toThrow()
    }
    expect(normalizeProjects('x')).toEqual([])
    const [p] = normalizeProjects([{ tasks: [null, { start: 'nope' }, { start: '2027-01-04', progress: 900, dependsOn: [1, 'a'] }] }])
    expect(p.name).toBe('Cantiere')
    expect(p.tasks).toHaveLength(1)
    expect(p.tasks[0].end).toBe('2027-01-04')
    expect(p.tasks[0].progress).toBe(100)
    expect(p.tasks[0].dependsOn).toEqual(['1', 'a'])
  })
  it('sanitises settings and rate overrides', () => {
    const [p] = normalizeProjects([{ id: 'p', name: 'n', settings: { measure: 'x', minDays: 3 },
      tasks: [{ id: 't', start: '2027-01-04', end: '2027-01-05', rateOverride: { size: -1, fileCount: 4 } }] }])
    expect(p.settings?.measure).toBe('size')
    expect(p.settings?.minDays).toBe(3)
    expect(p.tasks[0].rateOverride).toEqual({ fileCount: 4 })
  })
  it('keeps an automatic task automatic across a save/load round trip', () => {
    const project: Project = { id: 'p', name: 'n', updatedAt: '', tasks: [
      { id: 't', name: 't', start: '2027-01-04', end: '2027-01-14', progress: 0, dependsOn: [], driveFolderId: 'f',
        driveStats: { fileCount: 1, totalBytes: 180 * 1_048_576, checkedAt: '' }, fixedDates: false },
    ] }
    const [back] = normalizeProjects(JSON.parse(JSON.stringify([project])))
    expect(back.tasks[0].fixedDates).toBe(false)
    expect(back.tasks[0].end).toBe('2027-01-14')
  })
})

function stubStorage(initial: Record<string, string> = {}, opts: { throwSet?: boolean; throwGet?: boolean } = {}) {
  const data = new Map(Object.entries(initial))
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => { if (opts.throwGet) throw new Error('denied'); return data.has(k) ? data.get(k)! : null },
    setItem: (k: string, v: string) => { if (opts.throwSet) throw new Error('quota'); data.set(k, v) },
    removeItem: (k: string) => void data.delete(k),
  })
  return data
}
const KEY = 'cantiere.projects.v1'
afterEach(() => vi.unstubAllGlobals())

describe('manual dates stay fixed', () => {
  it('pins unlinked and linked-but-unscanned tasks, keeps scanned automatic ones', () => {
    const [p] = normalizeProjects([{ id: 'p', tasks: [
      { id: 'a', start: '2027-01-04', end: '2027-01-05', fixedDates: false },
      { id: 'b', start: '2027-01-04', end: '2027-01-05', fixedDates: false, driveFolderId: 'f' },
      { id: 'c', start: '2027-01-04', end: '2027-01-05', fixedDates: false, driveFolderId: 'f', driveStats: { fileCount: 1, totalBytes: 1, checkedAt: 'x' } },
    ] }])
    expect(p.tasks.map((t) => t.fixedDates)).toEqual([true, true, false])
  })
})

describe('unknown fields and ids', () => {
  it('keeps unknown fields on projects and tasks', () => {
    const [p] = normalizeProjects([{ id: 'p', color: 'red', tasks: [{ id: 't', start: '2027-01-04', end: '2027-01-04', tag: { a: 1 } }] }])
    expect((p as unknown as Record<string, unknown>).color).toBe('red')
    expect((p.tasks[0] as unknown as Record<string, unknown>).tag).toEqual({ a: 1 })
  })
  it('keeps numeric ids and their dependencies, and de-duplicates ids', () => {
    const [p] = normalizeProjects([{ id: 1, tasks: [
      { id: 7, start: '2027-01-04', end: '2027-01-04' },
      { id: 8, start: '2027-01-04', end: '2027-01-04', dependsOn: [7] },
      { id: 8, start: '2027-01-05', end: '2027-01-05' },
    ] }])
    expect(p.id).toBe('1')
    expect(p.tasks[1].dependsOn).toEqual(['7'])
    expect(new Set(p.tasks.map((t) => t.id)).size).toBe(3)
  })
})

describe('backup of damaged data', () => {
  const good = JSON.stringify(normalizeProjects(legacy()))
  it('does not back up clean or legacy data', async () => {
    const d = stubStorage({ [KEY]: JSON.stringify(legacy()) })
    await localStore.load()
    expect(d.has(BACKUP_KEY)).toBe(false)
    const e = stubStorage({ [KEY]: good })
    await localStore.load()
    expect(e.has(BACKUP_KEY)).toBe(false)
  })
  it('backs up the raw string when a task would be dropped, and never overwrites it', async () => {
    const raw = JSON.stringify([{ id: 'p', tasks: [{ id: 'ok', start: '2027-01-04', end: '2027-01-04' }, { id: 'bad', start: 'nope' }] }])
    const d = stubStorage({ [KEY]: raw })
    const ps = await localStore.load()
    expect(ps[0].tasks).toHaveLength(1)
    expect(d.get(BACKUP_KEY)).toBe(raw)
    await localStore.save(ps)
    d.set(KEY, JSON.stringify([{ id: 'p', tasks: [{ id: 'x', start: 'bad' }] }]))
    await localStore.load()
    expect(d.get(BACKUP_KEY)).toBe(raw)
  })
  it('backs up unparseable JSON', async () => {
    const d = stubStorage({ [KEY]: '{oops' })
    expect(await localStore.load()).toEqual([])
    expect(d.get(BACKUP_KEY)).toBe('{oops')
  })
  it('backs up when a field is altered', async () => {
    const raw = JSON.stringify([{ id: 'p', tasks: [{ id: 't', start: '2027-01-04', end: '2027-01-04', progress: 900 }] }])
    const d = stubStorage({ [KEY]: raw })
    await localStore.load()
    expect(d.get(BACKUP_KEY)).toBe(raw)
  })
  it('never throws when storage is unavailable or full', async () => {
    stubStorage({ [KEY]: '{oops' }, { throwSet: true })
    await expect(localStore.load()).resolves.toEqual([])
    await expect(localStore.save([])).resolves.toBeUndefined()
    stubStorage({}, { throwGet: true })
    await expect(localStore.load()).resolves.toEqual([])
  })
})

describe('review fixes', () => {
  const base = { id: 't', name: 'a', start: '2027-01-04', end: '2027-01-05', driveFolderId: 'f', fixedDates: true }
  const stats = { fileCount: 3, totalBytes: 100, checkedAt: 'x' }
  const load = async (task: object, projectExtra: object = {}) => {
    const raw = JSON.stringify([{ id: 'p', name: 'P', updatedAt: '2026-01-01T00:00:00.000Z', tasks: [task], ...projectExtra }])
    const d = stubStorage({ [KEY]: raw })
    const ps = await localStore.load()
    return { d, ps }
  }
  it('no backup when rateOverride keys come in another order', async () => {
    const { d } = await load({ ...base, driveStats: stats, rateOverride: { fileCount: 3, size: 5 } })
    expect(d.has(BACKUP_KEY)).toBe(false)
  })
  it('keeps valid page counts and drops damaged ones with a backup', async () => {
    const pdf = { pages: 45, files: 3, unreadable: 1 }
    const good = await load({ ...base, driveStats: { ...stats, pdf } }, {})
    expect(good.ps[0].tasks[0].driveStats?.pdf).toEqual(pdf)
    expect(good.d.has(BACKUP_KEY)).toBe(false)
    const bad = await load({ ...base, driveStats: { ...stats, pdf: { pages: -1 } } }, {})
    expect(bad.ps[0].tasks[0].driveStats).not.toHaveProperty('pdf')
    expect(bad.d.has(BACKUP_KEY)).toBe(true)
  })
  it('no backup when settings ratePerDay keys come in another order', async () => {
    const { d } = await load({ ...base, driveStats: stats }, { settings: { ratePerDay: { fileCount: 3, size: 5 } } })
    expect(d.has(BACKUP_KEY)).toBe(false)
  })
  it('keeps unknown keys inside driveStats', async () => {
    const { ps } = await load({ ...base, driveStats: { ...stats, scanId: 'abc' } })
    expect(ps[0].tasks[0].driveStats).toMatchObject({ scanId: 'abc', fileCount: 3 })
  })
})
