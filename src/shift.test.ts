import { describe, expect, it } from 'vitest'
import { computeTaskSchedule, decideSave, isWorkingDay, workingDaysBetween } from './duration'
import { addDays, DEFAULT_SETTINGS, dependencyConflicts, parseDay, type DurationSettings, type Task } from './model'
import { applyShifts, movedLaterIds, planShifts } from './shift'

const MB = 1_048_576
// 2027-01-04 is a Monday.
const t = (id: string, start: string, end: string, dependsOn: string[] = [], extra: Partial<Task> = {}): Task => ({
  id, name: `Task ${id}`, start, end, progress: 0, dependsOn, fixedDates: true, ...extra,
})
const W: DurationSettings = { ...DEFAULT_SETTINGS }
const C: DurationSettings = { ...DEFAULT_SETTINGS, calendar: 'calendar' }
const range = (m: { to: { start: string; end: string } }) => `${m.to.start}..${m.to.end}`
const EMPTY = { moves: [], blocked: [], completed: [], held: [] }
const moveOf = (plan: ReturnType<typeof planShifts>, id: string) => plan.moves.find((m) => m.id === id)

describe('movedLaterIds', () => {
  it('lists only tasks present in both whose end is later', () => {
    const before = [t('a', '2027-01-04', '2027-01-08'), t('b', '2027-01-04', '2027-01-08'), t('c', '2027-01-04', '2027-01-08')]
    const after = [t('a', '2027-01-04', '2027-01-12'), t('b', '2027-01-04', '2027-01-06'), t('n', '2027-01-04', '2027-02-01')]
    expect(movedLaterIds(before, after)).toEqual(['a'])
  })
  it('ignores invalid dates', () => {
    expect(movedLaterIds([t('a', '2027-01-04', '')], [t('a', '2027-01-04', '2027-02-01')])).toEqual([])
    expect(movedLaterIds([t('a', '2027-01-04', '2027-01-05')], [t('a', '2027-01-04', 'x')])).toEqual([])
  })
})

