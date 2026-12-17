import { addWorkingDays, nextWorkingDay, workingDaysBetween } from './duration'
import { addDays, daysBetween, isIsoDay, type DurationSettings, type Task } from './model'

// Pure planning of the knock-on moves when a task gets longer. No React, no clock.
// Nothing here changes dates: planShifts only proposes, applyShifts only applies what was approved.

export interface Span {
  start: string
  end: string
}

export interface ShiftMove {
  id: string
  name: string
  from: Span
  to: Span
  /** true when the task is already in progress (0 < progress < 100). */
  started: boolean
}

export interface ShiftPlan {
  moves: ShiftMove[]
  /** Tasks of a dependency cycle reached from the edit where a member overlaps a changed dependency. Never moved. */
  blocked: string[]
  /** Tasks at 100% that overlap a changed dependency. Never moved. */
  completed: string[]
  /** Tasks held behind a cycle that overlap a changed dependency. Never moved. */
  held: string[]
}

/** Ids present in both lists whose (valid) end is later in `after`. */
export function movedLaterIds(before: Task[], after: Task[]): string[] {
  const old = new Map<string, Task>()
  for (const t of before) if (!old.has(t.id)) old.set(t.id, t)
  const out: string[] = []
  const seen = new Set<string>()
  for (const t of after) {
    const b = old.get(t.id)
    if (!b || seen.has(t.id)) continue
    seen.add(t.id)
    if (isIsoDay(b.end) && isIsoDay(t.end) && t.end > b.end) out.push(t.id)
  }
  return out
}

const isDone = (t: Task) => typeof t.progress === 'number' && t.progress >= 100
const isStarted = (t: Task) => typeof t.progress === 'number' && t.progress > 0 && t.progress < 100

/**
 * Proposes moves for tasks that now overlap a dependency (start <= its end) downstream of the seeds.
 * - A task moves only if it overlaps a dependency that is a seed or was itself moved; its new start
 *   follows the latest end of all its valid dependencies (already shifted ends included).
 * - Its stored length is kept (working days in working mode, calendar days otherwise); nothing moves earlier.
 * - Tasks at 100% never move. fixedDates is irrelevant here.
 * - Cycle members are reported in `blocked` and not moved. Tasks downstream of a cycle member are
 *   left alone too (conservative: their dependency ends cannot be settled); they are reported in `held`
 *   only when they overlap a changed dependency. Tasks at 100% that overlap one go in `completed`.
 */
