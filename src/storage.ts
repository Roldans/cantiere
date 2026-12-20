import { isIsoDay, isValidRate, MEASURES, newId, sanitizeSettings, type Measure, type PdfDoc, type Project, type Task } from './model'

// This browser's own store: used in local-only mode, and read once to offer its projects to Drive (see src/sync).

export interface ProjectStore {
  load(): Promise<Project[]>
  save(projects: Project[]): Promise<void>
}

export const PROJECTS_KEY = 'cantiere.projects.v1'
const KEY = PROJECTS_KEY
export const BACKUP_KEY = 'cantiere.projects.v1.backup'

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
const idOf = (v: unknown): string | undefined => (typeof v === 'number' && Number.isFinite(v) ? String(v) : str(v))

const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon)
    : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]))
    : v
/** Deep equality that ignores object key order. */
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
const without = (raw: Record<string, unknown>, known: readonly string[]) =>
  Object.fromEntries(Object.entries(raw).filter(([k]) => !known.includes(k)))

const TASK_KEYS = ['id', 'name', 'start', 'end', 'progress', 'dependsOn', 'driveFolderId', 'driveFolderName', 'driveStats', 'notes', 'fixedDates', 'rateOverride', 'read', 'readToday']
const PROJECT_KEYS = ['id', 'name', 'client', 'location', 'tasks', 'settings', 'updatedAt']

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0

/** The documents of a scan; undefined when any of them is damaged (a rescan brings them back). */
function readDocs(raw: unknown): PdfDoc[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const ids = new Set<string>()
  const out: PdfDoc[] = []
  for (const d of raw) {
    if (!isObj(d) || typeof d.id !== 'string' || !d.id || ids.has(d.id) || typeof d.name !== 'string' || !(d.pages === null || isCount(d.pages))) return undefined
    ids.add(d.id)
    out.push({ id: d.id, name: d.name, pages: d.pages, ...(typeof d.md5 === 'string' ? { md5: d.md5 } : {}) })
  }
  return out
}

/** `lost` is set whenever existing data had to be dropped or altered (not for routine legacy defaults). */
interface Report { lost: boolean }

function normalizeTask(raw: unknown, used: Set<string>, r: Report): Task | null {
  if (!isObj(raw)) {
    r.lost = true
    return null
  }
  const start = isIsoDay(raw.start) ? raw.start : isIsoDay(raw.end) ? raw.end : undefined
  if (!start) {
    r.lost = true
    return null
  }
  const end = isIsoDay(raw.end) ? raw.end : start
  let id = idOf(raw.id)
  if (raw.id !== undefined && id !== raw.id) r.lost = true
  if (!id || used.has(id)) {
    if (id) r.lost = true
    id = newId()
  }
  used.add(id)
  const progress = typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? Math.min(100, Math.max(0, raw.progress)) : 0
  const deps = Array.isArray(raw.dependsOn) ? raw.dependsOn.map(idOf).filter((d): d is string => d !== undefined) : []
  if ((raw.progress !== undefined && progress !== raw.progress) || (raw.end !== undefined && (end !== raw.end || end < start))
    || (raw.dependsOn !== undefined && !same(deps, raw.dependsOn)) || (raw.name !== undefined && typeof raw.name !== 'string')) r.lost = true
  const task: Task = {
    ...without(raw, TASK_KEYS),
    id,
    name: typeof raw.name === 'string' ? raw.name : '',
    start,
    end: end < start ? start : end,
    progress,
    dependsOn: deps,
  }
  const folderId = str(raw.driveFolderId)
  if (folderId) task.driveFolderId = folderId
  else if (raw.driveFolderId !== undefined) r.lost = true
  const folderName = str(raw.driveFolderName)
  if (folderName) task.driveFolderName = folderName
  else if (raw.driveFolderName !== undefined) r.lost = true
  const s = raw.driveStats
  if (isObj(s) && typeof s.fileCount === 'number' && s.fileCount >= 0 && Number.isFinite(s.fileCount)
    && typeof s.totalBytes === 'number' && s.totalBytes >= 0 && Number.isFinite(s.totalBytes)) {
    task.driveStats = { ...without(s, ['fileCount', 'totalBytes', 'checkedAt', 'pdf']), fileCount: s.fileCount, totalBytes: s.totalBytes, checkedAt: typeof s.checkedAt === 'string' ? s.checkedAt : '' }
    if (typeof s.checkedAt !== 'string') r.lost = true
    const pdf = s.pdf
    if (isObj(pdf) && [pdf.pages, pdf.files, pdf.unreadable].every(isCount)) {
      task.driveStats.pdf = { pages: pdf.pages as number, files: pdf.files as number, unreadable: pdf.unreadable as number }
      const docs = readDocs(pdf.docs)
      if (docs) task.driveStats.pdf.docs = docs
      else if (pdf.docs !== undefined) r.lost = true
    } else if (pdf !== undefined) r.lost = true
  } else if (s !== undefined) r.lost = true
  if (typeof raw.notes === 'string') task.notes = raw.notes
  else if (raw.notes !== undefined) r.lost = true
  // Only a linked and scanned task may follow its folder; every other task keeps hand-set dates.
  // Legacy tasks without the flag stay fixed too, so no stored date ever moves on load.
  task.fixedDates = raw.fixedDates === false && task.driveFolderId !== undefined && task.driveStats !== undefined ? false : true
  if (raw.fixedDates !== undefined && typeof raw.fixedDates !== 'boolean') r.lost = true
  if (isObj(raw.rateOverride)) {
    const o: Partial<Record<Measure, number>> = {}
    for (const m of MEASURES) if (isValidRate(raw.rateOverride[m])) o[m] = raw.rateOverride[m]
    if (Object.keys(o).length > 0) task.rateOverride = o
    if (!same(o, without(raw.rateOverride, []))) r.lost = true
  } else if (raw.rateOverride !== undefined) r.lost = true
  if (isObj(raw.read)) {
    const read = Object.fromEntries(Object.entries(raw.read).filter((e): e is [string, number] => isCount(e[1])))
    task.read = read
    if (Object.keys(read).length !== Object.keys(raw.read).length) r.lost = true
  } else if (raw.read !== undefined) r.lost = true
  const today = raw.readToday
  if (isObj(today) && isIsoDay(today.day) && isCount(today.pages)) task.readToday = { day: today.day, pages: today.pages }
  else if (today !== undefined) r.lost = true
  return task
}

