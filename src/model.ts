// Core data model. Dates are ISO calendar days ("YYYY-MM-DD"), inclusive on both ends.

export interface PdfDoc {
  id: string
  name: string
  /** null when the file could not be opened. */
  pages: number | null
  /** Changes with the content. */
  md5?: string
}

/** Filled only by a scan made while the project measures pages. */
export interface PdfStats {
  /** Pages of the PDFs that could be opened. */
  pages: number
  /** PDFs in the folder, opened or not. */
  files: number
  /** PDFs that could not be opened, so their pages are missing from `pages`. */
  unreadable: number
  /** Every PDF of the folder. Missing in scans made before the reading plan existed. */
  docs?: PdfDoc[]
}

export interface DriveStats {
  fileCount: number
  totalBytes: number
  checkedAt: string // ISO timestamp of the last Drive scan
  pdf?: PdfStats
}

export interface Task {
  id: string
  name: string
  start: string
  end: string
  progress: number // 0..100
  dependsOn: string[] // ids of tasks that must finish first
  driveFolderId?: string
  driveFolderName?: string
  driveStats?: DriveStats
  notes?: string
  /** true: dates are manual. false: dates follow the linked folder (when it has been scanned). */
  fixedDates?: boolean
  /** Per-task days rate, per measure. Missing = the project default. */
  rateOverride?: Partial<Record<Measure, number>>
  /** Pages read, per document id. Once present, progress follows it. Documents that left the folder keep their entry. */
  read?: Record<string, number>
  /** Pages read on the last day something was recorded: they count against that day's pages. */
  readToday?: { day: string; pages: number }
}

export type Measure = 'size' | 'fileCount' | 'pages'
export type CalendarMode = 'working' | 'calendar'
export type Rounding = 'up' | 'nearest' | 'down'

export const MEASURES: readonly Measure[] = ['size', 'fileCount', 'pages']
export const CALENDAR_MODES: readonly CalendarMode[] = ['working', 'calendar']
export const ROUNDINGS: readonly Rounding[] = ['up', 'nearest', 'down']

export interface DurationSettings {
  measure: Measure
  ratePerDay: Record<Measure, number> // size: MB per day; fileCount: files per day; pages: PDF pages per day
  calendar: CalendarMode
  rounding: Rounding
  minDays: number
}

export const DEFAULT_SETTINGS: DurationSettings = {
  measure: 'size',
  ratePerDay: { size: 20, fileCount: 20, pages: 10 },
  calendar: 'working',
  rounding: 'up',
  minDays: 1,
}

export function isValidRate(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}

/** Merges a partial/untrusted settings object with the defaults and sanitises every field. */
export function sanitizeSettings(raw: unknown): DurationSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rates = (r.ratePerDay && typeof r.ratePerDay === 'object' ? r.ratePerDay : {}) as Record<string, unknown>
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(v as T) ? (v as T) : fallback
  return {
    measure: pick(r.measure, MEASURES, DEFAULT_SETTINGS.measure),
    ratePerDay: {
      size: isValidRate(rates.size) ? rates.size : DEFAULT_SETTINGS.ratePerDay.size,
      fileCount: isValidRate(rates.fileCount) ? rates.fileCount : DEFAULT_SETTINGS.ratePerDay.fileCount,
      pages: isValidRate(rates.pages) ? rates.pages : DEFAULT_SETTINGS.ratePerDay.pages,
    },
    calendar: pick(r.calendar, CALENDAR_MODES, DEFAULT_SETTINGS.calendar),
    rounding: pick(r.rounding, ROUNDINGS, DEFAULT_SETTINGS.rounding),
    minDays:
      typeof r.minDays === 'number' && Number.isInteger(r.minDays) && r.minDays >= 1 ? r.minDays : DEFAULT_SETTINGS.minDays,
  }
}

export function resolveSettings(project: Pick<Project, 'settings'>): DurationSettings {
  return sanitizeSettings(project.settings)
}

export interface Project {
  id: string
  name: string
  client?: string
  location?: string
  tasks: Task[]
  settings?: Partial<DurationSettings>
  updatedAt: string
}

const DAY = 86_400_000

export function parseDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

/** True for a real calendar day written as YYYY-MM-DD (rejects '', 2027-02-30, non-strings). */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const ms = parseDay(v)
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v
}

export function formatDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  return formatDay(parseDay(iso) + days * DAY)
}

/** Inclusive length in days (a task from Monday to Monday is 1 day). */
export function durationDays(task: Pick<Task, 'start' | 'end'>): number {
  return Math.max(1, Math.round((parseDay(task.end) - parseDay(task.start)) / DAY) + 1)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b) - parseDay(a)) / DAY)
}

export function projectRange(tasks: Task[]): { start: string; end: string } | null {
  if (tasks.length === 0) return null
  let s = Infinity
  let e = -Infinity
  for (const t of tasks) {
    s = Math.min(s, parseDay(t.start))
    e = Math.max(e, parseDay(t.end))
  }
  return { start: formatDay(s), end: formatDay(e) }
}

export function newId(): string {
  return crypto.randomUUID()
}

/** Tasks whose dependencies end on or after their own start: shown as warnings. Dates never move on their own: when a task gets longer, shift.ts proposes moves and the user confirms. */
export function dependencyConflicts(tasks: Task[]): Set<string> {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const bad = new Set<string>()
  for (const t of tasks) {
    for (const dep of t.dependsOn) {
      const d = byId.get(dep)
      if (d && parseDay(d.end) >= parseDay(t.start)) bad.add(t.id)
    }
  }
  return bad
}