export function planShifts(tasks: Task[], seedIds: string[], settings: DurationSettings): ShiftPlan {
  const working = settings.calendar === 'working'
  const byId = new Map<string, Task>()
  const dup = new Set<string>()
  for (const t of tasks) {
    if (byId.has(t.id)) dup.add(t.id)
    else byId.set(t.id, t)
  }
  const depsOf = (t: Task): string[] =>
    Array.isArray(t.dependsOn) ? [...new Set(t.dependsOn)].filter((d) => byId.has(d)) : []
  const dependents = new Map<string, string[]>()
  for (const t of byId.values()) for (const d of depsOf(t)) dependents.set(d, [...(dependents.get(d) ?? []), t.id])

  const seeds = new Set(seedIds.filter((id) => byId.has(id)))
  const down = new Set<string>()
  const stack = [...seeds]
  while (stack.length > 0) {
    const id = stack.pop()!
    if (down.has(id)) continue
    down.add(id)
    for (const n of dependents.get(id) ?? []) stack.push(n)
  }

  // Kahn over the downstream subgraph; whatever is left is a cycle or sits behind one.
  const indeg = new Map<string, number>()
  for (const id of down) indeg.set(id, depsOf(byId.get(id)!).filter((d) => down.has(d)).length)
  const order: string[] = []
  const queue = [...down].filter((id) => indeg.get(id) === 0)
  while (queue.length > 0) {
    const id = queue.shift()!
    order.push(id)
    for (const n of dependents.get(id) ?? []) {
      if (!down.has(n)) continue
      indeg.set(n, indeg.get(n)! - 1)
      if (indeg.get(n) === 0) queue.push(n)
    }
  }
  const sorted = new Set(order)
  const held = new Set([...down].filter((id) => !sorted.has(id)))
  const inCycle = (start: string): boolean => {
    const seen = new Set<string>()
    const st = [...(dependents.get(start) ?? [])]
    while (st.length > 0) {
      const id = st.pop()!
      if (id === start) return true
      if (seen.has(id) || !held.has(id)) continue
      seen.add(id)
      for (const n of dependents.get(id) ?? []) st.push(n)
    }
    return false
  }
  const blockedSet = new Set([...held].filter(inCycle))

  const end = new Map<string, string>()
  for (const t of byId.values()) if (isIsoDay(t.end)) end.set(t.id, t.end)
  const changed = new Set(seeds)
  const moved = new Map<string, ShiftMove>()

  const overlapsChanged = (t: Task): boolean => {
    if (!isIsoDay(t.start)) return false
    return depsOf(t).some((d) => changed.has(d) && end.has(d) && t.start <= end.get(d)!)
  }
  const completedSet = new Set<string>()

  for (const id of order) {
    const t = byId.get(id)!
    if (dup.has(id) || !isIsoDay(t.start) || !isIsoDay(t.end)) continue
    if (isDone(t)) {
      if (overlapsChanged(t)) completedSet.add(id)
      continue
    }
    let overlaps = false
    let latest: string | null = null
    for (const d of depsOf(t)) {
      const e = end.get(d)
      if (e === undefined) continue
      if (!latest || e > latest) latest = e
      if (changed.has(d) && t.start <= e) overlaps = true
    }
    if (!overlaps || latest === null) continue
    const next = addDays(latest, 1)
    const start = working ? nextWorkingDay(next) : next
    const length = working ? Math.max(1, workingDaysBetween(t.start, t.end)) : daysBetween(t.start, t.end) + 1
    const rawEnd = working ? addWorkingDays(start, length) : addDays(start, length - 1)
    const newEnd = rawEnd < t.end ? t.end : rawEnd
    if (start <= t.start) continue
    moved.set(id, { id, name: t.name, from: { start: t.start, end: t.end }, to: { start, end: newEnd }, started: isStarted(t) })
    end.set(id, newEnd)
    changed.add(id)
  }

  // A cycle is the set of members that reach each other; it is reported only if one member overlaps a changed dependency.
  const reach = (from: string): Set<string> => {
    const seen = new Set<string>()
    const st = [...(dependents.get(from) ?? [])]
    while (st.length > 0) {
      const id = st.pop()!
      if (seen.has(id) || !held.has(id)) continue
      seen.add(id)
      for (const n of dependents.get(id) ?? []) st.push(n)
    }
    return seen
  }
  const reportedBlocked = new Set<string>()
  for (const id of blockedSet) {
    if (reportedBlocked.has(id)) continue
    const fwd = reach(id)
    const group = [...blockedSet].filter((m) => m === id || (fwd.has(m) && reach(m).has(id)))
    if (group.some((m) => overlapsChanged(byId.get(m)!))) for (const m of group) reportedBlocked.add(m)
  }

  const heldSet = new Set<string>()
  for (const id of held) {
    const t = byId.get(id)!
    if (dup.has(id) || blockedSet.has(id) || !isIsoDay(t.start) || !isIsoDay(t.end) || !overlapsChanged(t)) continue
    if (isDone(t)) completedSet.add(id)
    else heldSet.add(id)
  }

  return {
    moves: tasks.filter((t) => moved.has(t.id) && !dup.has(t.id)).map((t) => moved.get(t.id)!),
    blocked: tasks.filter((t) => reportedBlocked.has(t.id) && !dup.has(t.id)).map((t) => t.id),
    completed: tasks.filter((t) => completedSet.has(t.id) && !dup.has(t.id)).map((t) => t.id),
    held: tasks.filter((t) => heldSet.has(t.id) && !dup.has(t.id)).map((t) => t.id),
  }
}

/** Changes only start and end of the tasks named in `moves`. */
export function applyShifts(tasks: Task[], moves: ShiftMove[]): Task[] {
  const by = new Map(moves.map((m) => [m.id, m]))
  return tasks.map((t) => {
    const m = by.get(t.id)
    return m ? { ...t, start: m.to.start, end: m.to.end } : t
  })
}
