import { isCompleted, isWorkingDay, effectiveRate, MAX_DAYS } from './duration'
import { addDays, isIsoDay, resolveSettings, type DurationSettings, type PdfDoc, type Project, type Task } from './model'

// What to read each day. Pure: no React, no clock (the day is given), no i18n.
// One person reads for every project, so all the tasks share one day: reading a task's whole daily rate uses the
// whole day. With a rate of 10 everywhere that is 10 pages in all, not 10 per task.

export interface PageRange {
  id: string
  name: string
  from: number
  to: number
}

export interface ReadingDay {
  day: string
  items: PageRange[]
}

export interface TaskPlan {
  /** Only days with something to read. */
  days: ReadingDay[]
  /** Last reading day; null when nothing is left, or when it is too far away to say. */
  finish: string | null
  /** The reading ends after the task does. */
  late: boolean
  read: number
  total: number
}

export interface ReadingEntry {
  key: string
  projectId: string
  projectName: string
  task: Task
  settings: DurationSettings
}

export interface ReadingPlan {
  entries: ReadingEntry[]
  byTask: Map<string, TaskPlan>
  /** Pages already read today, in all tasks. */
  readToday: number
}

const digits = /(\d+)/

/** File name order as people expect it: "2" before "10", capitals and accents ignored. */
export function compareNames(a: string, b: string): number {
  const split = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(digits)
  const x = split(a)
  const y = split(b)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue
    const d = i % 2 === 1 ? Number(x[i]) - Number(y[i]) : 0
    if (d !== 0) return d
    return x[i] < y[i] ? -1 : 1
  }
  return x.length - y.length || (a < b ? -1 : a > b ? 1 : 0)
}

/** The documents in reading order; undefined when the folder was scanned before documents were kept. */
export function documentsOf(task: Pick<Task, 'driveFolderId' | 'driveStats'>): PdfDoc[] | undefined {
  const docs = task.driveFolderId ? task.driveStats?.pdf?.docs : undefined
  return docs && [...docs].sort((a, b) => compareNames(a.name, b.name) || (a.id < b.id ? -1 : 1))
}

/** Pages read of one document, never more than it has now. */
export function readOf(doc: PdfDoc, read: Task['read']): number {
  return Math.min(doc.pages ?? 0, Math.max(0, read?.[doc.id] ?? 0))
}

const sum = (docs: readonly PdfDoc[], read: Task['read']) => docs.reduce((n, d) => n + readOf(d, read), 0)
const pagesIn = (docs: readonly PdfDoc[]) => docs.reduce((n, d) => n + (d.pages ?? 0), 0)

/** Progress follows the pages read, once there is something recorded; until then it stays as set by hand. */
export function followReading(task: Task): Task {
  const docs = task.read && documentsOf(task)
  const total = docs ? pagesIn(docs) : 0
  if (!docs || total === 0) return task
  const progress = Math.floor((100 * sum(docs, task.read)) / total)
  return progress === task.progress ? task : { ...task, progress }
}

/**
 * The task with new page counts. `before` is the task as it was stored: what was read today is the difference
 * with it, so typing and correcting a number several times before saving counts once.
 */
export function recordRead(task: Task, read: Record<string, number>, before: Pick<Task, 'read' | 'readToday'>, today: string): Task {
  const docs = documentsOf(task) ?? []
  const next = { ...task.read, ...read }
  const earlier = before.readToday?.day === today ? before.readToday.pages : 0
  const pages = Math.max(0, earlier + sum(docs, next) - sum(docs, before.read))
  return followReading({ ...task, read: next, readToday: { day: today, pages } })
}

/** The task once everything planned in these ranges is read. */
export function markRead(task: Task, items: readonly PageRange[], today: string): Task {
  const read: Record<string, number> = {}
  for (const i of items) read[i.id] = Math.max(i.to, task.read?.[i.id] ?? 0)
  return recordRead(task, read, task, today)
}

/** Ends the task when its reading ends. Fixed dates, so that a later recalculation does not undo it. */
export function moveEnd(task: Task, end: string): Task {
  return { ...task, end: end < task.start ? task.start : end, fixedDates: true }
}

export const taskKey = (projectId: string, taskId: string) => `${projectId}\n${taskId}`

