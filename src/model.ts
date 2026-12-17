// Core data model. Dates are ISO calendar days ("YYYY-MM-DD"), inclusive on both ends.

export interface DriveStats {
  fileCount: number
  totalBytes: number
  checkedAt: string // ISO timestamp of the last Drive scan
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
}

export interface Project {
  id: string
  name: string
  client?: string
  location?: string
  tasks: Task[]
  updatedAt: string
}

const DAY = 86_400_000

export function parseDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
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

/** Tasks whose dependencies end on or after their own start: shown as warnings, never auto-moved. */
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
