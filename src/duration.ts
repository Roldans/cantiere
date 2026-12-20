import { addDays, daysBetween, isIsoDay, MEASURES, parseDay, type DurationSettings, type Measure, type Rounding, type Task } from './model'

// Pure scheduling rules for tasks linked to a Drive folder. No React, no clock.
// Days = folder measure / rate per day, rounded, at least the minimum. Working days are Monday to Friday.

export const BYTES_PER_MB = 1_048_576
/** Upper bound so absurd inputs can never overflow the date range. */
export const MAX_DAYS = 36_500

export function dayOfWeek(iso: string): number {
  return new Date(parseDay(iso)).getUTCDay()
}

export function isWorkingDay(iso: string): boolean {
  const d = dayOfWeek(iso)
  return d !== 0 && d !== 6
}

/** First working day on or after the given day. */
export function nextWorkingDay(iso: string): string {
  const d = dayOfWeek(iso)
  return d === 6 ? addDays(iso, 2) : d === 0 ? addDays(iso, 1) : iso
}

/** Last day of an inclusive span of n working days starting at (or after) start. n <= 1 returns the snapped start. */
export function addWorkingDays(start: string, n: number): string {
  const s = nextWorkingDay(start)
  const extra = Math.max(0, Math.floor(n) - 1)
  // Five working days always advance exactly one calendar week from a working day.
  let date = addDays(s, Math.floor(extra / 5) * 7)
  for (let i = 0; i < extra % 5; i++) date = nextWorkingDay(addDays(date, 1))
  return date
}

/** Working days in the inclusive range [a, b]; 0 when b is before a. */
export function workingDaysBetween(a: string, b: string): number {
  const total = daysBetween(a, b) + 1
  if (total <= 0) return 0
  let count = Math.floor(total / 7) * 5
  let d = addDays(a, Math.floor(total / 7) * 7)
  for (let i = 0; i < total % 7; i++, d = addDays(d, 1)) if (isWorkingDay(d)) count++
  return count
}

/** MB, files or PDF pages; null when the folder has not been scanned, or its pages were never counted. */
export function measureValue(task: Pick<Task, 'driveStats'>, measure: Measure): number | null {
  const s = task.driveStats
  if (!s) return null
  if (measure === 'pages') return s.pdf ? s.pdf.pages : null
  return measure === 'size' ? s.totalBytes / BYTES_PER_MB : s.fileCount
}

export function effectiveRate(task: Pick<Task, 'rateOverride'>, settings: DurationSettings): number {
  const o = task.rateOverride?.[settings.measure]
  return typeof o === 'number' && Number.isFinite(o) && o > 0 ? o : settings.ratePerDay[settings.measure]
}

// A few ulps: wide enough for float noise of one division (0.3 / 0.1), far below one byte at realistic sizes.
const REL_TOL = 8 * Number.EPSILON

/** Rounded days before the minimum is applied. Tolerates only floating point noise around whole numbers and .5 ties. */
export function roundDays(value: number, rate: number, rounding: Rounding): number {
  const ratio = value / rate
  if (!Number.isFinite(ratio)) return ratio === Infinity ? MAX_DAYS : 0
  const tol = REL_TOL * Math.max(1, Math.abs(ratio))
  let r: number
  if (rounding === 'up') r = Math.ceil(ratio - tol)
  else if (rounding === 'down') r = Math.floor(ratio + tol)
  else {
    const f = Math.floor(ratio)
    r = Math.abs(ratio - f - 0.5) <= tol ? f + 1 : Math.round(ratio)
  }
  return Math.max(0, Math.min(MAX_DAYS, r))
}

export function computeDays(value: number, rate: number, rounding: Rounding, minDays: number): number {
  return Math.min(MAX_DAYS, Math.max(minDays, roundDays(value, rate, rounding)))
}

/** A task follows its folder only when linked, scanned and not pinned to fixed dates. */
export function isAutomatic(task: Task): boolean {
  return canBeAutomatic(task) && task.fixedDates !== true
}

/** Only a linked and scanned folder can drive dates; every other task keeps its hand-set dates. */
export function canBeAutomatic(task: Pick<Task, 'driveFolderId' | 'driveStats'>): boolean {
  return Boolean(task.driveFolderId) && Boolean(task.driveStats)
}

export interface Schedule {
  start: string
  end: string
  days: number
}

/** Dates for an automatic task; null when the task is not automatic. */
export function computeTaskSchedule(task: Task, settings: DurationSettings): Schedule | null {
  if (!isAutomatic(task) || !isIsoDay(task.start)) return null
  const value = measureValue(task, settings.measure)
  if (value === null) return null
  const days = computeDays(value, effectiveRate(task, settings), settings.rounding, settings.minDays)
  if (settings.calendar === 'working') {
    const start = nextWorkingDay(task.start)
    return { start, end: addWorkingDays(start, days), days }
  }
  return { start: task.start, end: addDays(task.start, days - 1), days }
}