/** The tasks that can have a plan: in projects that measure pages, with documents and a real start. */
export function readingEntries(projects: readonly Project[]): ReadingEntry[] {
  return projects.flatMap((p) => {
    const settings = resolveSettings(p)
    if (settings.measure !== 'pages') return []
    return p.tasks
      .filter((t) => documentsOf(t) && isIsoDay(t.start))
      .map((task) => ({ key: taskKey(p.id, task.id), projectId: p.id, projectName: p.name, task, settings }))
  })
}

interface Work {
  entry: ReadingEntry
  queue: PageRange[]
  rate: number
  plan: TaskPlan
}

const EPS = 1e-9

/** Takes the next n pages, in order, across documents. */
function take(queue: PageRange[], n: number): PageRange[] {
  const out: PageRange[] = []
  while (n > 0 && queue.length > 0) {
    const d = queue[0]
    const to = Math.min(d.to, d.from + n - 1)
    out.push({ ...d, to })
    n -= to - d.from + 1
    if (to === d.to) queue.shift()
    else queue[0] = { ...d, from: to + 1 }
  }
  return out
}

/** Shares out every day from today on: the task that ends first goes first, and what is left of the day goes to the next. */
export function planReading(projects: readonly Project[], today: string): ReadingPlan {
  const entries = readingEntries(projects)
  const byTask = new Map<string, TaskPlan>()
  let used = 0
  let readToday = 0
  let pending: Work[] = []
  for (const entry of entries) {
    const { task, settings } = entry
    const docs = documentsOf(task)!
    const rate = effectiveRate(task, settings)
    const plan: TaskPlan = { days: [], finish: null, late: false, read: sum(docs, task.read), total: pagesIn(docs) }
    byTask.set(entry.key, plan)
    if (task.readToday?.day === today) {
      used += task.readToday.pages / rate
      readToday += task.readToday.pages
    }
    // Marked as finished by hand, without recording pages.
    if (!task.read && isCompleted(task)) continue
    const queue = docs.map((d) => ({ id: d.id, name: d.name, from: readOf(d, task.read) + 1, to: d.pages ?? 0 })).filter((r) => r.from <= r.to)
    if (queue.length > 0) pending.push({ entry, queue, rate, plan })
  }
  const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  pending.sort((a, b) => by(a.entry.task.end, b.entry.task.end) || by(a.entry.task.start, b.entry.task.start))

  // Pages are whole: a day may borrow a part of a page from the next one, never lose it.
  let free = Math.max(0, 1 - used)
  let day = today
  for (let i = 0; i < MAX_DAYS && pending.length > 0; i++) {
    for (const w of pending) {
      if (free <= EPS) break
      if (day < w.entry.task.start || (w.entry.settings.calendar === 'working' && !isWorkingDay(day))) continue
      const items = take(w.queue, Math.max(1, Math.ceil(free * w.rate * (1 - EPS))))
      free -= items.reduce((n, r) => n + r.to - r.from + 1, 0) / w.rate
      w.plan.days.push({ day, items })
      if (w.queue.length === 0) {
        w.plan.finish = day
        w.plan.late = day > w.entry.task.end
      }
    }
    pending = pending.filter((w) => w.queue.length > 0)
    free = 1 + Math.min(0, free)
    day = addDays(day, 1)
  }
  return { entries, byTask, readToday }
}

export interface DocChanges {
  added: string[]
  changed: string[]
  removed: string[]
}

/** What a rescan found different in the documents; null when nothing is, or when there was nothing to compare. */
export function docChanges(before: Pick<Task, 'driveStats'>, after: Pick<Task, 'driveStats'>): DocChanges | null {
  const old = before.driveStats?.pdf?.docs
  const now = after.driveStats?.pdf?.docs
  if (!old || !now || old === now) return null
  const was = new Map(old.map((d) => [d.id, d]))
  const is = new Set(now.map((d) => d.id))
  const names = (docs: PdfDoc[]) => docs.map((d) => d.name).sort(compareNames)
  const differs = (a: PdfDoc, b: PdfDoc) => a.pages !== b.pages || (a.md5 !== undefined && b.md5 !== undefined && a.md5 !== b.md5)
  const out = {
    added: names(now.filter((d) => !was.has(d.id))),
    changed: names(now.filter((d) => was.has(d.id) && differs(was.get(d.id)!, d))),
    removed: names(old.filter((d) => !is.has(d.id))),
  }
  return out.added.length + out.changed.length + out.removed.length > 0 ? out : null
}
