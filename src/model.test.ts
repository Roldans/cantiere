import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, dependencyConflicts, durationDays, resolveSettings, type Task } from './model'
import { formatBytes } from './format'

const t = (id: string, extra: Partial<Task> = {}): Task => ({
  id, name: id, start: '2027-01-04', end: '2027-01-08', progress: 0, dependsOn: [], ...extra,
})

describe('formatBytes', () => {
  it('formats bytes', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB')
  })
})

describe('model', () => {
  it('counts inclusive days', () => {
    expect(durationDays({ start: '2027-01-04', end: '2027-01-04' })).toBe(1)
    expect(durationDays({ start: '2027-01-04', end: '2027-01-08' })).toBe(5)
  })

  it('flags a task that starts before its dependency ends', () => {
    const a = t('a', { end: '2027-01-10' })
    const b = t('b', { start: '2027-01-09', dependsOn: ['a'] })
    const c = t('c', { start: '2027-01-11', dependsOn: ['a'] })
    const bad = dependencyConflicts([a, b, c])
    expect(bad.has('b')).toBe(true)
    expect(bad.has('c')).toBe(false)
  })
})

describe('resolveSettings', () => {
  it('uses defaults when nothing is stored', () => {
    expect(resolveSettings({})).toEqual(DEFAULT_SETTINGS)
  })
  it('merges a partial object', () => {
    const s = resolveSettings({ settings: { measure: 'fileCount', minDays: 3 } })
    expect(s.measure).toBe('fileCount')
    expect(s.minDays).toBe(3)
    expect(s.ratePerDay).toEqual({ size: 20, fileCount: 20 })
  })
  it('sanitises bad values', () => {
    const bad = { measure: 'pages', calendar: 'x', rounding: 7, minDays: 0.5, ratePerDay: { size: -1, fileCount: NaN } }
    expect(resolveSettings({ settings: bad as never })).toEqual(DEFAULT_SETTINGS)
    expect(resolveSettings({ settings: { minDays: 2.5 } }).minDays).toBe(1)
    expect(resolveSettings({ settings: { ratePerDay: { size: 0, fileCount: 5 } } }).ratePerDay).toEqual({ size: 20, fileCount: 5 })
  })
})
