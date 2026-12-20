import { describe, expect, it } from 'vitest'
import {
  addWorkingDays, computeDays, changeStart, computeTaskSchedule, decideSave, toggleFixedDates, roundDays, effectiveRate, describeCalc, isAutomatic, isWorkingDay,
  isCompleted, measureValue, nextWorkingDay, recomputeSchedules, workingDaysBetween,
} from './duration'
import { DEFAULT_SETTINGS, type DurationSettings, type Task } from './model'
import { sampleProject } from './sample'
import { dependencyConflicts } from './model'

const MB = 1_048_576
const task = (extra: Partial<Task> = {}): Task => ({
  id: 'a', name: 'a', start: '2027-01-04', end: '2027-01-04', progress: 0, dependsOn: [],
  driveFolderId: 'f', fixedDates: false, driveStats: { fileCount: 10, totalBytes: 180 * MB, checkedAt: '' }, ...extra,
})
const S = (extra: Partial<DurationSettings> = {}): DurationSettings => ({ ...DEFAULT_SETTINGS, ...extra })
// 2027-01-04 is a Monday.

describe('working days', () => {
  it('identifies weekends', () => {
    expect(isWorkingDay('2027-01-08')).toBe(true) // Friday
    expect(isWorkingDay('2027-01-09')).toBe(false)
    expect(isWorkingDay('2027-01-10')).toBe(false)
  })
  it('snaps to the next working day', () => {
    expect(nextWorkingDay('2027-01-04')).toBe('2027-01-04')
    expect(nextWorkingDay('2027-01-09')).toBe('2027-01-11')
    expect(nextWorkingDay('2027-01-10')).toBe('2027-01-11')
  })
  it('adds inclusive working days', () => {
    expect(addWorkingDays('2027-01-04', 1)).toBe('2027-01-04')
    expect(addWorkingDays('2027-01-04', 5)).toBe('2027-01-08')
    expect(addWorkingDays('2027-01-04', 6)).toBe('2027-01-11')
    expect(addWorkingDays('2027-01-04', 9)).toBe('2027-01-14') // Thursday of the following week
    expect(addWorkingDays('2027-01-09', 1)).toBe('2027-01-11')
    expect(addWorkingDays('2027-01-08', 2)).toBe('2027-01-11')
  })
  it('crosses month, year and leap day', () => {
    expect(addWorkingDays('2027-12-30', 3)).toBe('2028-01-03')
    expect(addWorkingDays('2028-02-28', 2)).toBe('2028-02-29') // Monday + Tuesday (leap day)
    expect(addWorkingDays('2028-02-29', 3)).toBe('2028-03-02')
    expect(addWorkingDays('2027-01-29', 2)).toBe('2027-02-01')
  })
  it('handles huge spans quickly', () => {
    expect(addWorkingDays('2027-01-04', 36_500)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
  it('counts working days between', () => {
    expect(workingDaysBetween('2027-01-04', '2027-01-08')).toBe(5)
    expect(workingDaysBetween('2027-01-04', '2027-01-14')).toBe(9)
    expect(workingDaysBetween('2027-01-09', '2027-01-10')).toBe(0)
    expect(workingDaysBetween('2027-01-08', '2027-01-04')).toBe(0)
    expect(workingDaysBetween('2027-01-04', addWorkingDays('2027-01-04', 123))).toBe(123)
  })
})

describe('computeDays', () => {
  it('applies the formula and the rounding modes', () => {
    expect(computeDays(180, 20, 'up', 1)).toBe(9)
    expect(computeDays(181, 20, 'up', 1)).toBe(10)
    expect(computeDays(181, 20, 'nearest', 1)).toBe(9)
    expect(computeDays(190, 20, 'nearest', 1)).toBe(10)
    expect(computeDays(199, 20, 'down', 1)).toBe(9)
  })
  it('ignores floating point noise', () => {
    expect(computeDays(0.3, 0.1, 'up', 1)).toBe(3)
    expect(computeDays(0.7, 0.1, 'up', 1)).toBe(7)
    expect(computeDays(180 * MB / MB + 1e-14, 20, 'up', 1)).toBe(9)
  })
  it('respects the minimum and zero size', () => {
    expect(computeDays(0, 20, 'up', 1)).toBe(1)
    expect(computeDays(5, 20, 'down', 2)).toBe(2)
    expect(computeDays(100, 20, 'up', 7)).toBe(7)
  })
  it('does not overflow on absurd input', () => {
    expect(computeDays(1e300, 1e-300, 'up', 1)).toBeLessThanOrEqual(36_500)
  })
})

describe('rates and measures', () => {
  it('reads values per measure, null when unscanned', () => {
    expect(measureValue(task(), 'size')).toBe(180)
    expect(measureValue(task(), 'fileCount')).toBe(10)
    expect(measureValue({ driveStats: undefined }, 'size')).toBeNull()
  })
  it('pages: ten a day by default; a folder whose pages were never counted keeps its dates', () => {
    const counted = { ...task().driveStats!, pdf: { pages: 45, files: 3, unreadable: 0 } }
    const s = S({ measure: 'pages' })
    expect(computeTaskSchedule(task({ driveStats: counted }), s)!.days).toBe(5)
    expect(measureValue(task(), 'pages')).toBeNull()
    expect(computeTaskSchedule(task(), s)).toBeNull()
    expect(decideSave(task(), null, s)).toEqual({ task: task(), recalculated: null })
    expect(recomputeSchedules([task()], s).changed).toBe(0)
    expect(describeCalc(task(), s)).toBeNull()
  })
  it('resolves default and per-task override per measure', () => {
    const s = S({ ratePerDay: { size: 30, fileCount: 4, pages: 10 } })
    expect(effectiveRate(task(), s)).toBe(30)
    expect(effectiveRate(task({ rateOverride: { size: 60 } }), s)).toBe(60)
    expect(effectiveRate(task({ rateOverride: { size: 60 } }), { ...s, measure: 'fileCount' })).toBe(4)
    expect(effectiveRate(task({ rateOverride: { size: -5 } }), s)).toBe(30)
  })
  it('keeps rates separate when the measure is switched', () => {
    const t = task()
    const size = computeTaskSchedule(t, S())!
    const files = computeTaskSchedule(t, S({ measure: 'fileCount' }))!
    expect(size.days).toBe(9) // 180 MB / 20
    expect(files.days).toBe(1) // 10 files / 20, min 1
    const custom = S({ measure: 'fileCount', ratePerDay: { size: 20, fileCount: 2, pages: 10 } })
    expect(computeTaskSchedule(t, custom)!.days).toBe(5)
    expect(computeTaskSchedule(t, { ...custom, measure: 'size' })!.days).toBe(9)
  })
})

describe('computeTaskSchedule', () => {
  it('skips weekends in working mode', () => {
    expect(computeTaskSchedule(task(), S())).toEqual({ start: '2027-01-04', end: '2027-01-14', days: 9 })
  })
  it('snaps a weekend start to Monday', () => {
    expect(computeTaskSchedule(task({ start: '2027-01-09' }), S())).toEqual({ start: '2027-01-11', end: '2027-01-21', days: 9 })
  })
  it('uses calendar days in calendar mode without snapping', () => {
    expect(computeTaskSchedule(task({ start: '2027-01-09' }), S({ calendar: 'calendar' }))).toEqual({
      start: '2027-01-09', end: '2027-01-17', days: 9,
    })
  })
  it('crosses the year boundary', () => {
    expect(computeTaskSchedule(task({ start: '2027-12-29' }), S({ calendar: 'calendar' }))!.end).toBe('2028-01-06')
  })
  it('only applies to automatic tasks', () => {
    expect(isAutomatic(task())).toBe(true)
    expect(isAutomatic(task({ fixedDates: true }))).toBe(false)
    expect(isAutomatic(task({ driveStats: undefined }))).toBe(false)
    expect(isAutomatic(task({ driveFolderId: undefined }))).toBe(false)
    expect(computeTaskSchedule(task({ fixedDates: true }), S())).toBeNull()
  })
})

describe('describeCalc', () => {
  it('describes the reference example', () => {
    expect(describeCalc(task(), S())).toEqual({ measure: 'size', value: 180, valueDigits: 0, rate: 20, days: 9, belowMin: false, calendar: 'working' })
  })
  it('keeps the fewest digits that still round to the same days', () => {
    const t = task({ driveStats: { fileCount: 1, totalBytes: Math.round(180.4 * MB), checkedAt: '' } })
    expect(describeCalc(t, S())).toMatchObject({ value: 180.4, valueDigits: 1, days: 10 })
    const tiny = task({ driveStats: { fileCount: 1, totalBytes: 180 * MB + 1, checkedAt: '' } })
    const c = describeCalc(tiny, S())!
    expect(c.days).toBe(10)
    expect(c.valueDigits).toBeGreaterThan(0)
    expect(roundDays(c.value, c.rate, 'up')).toBe(10)
  })
  it('flags when the minimum decides and uses the file count for that measure', () => {
    const small = task({ driveStats: { fileCount: 1, totalBytes: 5 * MB, checkedAt: '' } })
    expect(describeCalc(small, S({ minDays: 3 }))).toMatchObject({ value: 5, days: 3, belowMin: true })
    const zero = task({ driveStats: { fileCount: 0, totalBytes: 0, checkedAt: '' } })
    expect(describeCalc(zero, S())).toMatchObject({ value: 0, days: 1, belowMin: true })
    const files = task({ driveStats: { fileCount: 45, totalBytes: MB, checkedAt: '' } })
    expect(describeCalc(files, S({ measure: 'fileCount', calendar: 'calendar' }))).toMatchObject({ measure: 'fileCount', value: 45, rate: 20, days: 3, calendar: 'calendar' })
  })
  it('returns null when unscanned', () => {
    expect(describeCalc(task({ driveStats: undefined }), S())).toBeNull()
  })
  it('reports the same days as the schedule', () => {
    expect(describeCalc(task(), S())!.days).toBe(computeTaskSchedule(task(), S())!.days)
  })
})

describe('recomputeSchedules', () => {
  it('touches only automatic tasks', () => {
    const auto = task({ id: 'auto' })
    const fixed = task({ id: 'fixed', fixedDates: true, start: '2027-01-04', end: '2027-01-05' })
    const plain = task({ id: 'plain', driveFolderId: undefined, driveStats: undefined, end: '2027-01-06' })
    const unscanned = task({ id: 'un', driveStats: undefined, end: '2027-01-07' })
    const r = recomputeSchedules([auto, fixed, plain, unscanned], S())
    expect(r.changed).toBe(1)
    expect(r.tasks[0].end).toBe('2027-01-14')
    expect(r.tasks[1]).toBe(fixed)
    expect(r.tasks[2]).toBe(plain)
    expect(r.tasks[3]).toBe(unscanned)
  })
  it('reports no change when dates already match', () => {
    const auto = task({ end: '2027-01-14' })
    expect(recomputeSchedules([auto], S()).changed).toBe(0)
  })
  it('leaves a completed task untouched and uncounted', () => {
    const done = task({ id: 'done', progress: 100, end: '2027-01-08' })
    const r = recomputeSchedules([done], S())
    expect(r.changed).toBe(0)
    expect(r.tasks[0]).toBe(done)
    expect(recomputeSchedules([task({ progress: 120, end: '2027-01-08' })], S()).changed).toBe(0)
  })
  it('counts only the non-completed tasks of a mixed list', () => {
    const done = task({ id: 'done', progress: 100, end: '2027-01-08' })
    const open = task({ id: 'open', progress: 40, end: '2027-01-08' })
    const r = recomputeSchedules([done, open], S())
    expect(r.changed).toBe(1)
    expect(r.tasks[0]).toBe(done)
    expect(r.tasks[1].end).toBe('2027-01-14')
  })
  it('still recalculates a task at 99%', () => {
    const r = recomputeSchedules([task({ progress: 99, end: '2027-01-08' })], S())
    expect(r.changed).toBe(1)
    expect(r.tasks[0].end).toBe('2027-01-14')
  })
  it('isCompleted is true only for a number >= 100', () => {
    expect(isCompleted({ progress: 100 })).toBe(true)
    expect(isCompleted({ progress: 99 })).toBe(false)
    expect(isCompleted({ progress: undefined as unknown as number })).toBe(false)
  })
})

describe('completed tasks and explicit recalculation', () => {
  const done = task({ progress: 100, start: '2027-01-04', end: '2027-01-08' })
  it('computeTaskSchedule still works for a completed task', () => {
    expect(computeTaskSchedule(done, S())).toEqual({ start: '2027-01-04', end: '2027-01-14', days: 9 })
  })
  it('decideSave on a completed task still offers the recalculation', () => {
    const d = decideSave({ ...done, name: 'x' }, done, S())
    expect(d.task.end).toBe('2027-01-08')
    expect(d.recalculated).toEqual({ start: '2027-01-04', end: '2027-01-14', days: 9 })
  })
  it('decideSave recomputes a completed task after an explicit start change', () => {
    expect(decideSave({ ...done, start: '2027-01-05' }, done, S()).task.end).toBe('2027-01-15')
  })
  it('a task going from 100 to 90 keeps its stored dates on save', () => {
    const d = decideSave({ ...done, progress: 90 }, done, S())
    expect(d.task.start).toBe('2027-01-04')
    expect(d.task.end).toBe('2027-01-08')
  })
})

describe('sample project', () => {
  it('has no dependency conflicts whatever the weekday and matches its folders', () => {
    for (let i = 0; i < 14; i++) {
      const today = new Date(Date.UTC(2027, 0, 4 + i)).toISOString().slice(0, 10)
      const p = sampleProject('en', today)
      expect(dependencyConflicts(p.tasks).size).toBe(0)
      const linked = p.tasks.filter((x) => x.driveFolderId)
      expect(linked.length).toBeGreaterThan(0)
      for (const x of linked) {
        expect(x.fixedDates).toBe(false)
        expect(isAutomatic(x)).toBe(true)
        expect(recomputeSchedules([x], S()).changed).toBe(0)
      }
      for (const x of p.tasks) expect(isWorkingDay(x.start)).toBe(true)
    }
  })
})

describe('empty or invalid start (finding 1)', () => {
  it('never throws and leaves the task alone', () => {
    for (const start of ['', 'nope', '2027-02-30']) {
      const t = task({ start })
      expect(() => computeTaskSchedule(t, S())).not.toThrow()
      expect(computeTaskSchedule(t, S())).toBeNull()
      const r = recomputeSchedules([t], S())
      expect(r.changed).toBe(0)
      expect(r.tasks[0]).toBe(t)
      expect(() => decideSave(t, task(), S())).not.toThrow()
      expect(describeCalc(t, S())).toMatchObject({ value: 180 })
    }
  })
})

describe('decideSave (finding 2)', () => {
  const stored = task({ start: '2027-01-04', end: '2027-01-08' }) // settings would give 9 working days
  it('keeps stored dates when only name/progress/notes changed', () => {
    const d = decideSave({ ...stored, name: 'x', progress: 40, notes: 'n' }, stored, S())
    expect(d.task.start).toBe('2027-01-04')
    expect(d.task.end).toBe('2027-01-08')
    expect(d.recalculated).toEqual({ start: '2027-01-04', end: '2027-01-14', days: 9 })
  })
  it('recomputes when the start, the rate or the pinning changed', () => {
    expect(decideSave({ ...stored, start: '2027-01-05' }, stored, S()).task.end).toBe('2027-01-15')
    expect(decideSave({ ...stored, rateOverride: { size: 60 } }, stored, S()).task.end).toBe('2027-01-06')
    const pinned = { ...stored, fixedDates: true }
    expect(decideSave({ ...pinned, fixedDates: false }, pinned, S()).task.end).toBe('2027-01-14')
  })
  it('a change reverted to the original behaves as unchanged', () => {
    const d = decideSave({ ...stored, start: '2027-01-04', rateOverride: undefined }, stored, S())
    expect(d.task.end).toBe('2027-01-08')
  })
  it('a brand-new automatic task is computed; reports nothing when dates already match', () => {
    expect(decideSave({ ...stored, end: '2027-01-04' }, null, S()).task.end).toBe('2027-01-14')
    const ok = task({ end: '2027-01-14' })
    expect(decideSave(ok, ok, S()).recalculated).toBeNull()
  })
  it('does not touch non-automatic tasks', () => {
    const t = task({ fixedDates: true })
    expect(decideSave(t, t, S())).toEqual({ task: t, recalculated: null })
  })
})

describe('rounding boundaries (finding 5)', () => {
  const rates = [1, 3, 20, 0.1, 7.5, 1000]
  it('counts a single genuine extra byte in up mode at several ratios', () => {
    for (const rate of rates) {
      for (const days of [1, 9, 100, 1000, 20000]) {
        const mb = days * rate
        expect(roundDays(mb, rate, 'up')).toBe(days)
        expect(roundDays(mb + 1 / MB, rate, 'up')).toBe(days + 1)
        expect(roundDays(mb + 190 / MB, rate, 'up')).toBe(days + 1)
        expect(roundDays(mb - 1 / MB, rate, 'down')).toBe(days - 1)
        expect(roundDays(mb, rate, 'down')).toBe(days)
      }
    }
  })
  it('180 MB + 190 bytes and 1 byte at ratio ~100', () => {
    expect(computeDays(180 + 190 / MB, 20, 'up', 1)).toBe(10)
    expect(computeDays(2000 + 1 / MB, 20, 'up', 1)).toBe(101)
  })
  it('ignores float noise', () => {
    expect(roundDays(0.3, 0.1, 'up')).toBe(3)
    expect(roundDays(0.3, 0.1, 'down')).toBe(3)
    expect(roundDays(0.7, 0.1, 'up')).toBe(7)
  })
  it('nearest treats exact .5 ties consistently despite noise', () => {
    expect(roundDays(0.25, 0.1, 'nearest')).toBe(3)
    expect(roundDays(0.35, 0.1, 'nearest')).toBe(4)
    expect(roundDays(0.45, 0.1, 'nearest')).toBe(5)
    expect(roundDays(2.5, 1, 'nearest')).toBe(3)
    expect(roundDays(10 * 0.15, 0.1, 'nearest')).toBe(15)
    expect(roundDays(2.4999, 1, 'nearest')).toBe(2)
  })
  it('the calc line never contradicts the result for a one-byte overshoot', () => {
    const t = task({ driveStats: { fileCount: 1, totalBytes: 2000 * MB + 1, checkedAt: '' } })
    const c = describeCalc(t, S())!
    expect(c.days).toBe(101)
    expect(c.value).not.toBe(2000)
    expect(roundDays(c.value, c.rate, 'up')).toBe(101)
  })
})

describe('review fixes', () => {
  it('reverting start on an automatic task restores the stored end', () => {
    const orig = task({ start: '2027-01-04', end: '2027-01-12' })
    let d = changeStart(orig, '2027-02-01')
    d = changeStart(d, '2027-01-04')
    expect(d.end).toBe('2027-01-12')
    const r = decideSave(d, orig, S())
    expect(r.task.end).toBe('2027-01-12')
  })
  it('a manual task still keeps end >= start', () => {
    const t = task({ fixedDates: true, start: '2027-01-04', end: '2027-01-06' })
    expect(changeStart(t, '2027-01-10').end).toBe('2027-01-10')
  })
  it('recalculated dates applied to the draft are the ones saved', () => {
    const orig = task({ start: '2027-01-04', end: '2027-01-05' })
    const stale = decideSave(orig, orig, S()).recalculated!
    const d = { ...orig, start: stale.start, end: stale.end }
    expect(decideSave(d, orig, S()).task).toMatchObject({ start: stale.start, end: stale.end })
  })
  it('re-ticking Date fisse restores the manual dates, including typed ones', () => {
    const manual = task({ fixedDates: true, start: '2027-01-04', end: '2027-01-30' })
    const off = toggleFixedDates(manual, manual, false, null)
    const view = decideSave(off.draft, manual, S()).task
    expect(toggleFixedDates(off.draft, view, true, off.remembered).draft)
      .toMatchObject({ start: '2027-01-04', end: '2027-01-30', fixedDates: true })
    const typed = { ...manual, start: '2027-03-01', end: '2027-03-09' }
    const off2 = toggleFixedDates(typed, typed, false, null)
    expect(toggleFixedDates(off2.draft, decideSave(off2.draft, manual, S()).task, true, off2.remembered).draft)
      .toMatchObject({ start: '2027-03-01', end: '2027-03-09' })
  })
  it('ticking Date fisse on an automatic task pins the displayed dates', () => {
    const auto = task({ start: '2027-01-04', end: '2027-01-05' })
    const view = decideSave(auto, null, S()).task
    expect(toggleFixedDates(auto, view, true, null).draft).toMatchObject({ start: view.start, end: view.end, fixedDates: true })
  })
  it('rate override comparison ignores key order', () => {
    const a = task({ rateOverride: { fileCount: 3, size: 5 } })
    const b = task({ rateOverride: { size: 5, fileCount: 3 } })
    const r = decideSave({ ...b, start: a.start, end: '2027-02-02' }, a, S())
    expect(r.task.end).toBe('2027-02-02')
  })
})
