import { describe, expect, it } from 'vitest'
import { BAR_MAX, BAR_MIN, barHeights, folderScore, formatBytes } from './sizing'
import { dependencyConflicts, durationDays, type Task } from './model'

const t = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  name: id,
  start: '2027-01-04',
  end: '2027-01-08',
  progress: 0,
  dependsOn: [],
  ...extra,
})
const stats = (fileCount: number, totalBytes: number) => ({ fileCount, totalBytes, checkedAt: '' })

describe('sizing', () => {
  it('gives unlinked tasks the minimum height', () => {
    const h = barHeights([t('a'), t('b')])
    expect(h.get('a')).toBe(BAR_MIN)
    expect(h.get('b')).toBe(BAR_MIN)
  })

  it('gives the biggest folder the maximum and grows with files and size', () => {
    const h = barHeights([
      t('small', { driveStats: stats(10, 5e6) }),
      t('big', { driveStats: stats(400, 3e9) }),
      t('none'),
    ])
    expect(h.get('big')).toBe(BAR_MAX)
    expect(h.get('small')!).toBeGreaterThan(BAR_MIN)
    expect(h.get('small')!).toBeLessThan(BAR_MAX)
    expect(folderScore(stats(20, 0))).toBeGreaterThan(folderScore(stats(10, 0)))
    expect(folderScore(stats(10, 2e9))).toBeGreaterThan(folderScore(stats(10, 1e6)))
  })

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
