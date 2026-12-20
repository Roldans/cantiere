import { describe, expect, it } from 'vitest'
import { initialLinkState, linkReducer } from './drive/linkDraft'
import type { PdfDoc, Project, Task } from './model'
import { compareNames, docChanges, documentsOf, followReading, markRead, moveEnd, planReading, readingEntries, recordRead, taskKey } from './reading'

// 2027-03-01 is a Monday.
const MON = '2027-03-01'
const doc = (id: string, pages: number | null, md5 = 'm' + id): PdfDoc => ({ id, name: `${id}.pdf`, pages, md5 })
const statsOf = (docs: PdfDoc[]) => ({
  fileCount: docs.length, totalBytes: 1, checkedAt: '2027-01-01T00:00:00Z',
  pdf: { pages: docs.reduce((n, d) => n + (d.pages ?? 0), 0), files: docs.length, unreadable: docs.filter((d) => d.pages === null).length, docs },
})
const task = (id: string, docs: PdfDoc[], over: Partial<Task> = {}): Task => ({
  id, name: id, start: MON, end: '2027-03-05', progress: 0, dependsOn: [], driveFolderId: 'folder-' + id, driveStats: statsOf(docs), ...over,
})
const project = (tasks: Task[], settings: Project['settings'] = { measure: 'pages' }, id = 'p'): Project => ({ id, name: id, updatedAt: '', tasks, settings })
const planOf = (p: Project[], id: string, today = MON, projectId = 'p') => planReading(p, today).byTask.get(taskKey(projectId, id))!
const short = (p: ReturnType<typeof planOf>) => p.days.map((d) => `${d.day.slice(5)} ${d.items.map((i) => `${i.id}:${i.from}-${i.to}`).join(' ')}`)

describe('order of the documents', () => {
  it('reads by file name with numbers as numbers', () => {
    expect(['10.pdf', 'b2.pdf', '2.pdf', 'B10.pdf', 'é.pdf', 'f.pdf', '1.pdf'].sort(compareNames)).toEqual(['1.pdf', '2.pdf', '10.pdf', 'b2.pdf', 'B10.pdf', 'é.pdf', 'f.pdf'])
    expect(documentsOf(task('t', [doc('10', 1), doc('2', 1)]))!.map((d) => d.id)).toEqual(['2', '10'])
  })
  it('has nothing without documents or without a folder', () => {
    const t = task('t', [doc('a', 1)])
    expect(documentsOf({ ...t, driveFolderId: undefined })).toBeUndefined()
    expect(documentsOf({ ...t, driveStats: { fileCount: 1, totalBytes: 1, checkedAt: '', pdf: { pages: 1, files: 1, unreadable: 0 } } })).toBeUndefined()
  })
})

describe('the plan', () => {
  it('splits three documents of 15 pages in days of 10', () => {
    const p = planOf([project([task('t', [doc('a', 15), doc('b', 15), doc('c', 15)])])], 't')
    expect(short(p)).toEqual(['03-01 a:1-10', '03-02 a:11-15 b:1-5', '03-03 b:6-15', '03-04 c:1-10', '03-05 c:11-15'])
    expect(p).toMatchObject({ finish: '2027-03-05', late: false, read: 0, total: 45 })
  })
  it('shares the 10 pages of a day among all the tasks, first the one that ends first', () => {
    const p = [project([task('late', [doc('a', 12)], { end: '2027-03-09' }), task('soon', [doc('b', 14)], { end: '2027-03-02' })])]
    expect(short(planOf(p, 'soon'))).toEqual(['03-01 b:1-10', '03-02 b:11-14'])
    expect(short(planOf(p, 'late'))).toEqual(['03-02 a:1-6', '03-03 a:7-12'])
  })
  it('shares them among projects too, and leaves out the ones that do not measure pages', () => {
    const p = [project([task('t', [doc('a', 10)])]), project([task('t', [doc('b', 10)])], { measure: 'size' }, 'q'), project([task('t', [doc('c', 10)])], { measure: 'pages' }, 'r')]
    expect(readingEntries(p).map((e) => e.projectId)).toEqual(['p', 'r'])
    expect(short(planOf(p, 't', MON, 'r'))).toEqual(['03-02 c:1-10'])
  })
  it('never gives a day more than 10 pages, and loses none', () => {
    const tasks = [3, 17, 8, 1, 26].map((n, i) => task('t' + i, [doc('d' + i, n)], { end: `2027-03-0${9 - i}` }))
    const perDay = new Map<string, number>()
    for (const p of planReading([project(tasks)], MON).byTask.values())
      for (const d of p.days) for (const i of d.items) perDay.set(d.day, (perDay.get(d.day) ?? 0) + i.to - i.from + 1)
    expect([...perDay.entries()].sort().map(([, n]) => n)).toEqual([10, 10, 10, 10, 10, 5])
  })
  it('respects a rate of its own: 10 pages at 20 a day use half the day', () => {
    const p = [project([task('fast', [doc('a', 10)], { end: '2027-03-01', rateOverride: { pages: 20 } }), task('t', [doc('b', 10)])])]
    expect(short(planOf(p, 't'))).toEqual(['03-01 b:1-5', '03-02 b:6-10'])
  })
  it('keeps the average with a rate that is not whole', () => {
    const p = planOf([project([task('t', [doc('a', 10)], { rateOverride: { pages: 2.5 } })])], 't')
    expect(p.days.map((d) => d.items[0].to - d.items[0].from + 1)).toEqual([3, 2, 3, 2])
  })
  it('skips weekends only when the project does, and waits for the start', () => {
    const t = task('t', [doc('a', 20)], { start: '2027-03-05', end: '2027-03-08' })
    expect(short(planOf([project([t])], 't'))).toEqual(['03-05 a:1-10', '03-08 a:11-20'])
    expect(short(planOf([project([t], { measure: 'pages', calendar: 'calendar' })], 't'))).toEqual(['03-05 a:1-10', '03-06 a:11-20'])
  })
  it('starts today when the task started before, and says when it ends late', () => {
    expect(planOf([project([task('t', [doc('a', 20)], { start: '2027-02-22', end: '2027-03-01' })])], 't')).toMatchObject({ finish: '2027-03-02', late: true })
  })
  it('leaves out PDFs that did not open and tasks finished by hand', () => {
    const p = [project([task('t', [doc('a', null), doc('b', 3)]), task('done', [doc('c', 9)], { progress: 100 })])]
    expect(short(planOf(p, 't'))).toEqual(['03-01 b:1-3'])
    expect(planOf(p, 'done').days).toEqual([])
  })
  it('ends even at an absurdly slow pace', () => {
    expect(planOf([project([task('t', [doc('a', 1000)], { rateOverride: { pages: 0.001 } })])], 't').finish).toBeNull()
  })
})