function normalize(raw: unknown): { projects: Project[]; lost: boolean } {
  const r: Report = { lost: false }
  if (!Array.isArray(raw)) return { projects: [], lost: raw !== null && raw !== undefined }
  const out: Project[] = []
  const usedProjects = new Set<string>()
  for (const p of raw) {
    if (!isObj(p)) {
      r.lost = true
      continue
    }
    let id = idOf(p.id)
    if (p.id !== undefined && id !== p.id) r.lost = true
    if (!id || usedProjects.has(id)) {
      if (id) r.lost = true
      id = newId()
    }
    usedProjects.add(id)
    const used = new Set<string>()
    const rawTasks = Array.isArray(p.tasks) ? p.tasks : []
    if (p.tasks !== undefined && !Array.isArray(p.tasks)) r.lost = true
    const project: Project = {
      ...without(p, PROJECT_KEYS),
      id,
      name: str(p.name) ?? 'Cantiere',
      tasks: rawTasks.map((t) => normalizeTask(t, used, r)).filter((t): t is Task => t !== null),
      updatedAt: str(p.updatedAt) ?? new Date(0).toISOString(),
    }
    if (p.name !== undefined && str(p.name) !== p.name) r.lost = true
    const client = str(p.client)
    if (client) project.client = client
    else if (p.client !== undefined) r.lost = true
    const location = str(p.location)
    if (location) project.location = location
    else if (p.location !== undefined) r.lost = true
    if (isObj(p.settings)) {
      project.settings = sanitizeSettings(p.settings)
      const clean = project.settings as unknown as Record<string, unknown>
      const raw = p.settings
      // A rate for a measure added later is a routine default, not a loss: only what was stored is compared.
      const kept = (k: string) => (k === 'ratePerDay' && isObj(raw[k]) ? Object.fromEntries(Object.entries(clean[k] as object).filter(([m]) => m in (raw[k] as object))) : clean[k])
      if (Object.keys(raw).some((k) => !same(kept(k), raw[k]))) r.lost = true
    } else if (p.settings !== undefined) r.lost = true
    out.push(project)
  }
  return { projects: out, lost: r.lost }
}

/** Turns whatever was in storage into valid projects. Never throws; never recomputes dates. */
export function normalizeProjects(raw: unknown): Project[] {
  return normalize(raw).projects
}

/** Keeps the first original string that would otherwise be lost; never overwrites, never throws. */
function backupOnce(raw: string) {
  try {
    if (localStorage.getItem(BACKUP_KEY) === null) localStorage.setItem(BACKUP_KEY, raw)
  } catch {
    // Storage unavailable or full: nothing more we can do.
  }
}

export const localStore: ProjectStore = {
  async load() {
    let raw: string | null
    try {
      raw = localStorage.getItem(KEY)
    } catch {
      return []
    }
    if (!raw) return []
    try {
      const { projects, lost } = normalize(JSON.parse(raw))
      if (lost) backupOnce(raw)
      return projects
    } catch {
      backupOnce(raw)
      return []
    }
  },
  async save(projects) {
    try {
      localStorage.setItem(KEY, JSON.stringify(projects))
    } catch {
      // Storage unavailable (private mode, quota): keep working in memory.
    }
  },
}