describe('planShifts', () => {
  it('follows a chain, keeping each length (working days)', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-11', '2027-01-13', ['a']), // Mon-Wed, 3 days
      t('c', '2027-01-14', '2027-01-19', ['b']), // Thu-Tue, 4 days
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(range(moveOf(p, 'b')!)).toBe('2027-01-18..2027-01-20')
    expect(range(moveOf(p, 'c')!)).toBe('2027-01-21..2027-01-26')
    expect(p.blocked).toEqual([])
  })
  it('settles a diamond in one pass', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-08'),
      t('b', '2027-01-05', '2027-01-06', ['a']),
      t('c', '2027-01-05', '2027-01-12', ['a']),
      t('d', '2027-01-07', '2027-01-08', ['b', 'c']),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(range(moveOf(p, 'b')!)).toBe('2027-01-11..2027-01-12')
    expect(range(moveOf(p, 'c')!)).toBe('2027-01-11..2027-01-18')
    expect(moveOf(p, 'd')!.to.start).toBe('2027-01-19')
  })
  it('uses the latest end of all dependencies', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-08'),
      t('x', '2027-01-04', '2027-01-20'),
      t('b', '2027-01-05', '2027-01-06', ['a', 'x']),
    ]
    expect(moveOf(planShifts(tasks, ['a'], W), 'b')!.to.start).toBe('2027-01-21')
  })
  it('respects slack and stops the cascade at it', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-08'),
      t('b', '2027-01-11', '2027-01-12', ['a']),
      t('c', '2027-01-20', '2027-01-21', ['b']),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(p.moves).toEqual([])
    const tasks2 = tasks.map((x) => (x.id === 'a' ? { ...x, end: '2027-01-11' } : x))
    const p2 = planShifts(tasks2, ['a'], W)
    expect(p2.moves.map((m) => m.id)).toEqual(['b'])
    expect(range(p2.moves[0])).toBe('2027-01-12..2027-01-13')
  })
  it('handles weekend-spanning and weekend-only manual tasks', () => {
    const span = t('b', '2027-01-07', '2027-01-12', ['a']) // Thu-Tue: 4 working days
    const only = t('c', '2027-01-09', '2027-01-10', ['a']) // Sat-Sun: counts as 1
    const a = t('a', '2027-01-04', '2027-01-15')
    const p = planShifts([a, span, only], ['a'], W)
    expect(range(moveOf(p, 'b')!)).toBe('2027-01-18..2027-01-21')
    expect(range(moveOf(p, 'c')!)).toBe('2027-01-18..2027-01-18')
  })
  it('never ends earlier even for an odd weekend-bounded task', () => {
    const tasks = [t('a', '2027-01-04', '2027-01-09'), t('b', '2027-01-09', '2027-01-17', ['a'])]
    const m = moveOf(planShifts(tasks, ['a'], W), 'b')!
    expect(m.to.end >= '2027-01-17').toBe(true)
  })
  it('uses calendar days without weekend snapping', () => {
    const tasks = [t('a', '2027-01-04', '2027-01-08'), t('b', '2027-01-07', '2027-01-10', ['a'])]
    expect(range(moveOf(planShifts(tasks, ['a'], C), 'b')!)).toBe('2027-01-09..2027-01-12')
  })
  it('an up-to-date automatic task equals computeTaskSchedule and needs no recalculation', () => {
    const a = t('a', '2027-01-04', '2027-01-15')
    const auto = t('b', '2027-01-05', '2027-01-13', ['a'], {
      fixedDates: false, driveFolderId: 'f', driveStats: { fileCount: 1, totalBytes: 140 * MB, checkedAt: '' },
    })
    const base = computeTaskSchedule({ ...auto, start: '2027-01-05' }, W)!
    const upToDate = { ...auto, start: base.start, end: base.end }
    for (const s of [W, C]) {
      const sched = computeTaskSchedule({ ...upToDate, start: upToDate.start }, s)!
      const task = { ...upToDate, start: sched.start, end: sched.end }
      const p = planShifts([a, task], ['a'], s)
      const applied = applyShifts([a, task], p.moves)[1]
      expect(applied.start > task.start).toBe(true)
      const again = computeTaskSchedule(applied, s)!
      expect([applied.start, applied.end]).toEqual([again.start, again.end])
      expect(decideSave(applied, applied, s).recalculated).toBeNull()
    }
  })
  it('a stale automatic task keeps its stored length', () => {
    const a = t('a', '2027-01-04', '2027-01-15')
    // 140 MB at 20 MB/day would be 7 days, but it was left at 3 working days.
    const stale = t('b', '2027-01-11', '2027-01-13', ['a'], {
      fixedDates: false, driveFolderId: 'f', driveStats: { fileCount: 1, totalBytes: 140 * MB, checkedAt: '' },
    })
    const p = planShifts([a, stale], ['a'], W)
    expect(range(moveOf(p, 'b')!)).toBe('2027-01-18..2027-01-20')
    const applied = applyShifts([a, stale], p.moves)[1]
    expect(decideSave(applied, applied, W).recalculated).not.toBeNull()
  })
  it('never moves a task at 100% and its dependents use its unchanged end', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-08', ['a'], { progress: 100 }),
      t('c', '2027-01-11', '2027-01-12', ['b']),
    ]
    expect(planShifts(tasks, ['a'], W).moves).toEqual([])
  })
  it('flags started tasks only between 1 and 99%', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a'], { progress: 40 }),
      t('c', '2027-01-05', '2027-01-06', ['a'], { progress: 0 }),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(moveOf(p, 'b')!.started).toBe(true)
    expect(moveOf(p, 'c')!.started).toBe(false)
  })
  it('treats fixedDates as movable', () => {
    const tasks = [t('a', '2027-01-04', '2027-01-15'), t('b', '2027-01-05', '2027-01-06', ['a'], { fixedDates: true })]
    expect(planShifts(tasks, ['a'], W).moves).toHaveLength(1)
  })
  it('reports a cycle as blocked and leaves it and what lies behind it alone', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a', 'c']),
      t('c', '2027-01-05', '2027-01-06', ['b']),
      t('d', '2027-01-05', '2027-01-06', ['c']),
      t('e', '2027-01-05', '2027-01-06', ['a']),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(p.blocked).toEqual(['b', 'c'])
    expect(p.moves.map((m) => m.id)).toEqual(['e'])
  })
  it('reports a 100% task that overlaps a seed or a moved task, and only those', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a']),
      t('d1', '2027-01-05', '2027-01-06', ['a'], { progress: 100 }),
      t('d2', '2027-01-18', '2027-01-19', ['b'], { progress: 100 }),
      t('d3', '2027-02-10', '2027-02-11', ['a'], { progress: 100 }),
      t('d4', '2027-01-05', '2027-01-06', ['p'], { progress: 100 }),
      t('p', '2027-01-04', '2027-01-20'),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(p.moves.map((m) => m.id)).toEqual(['b'])
    expect(p.completed).toEqual(['d1', 'd2'])
    expect(p.held).toEqual([])
  })
  it('reports tasks held behind a cycle only when they overlap a changed dependency', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a', 'c']),
      t('c', '2027-01-05', '2027-01-06', ['b']),
      t('d', '2027-01-05', '2027-01-06', ['c']),
      t('e', '2027-01-05', '2027-01-06', ['a']),
      t('f', '2027-01-07', '2027-01-08', ['c', 'e']),
      t('g', '2027-03-01', '2027-03-02', ['c', 'a']),
      t('h', '2027-01-07', '2027-01-08', ['c'], { progress: 100 }),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(p.blocked).toEqual(['b', 'c'])
    expect(p.moves.map((m) => m.id)).toEqual(['e'])
    expect(p.held).toEqual(['f'])
    expect(p.completed).toEqual([])
    expect(planShifts(tasks.filter((x) => x.id !== 'f'), ['a'], W).held).toEqual([])
  })
  it('reports a 100% task behind a cycle as completed, not held', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a', 'c']),
      t('c', '2027-01-05', '2027-01-06', ['b']),
      t('h', '2027-01-07', '2027-01-08', ['c', 'a'], { progress: 100 }),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(p.completed).toEqual(['h'])
    expect(p.held).toEqual([])
    expect(p.moves).toEqual([])
  })
  it('reports the equal-day boundary but not the day after, for completed and held', () => {
    const base = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a', 'c']),
      t('c', '2027-01-05', '2027-01-06', ['b']),
    ]
    const at = planShifts([...base, t('done', '2027-01-15', '2027-01-16', ['a'], { progress: 100 }), t('hold', '2027-01-15', '2027-01-16', ['c', 'a'])], ['a'], W)
    expect(at.completed).toEqual(['done'])
    expect(at.held).toEqual(['hold'])
    const after = planShifts([...base, t('done', '2027-01-16', '2027-01-17', ['a'], { progress: 100 }), t('hold', '2027-01-16', '2027-01-17', ['c', 'a'])], ['a'], W)
    expect(after.completed).toEqual([])
    expect(after.held).toEqual([])
  })
  it('never moves or throws on tasks with duplicate ids', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a']),
      t('b', '2027-01-05', '2027-01-07', ['a']),
      t('c', '2027-01-05', '2027-01-06', ['a']),
      t('a', '2027-01-04', '2027-01-20'),
      t('d', '2027-01-10', '2027-01-11', ['b']),
    ]
    const p = planShifts(tasks, ['a', 'b'], W)
    expect(p.moves.map((m) => m.id)).toEqual(['c'])
    expect(p.blocked).toEqual([])
    expect(p.held).toEqual([])
    expect(p.completed).toEqual([])
    expect(planShifts([tasks[1], tasks[2]], ['b'], W)).toEqual(EMPTY)
  })
  it('reports a cycle only when one of its members overlaps a changed dependency', () => {
    const quiet = [t('a', '2027-01-04', '2027-01-15'), t('b', '2027-01-20', '2027-01-21', ['a', 'c']), t('c', '2027-01-20', '2027-01-21', ['b'])]
    expect(planShifts(quiet, ['a'], W)).toEqual(EMPTY)
    const noisy = quiet.map((x) => (x.id === 'b' ? { ...x, start: '2027-01-15' } : x))
    expect(planShifts(noisy, ['a'], W).blocked).toEqual(['b', 'c'])
  })
  it('reports a cycle when its seed member lengthens over another member', () => {
    const overlap = [t('x', '2027-01-05', '2027-01-12', ['y']), t('y', '2027-01-12', '2027-01-13', ['x'])]
    expect(planShifts(overlap, ['x'], W).blocked).toEqual(['x', 'y'])
    const clear = [t('x', '2027-01-05', '2027-01-06', ['y']), t('y', '2027-01-07', '2027-01-08', ['x'])]
    expect(planShifts(clear, ['x'], W)).toEqual(EMPTY)
    const self = [t('s', '2027-01-05', '2027-01-06', ['s'])]
    expect(planShifts(self, ['s'], W).blocked).toEqual(['s'])
  })
  it('reports only the affected one of two cycles, and the quiet one still holds what is behind it', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a', 'c']),
      t('c', '2027-01-05', '2027-01-06', ['b']),
      t('x', '2027-01-20', '2027-01-21', ['a', 'y']),
      t('y', '2027-01-20', '2027-01-21', ['x']),
      t('w', '2027-01-05', '2027-01-06', ['y', 'a']),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(p.blocked).toEqual(['b', 'c'])
    expect(p.moves).toEqual([])
    expect(p.held).toEqual(['w'])
  })
  it('reports overlapping cycles as one group when any member overlaps', () => {
    const mk = (bStart: string, dStart: string) => [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', bStart, '2027-01-21', ['a', 'c']),
      t('c', '2027-01-20', '2027-01-21', ['b', 'd']),
      t('d', dStart, '2027-01-21', ['c']),
    ]
    expect(planShifts(mk('2027-01-20', '2027-01-20'), ['a'], W)).toEqual(EMPTY)
    expect(planShifts(mk('2027-01-05', '2027-01-20'), ['a'], W).blocked).toEqual(['b', 'c', 'd'])
    const viaD = mk('2027-01-20', '2027-01-05').map((x) => (x.id === 'd' ? { ...x, dependsOn: ['c', 'a'] } : x))
    expect(planShifts(viaD, ['a'], W).blocked).toEqual(['b', 'c', 'd'])
  })
  it('handles a self-dependency', () => {
    const tasks = [t('a', '2027-01-04', '2027-01-15'), t('b', '2027-01-05', '2027-01-06', ['a', 'b'])]
    const p = planShifts(tasks, ['a'], W)
    expect(p.blocked).toEqual(['b'])
    expect(p.moves).toEqual([])
    expect(planShifts(tasks, ['b'], W).blocked).toEqual(['b'])
  })
  it('does not report a cycle unrelated to the edit', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('x', '2027-01-05', '2027-01-06', ['y']),
      t('y', '2027-01-05', '2027-01-06', ['x']),
    ]
    expect(planShifts(tasks, ['a'], W)).toEqual(EMPTY)
  })
  it('never throws on dangling ids, invalid dates or odd input', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-06', ['a', 'ghost']),
      t('c', 'bad', '2027-01-06', ['a']),
      t('d', '2027-01-05', '', ['a']),
      t('e', '2027-01-05', '2027-01-06', ['d']),
    ]
    const p = planShifts(tasks, ['a', 'nope'], W)
    expect(p.moves.map((m) => m.id)).toEqual(['b'])
    expect(planShifts(tasks, ['ghost'], W)).toEqual(EMPTY)
  })
  it('leaves an unrelated pre-existing conflict untouched', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-08'),
      t('p', '2027-01-04', '2027-01-20'),
      t('q', '2027-01-05', '2027-01-06', ['p']),
    ]
    expect(planShifts(tasks, ['a'], W).moves).toEqual([])
    expect(dependencyConflicts(tasks).has('q')).toBe(true)
  })
  it('does not move a downstream task whose overlap is with an untouched dependency only', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-08'),
      t('p', '2027-01-04', '2027-01-20'),
      t('q', '2027-01-21', '2027-01-22', ['a', 'p']),
      t('r', '2027-01-11', '2027-01-12', ['a']),
    ]
    const p = planShifts(tasks, ['a'], W)
    expect(p.moves).toEqual([])
    const tasks2 = tasks.map((x) => (x.id === 'q' ? { ...x, start: '2027-01-15', end: '2027-01-16' } : x))
    expect(planShifts(tasks2, ['a'], W).moves).toEqual([])
  })
  it('a seed downstream of another seed can move', () => {
    const tasks = [t('a', '2027-01-04', '2027-01-15'), t('b', '2027-01-11', '2027-01-20', ['a'])]
    const p = planShifts(tasks, ['a', 'b'], W)
    expect(moveOf(p, 'b')!.to.start).toBe('2027-01-18')
  })
  it('does nothing without seeds', () => {
    const tasks = [t('a', '2027-01-04', '2027-01-15'), t('b', '2027-01-05', '2027-01-06', ['a'])]
    expect(planShifts(tasks, [], W)).toEqual(EMPTY)
  })
  it('is idempotent', () => {
    const tasks = [
      t('a', '2027-01-04', '2027-01-15'),
      t('b', '2027-01-05', '2027-01-08', ['a']),
      t('c', '2027-01-06', '2027-01-08', ['b']),
    ]
    const once = applyShifts(tasks, planShifts(tasks, ['a'], W).moves)
    expect(planShifts(once, ['a', 'b', 'c'], W).moves).toEqual([])
  })
})