describe('recording what was read', () => {
  const t = task('t', [doc('a', 15), doc('b', 15)])
  it('Done takes today away and does not bring up another 10 pages', () => {
    const items = planOf([project([t])], 't').days[0].items
    const after = markRead(t, items, MON)
    expect(after).toMatchObject({ read: { a: 10 }, readToday: { day: MON, pages: 10 }, progress: 33 })
    expect(short(planOf([project([after])], 't'))).toEqual(['03-02 a:11-15 b:1-5', '03-03 b:6-15'])
    expect(short(planOf([project([after])], 't', '2027-03-02'))[0]).toBe('03-02 a:11-15 b:1-5')
  })
  it('a task finished today still uses up the day of the others', () => {
    const one = markRead(task('one', [doc('x', 7)]), [{ id: 'x', name: '', from: 1, to: 7 }], MON)
    expect(one.progress).toBe(100)
    expect(short(planOf([project([one, t])], 't'))[0]).toBe('03-01 a:1-3')
    expect(planReading([project([one, t])], MON).readToday).toBe(7)
  })
  it('reading less or more than planned moves the remaining days', () => {
    expect(short(planOf([project([recordRead(t, { a: 4 }, t, MON)])], 't'))[0]).toBe('03-01 a:5-10')
    expect(short(planOf([project([recordRead(t, { a: 15, b: 5 }, t, MON)])], 't'))).toEqual(['03-02 b:6-15'])
  })
  it('counts the difference with what was stored, however many times it is typed', () => {
    const stored: Task = { ...t, read: { a: 5 }, readToday: { day: MON, pages: 5 } }
    const typed = recordRead(recordRead(stored, { a: 1 }, stored, MON), { a: 12 }, stored, MON)
    expect(typed.readToday).toEqual({ day: MON, pages: 12 })
    expect(recordRead(stored, { a: 0 }, stored, MON)).toMatchObject({ readToday: { pages: 0 }, progress: 0 })
    expect(recordRead(stored, { a: 8 }, stored, '2027-03-02').readToday).toEqual({ day: '2027-03-02', pages: 3 })
  })
  it('progress is 100 only with every page read, and by hand until something is recorded', () => {
    const big = task('t', [doc('a', 1000)])
    expect(recordRead(big, { a: 999 }, big, MON).progress).toBe(99)
    expect(recordRead(big, { a: 1000 }, big, MON).progress).toBe(100)
    expect(followReading({ ...big, progress: 40 }).progress).toBe(40)
  })
  it('moves the end as fixed dates', () => {
    expect(moveEnd(t, '2027-03-12')).toMatchObject({ start: MON, end: '2027-03-12', fixedDates: true })
  })
})

describe('a rescan', () => {
  const before = { ...task('t', [doc('a', 10), doc('b', 10), doc('c', 10)]), read: { a: 10, b: 5 }, progress: 50 }
  const stats = statsOf([doc('a', 10), doc('b', 10, 'other'), doc('d', 20)])
  it('names the new, changed and removed documents', () => {
    expect(docChanges(before, { driveStats: stats })).toEqual({ added: ['d.pdf'], changed: ['b.pdf'], removed: ['c.pdf'] })
    expect(docChanges(before, { driveStats: statsOf([doc('c', 10), doc('a', 10), doc('b', 10)]) })).toBeNull()
    expect(docChanges({}, { driveStats: stats })).toBeNull()
  })
  it('keeps the pages read, and another folder starts from zero', () => {
    const scanning = linkReducer(initialLinkState(before), { type: 'rescan', run: 1, at: 0 })
    const after = linkReducer(scanning, { type: 'scanned', run: 1, stats }).draft
    expect(after).toMatchObject({ read: { a: 10, b: 5 }, progress: 37 })
    const other = linkReducer(initialLinkState(before), { type: 'pick', folder: { id: 'folder-z', name: 'Z' }, run: 2, at: 0 }).draft
    expect(other.read).toBeUndefined()
  })
})