/** A task at 100% progress is finished: bulk recalculation leaves it alone. */
export function isCompleted(task: Pick<Task, 'progress'>): boolean {
  return typeof task.progress === 'number' && task.progress >= 100
}

/**
 * Applies the schedule to every automatic task; fixed, unlinked and completed (100%) tasks are returned untouched and not counted.
 * With `only`, tasks whose id is not in the set are left alone too (a rescan must not move tasks it did not scan).
 */
export function recomputeSchedules(tasks: Task[], settings: DurationSettings, only?: ReadonlySet<string>): { tasks: Task[]; changed: number } {
  let changed = 0
  const out = tasks.map((t) => {
    if (isCompleted(t) || (only && !only.has(t.id))) return t
    const s = computeTaskSchedule(t, settings)
    if (!s || (s.start === t.start && s.end === t.end)) return t
    changed++
    return { ...t, start: s.start, end: s.end }
  })
  return { tasks: out, changed }
}

export interface SaveDecision {
  /** The task as it will be stored, dates included. */
  task: Task
  /** For an automatic task whose stored dates were kept: what the current settings would give, when different. */
  recalculated: Schedule | null
}

const rateChanged = (a: Task, b: Task) => MEASURES.some((m) => a.rateOverride?.[m] !== b.rateOverride?.[m])

/**
 * Dates are recomputed only when something that drives them changed against the original task
 * (start, rate override, "fixed dates"); otherwise the stored dates are kept exactly.
 */
export function decideSave(draft: Task, original: Task | null, settings: DurationSettings): SaveDecision {
  const schedule = computeTaskSchedule(draft, settings)
  if (!schedule) return { task: draft, recalculated: null }
  const inputsChanged =
    !original ||
    draft.start !== original.start ||
    rateChanged(draft, original) ||
    (draft.fixedDates === true) !== (original.fixedDates === true)
  if (inputsChanged) return { task: { ...draft, start: schedule.start, end: schedule.end }, recalculated: null }
  const differs = schedule.start !== draft.start || schedule.end !== draft.end
  return { task: draft, recalculated: differs ? schedule : null }
}

export interface DateSpan {
  start: string
  end: string
}

/** New start for the draft. A manual task keeps end >= start; an automatic one leaves end alone (it is derived). */
export function changeStart(draft: Task, start: string): Task {
  const clamp = !isAutomatic(draft) && isIsoDay(start) && isIsoDay(draft.end) && draft.end < start
  return { ...draft, start, end: clamp ? start : draft.end }
}

/**
 * Ticks or unticks "fixed dates". Unticking remembers the manual dates; re-ticking restores them.
 * With nothing remembered (the task was automatic), ticking pins the dates currently displayed.
 */
export function toggleFixedDates(draft: Task, view: Task, fixed: boolean, remembered: DateSpan | null): { draft: Task; remembered: DateSpan | null } {
  if (!fixed) return { draft: { ...draft, fixedDates: false }, remembered: { start: draft.start, end: draft.end } }
  const dates = remembered ?? { start: view.start, end: view.end }
  return { draft: { ...draft, ...dates, fixedDates: true }, remembered: null }
}

/** Fewest decimals at which the shown value still rounds to the same number of days as the exact value. */
function shownDigits(value: number, rate: number, rounding: Rounding): number {
  const target = roundDays(value, rate, rounding)
  for (let d = 0; d <= 12; d++) {
    if (roundDays(Number(value.toFixed(d)), rate, rounding) === target) return d
  }
  return 20
}

export interface CalcParts {
  measure: Measure
  /** Already rounded to `valueDigits` decimals, so that it rounds to the same days as the exact value. */
  value: number
  valueDigits: number
  rate: number
  /** The days the schedule uses; the single source for both the dates and the text. */
  days: number
  /** The rounded days were below the minimum, so the minimum decided. */
  belowMin: boolean
  calendar: DurationSettings['calendar']
}

/** The numbers behind the calculation line, free of any language; null when unscanned. */
export function describeCalc(task: Task, settings: DurationSettings): CalcParts | null {
  const exact = measureValue(task, settings.measure)
  if (exact === null) return null
  const rate = effectiveRate(task, settings)
  const valueDigits = shownDigits(exact, rate, settings.rounding)
  return {
    measure: settings.measure,
    value: valueDigits === 20 ? exact : Number(exact.toFixed(valueDigits)),
    valueDigits,
    rate,
    days: computeDays(exact, rate, settings.rounding, settings.minDays),
    belowMin: roundDays(exact, rate, settings.rounding) < settings.minDays,
    calendar: settings.calendar,
  }
}