describe('applyShifts', () => {
  it('changes only start and end', () => {
    const b = t('b', '2027-01-05', '2027-01-06', ['a'], { notes: 'n', progress: 30, rateOverride: { size: 3 } })
    const out = applyShifts([t('a', '2027-01-04', '2027-01-15'), b], planShifts([t('a', '2027-01-04', '2027-01-15'), b], ['a'], W).moves)
    expect(out[1]).toEqual({ ...b, start: '2027-01-18', end: '2027-01-19' })
    expect(out[0]).toEqual(t('a', '2027-01-04', '2027-01-15'))
  })
  it('ignores unknown ids', () => {
    const tasks = [t('a', '2027-01-04', '2027-01-05')]
    const m = { id: 'zz', name: 'z', from: { start: 'x', end: 'y' }, to: { start: 'x', end: 'y' }, started: false }
    expect(applyShifts(tasks, [m])).toEqual(tasks)
  })
})

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

describe('property: random graphs', () => {
  it('keeps the rules on about 200 graphs', () => {
    for (let g = 0; g < 200; g++) {
      const r = rng(g + 1)
      const n = 2 + Math.floor(r() * 8)
      const settings = r() < 0.5 ? W : C
      const tasks: Task[] = []
      for (let i = 0; i < n; i++) {
        const start = addDays('2027-01-04', Math.floor(r() * 30))
        const end = addDays(start, Math.floor(r() * 10))
        const deps: string[] = []
        for (let j = 0; j < i; j++) if (r() < 0.3) deps.push(`t${j}`)
        tasks.push(t(`t${i}`, start, end, deps, { progress: r() < 0.15 ? 100 : r() < 0.3 ? 50 : 0 }))
      }
      const seed = tasks.map((x) => x.id).filter(() => r() < 0.3)
      const run = (ts: Task[]) => planShifts(ts, seed, settings)
      const plan = run(tasks)
      const shuffled = [...tasks].sort(() => r() - 0.5)
      const other = run(shuffled)
      const key2 = (p: typeof plan) => JSON.stringify([[...p.completed].sort(), [...p.held].sort(), [...p.blocked].sort()])
      const key = (p: typeof plan) => JSON.stringify([...p.moves].sort((x, y) => x.id.localeCompare(y.id)))
      expect(key(other)).toBe(key(plan))
      const after = applyShifts(tasks, plan.moves)
      for (const id of plan.completed) expect(tasks.find((x) => x.id === id)!.progress).toBe(100)
      for (const id of plan.held) expect(plan.blocked.includes(id) || plan.completed.includes(id)).toBe(false)
      expect(key2(other)).toBe(key2(plan))
      const byId = new Map(after.map((x) => [x.id, x]))
      for (const m of plan.moves) {
        const old = tasks.find((x) => x.id === m.id)!
        expect(m.to.start > old.start).toBe(true)
        expect(m.to.end >= old.end).toBe(true)
        expect(old.progress < 100).toBe(true)
        expect(plan.completed.includes(m.id) || plan.held.includes(m.id) || plan.blocked.includes(m.id)).toBe(false)
        if (settings.calendar === 'working') {
          expect(isWorkingDay(m.to.start)).toBe(true)
          if (m.to.end !== old.end) expect(workingDaysBetween(m.to.start, m.to.end)).toBe(Math.max(1, workingDaysBetween(old.start, old.end)))
        } else if (m.to.end !== old.end) {
          expect((parseDay(m.to.end) - parseDay(m.to.start)) / 86_400_000).toBe((parseDay(old.end) - parseDay(old.start)) / 86_400_000)
        }
        for (const d of old.dependsOn) expect(byId.get(d)!.end < byId.get(m.id)!.start).toBe(true)
      }
    }
  })
})
