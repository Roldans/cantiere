import { describe, expect, it } from 'vitest'
import { computeDays, roundDays } from '../duration'
import { DEFAULT_SETTINGS, type DurationSettings, type Task } from '../model'
import { formatCalc } from './calc'
import { parseDecimal } from './format'
import type { Lang } from './index'

const MB = 1_048_576
const task = (extra: Partial<Task> = {}): Task => ({
  id: 'a', name: 'a', start: '2027-01-04', end: '2027-01-04', progress: 0, dependsOn: [],
  driveFolderId: 'f', fixedDates: false, driveStats: { fileCount: 10, totalBytes: 180 * MB, checkedAt: '' }, ...extra,
})
const S = (extra: Partial<DurationSettings> = {}): DurationSettings => ({ ...DEFAULT_SETTINGS, ...extra })
const stats = (fileCount: number, totalBytes: number) => task({ driveStats: { fileCount, totalBytes, checkedAt: '' } })

describe('pages', () => {
  it('uses page wording in both languages', () => {
    const t = stats(3, MB)
    const counted = { ...t, driveStats: { ...t.driveStats!, pdf: { pages: 45, files: 3, unreadable: 0 } } }
    expect(formatCalc(counted, S({ measure: 'pages' }), 'en')).toBe('45 pages / 10 pages per day = 5 working days')
    expect(formatCalc(counted, S({ measure: 'pages' }), 'it')).toBe('45 pagine / 10 pagine al giorno = 5 giorni lavorativi')
    expect(formatCalc(t, S({ measure: 'pages' }), 'en')).toBeNull()
  })
})

describe('formatCalc (Italian, as before)', () => {
  it('formats the reference example', () => {
    expect(formatCalc(task(), S(), 'it')).toBe('180 MB / 20 MB al giorno = 9 giorni lavorativi')
  })
  it('uses singular and calendar wording', () => {
    const one = stats(1, 20 * MB)
    expect(formatCalc(one, S(), 'it')).toBe('20 MB / 20 MB al giorno = 1 giorno lavorativo')
    expect(formatCalc(task(), S({ calendar: 'calendar' }), 'it')).toBe('180 MB / 20 MB al giorno = 9 giorni di calendario')
    expect(formatCalc(one, S({ calendar: 'calendar' }), 'it')).toBe('20 MB / 20 MB al giorno = 1 giorno di calendario')
  })
  it('uses file wording for the file count measure', () => {
    expect(formatCalc(stats(45, MB), S({ measure: 'fileCount' }), 'it')).toBe('45 file / 20 file al giorno = 3 giorni lavorativi')
  })
  it('never shows numbers that contradict the result', () => {
    expect(formatCalc(stats(1, Math.round(180.4 * MB)), S(), 'it')).toBe('180,4 MB / 20 MB al giorno = 10 giorni lavorativi')
    const text = formatCalc(stats(1, 180 * MB + 1), S(), 'it')!
    expect(text).toContain('= 10 giorni')
    expect(text.startsWith('180 MB')).toBe(false)
  })
  it('explains when the minimum decides', () => {
    expect(formatCalc(stats(1, 5 * MB), S({ minDays: 3 }), 'it')).toBe('5 MB / 20 MB al giorno: meno del minimo, quindi 3 giorni lavorativi (minimo)')
    expect(formatCalc(stats(0, 0), S(), 'it')).toBe('0 MB / 20 MB al giorno: meno del minimo, quindi 1 giorno lavorativo (minimo)')
  })
  it('the one-byte overshoot case', () => {
    const line = formatCalc(stats(1, 2000 * MB + 1), S(), 'it')!
    expect(line).toContain('101 giorni')
    expect(line).not.toMatch(/^2000 MB/)
  })
  it('returns null when unscanned', () => {
    expect(formatCalc(task({ driveStats: undefined }), S(), 'it')).toBeNull()
  })
})

describe('formatCalc (English)', () => {
  it('formats the reference example', () => {
    expect(formatCalc(task(), S(), 'en')).toBe('180 MB / 20 MB per day = 9 working days')
  })
  it('uses singular and calendar wording', () => {
    const one = stats(1, 20 * MB)
    expect(formatCalc(one, S(), 'en')).toBe('20 MB / 20 MB per day = 1 working day')
    expect(formatCalc(task(), S({ calendar: 'calendar' }), 'en')).toBe('180 MB / 20 MB per day = 9 calendar days')
    expect(formatCalc(one, S({ calendar: 'calendar' }), 'en')).toBe('20 MB / 20 MB per day = 1 calendar day')
  })
  it('uses file wording for the file count measure', () => {
    expect(formatCalc(stats(45, MB), S({ measure: 'fileCount' }), 'en')).toBe('45 files / 20 files per day = 3 working days')
  })
  it('pluralises the file unit by the shown value and by the rate separately', () => {
    const one = (rate: number) => S({ measure: 'fileCount', ratePerDay: { size: 20, fileCount: rate, pages: 10 } })
    expect(formatCalc(stats(1, MB), one(1), 'en')).toBe('1 file / 1 file per day = 1 working day')
    expect(formatCalc(stats(1, MB), one(20), 'en')).toBe('1 file / 20 files per day = 1 working day')
    expect(formatCalc(stats(40, MB), one(1), 'en')).toBe('40 files / 1 file per day = 40 working days')
    expect(formatCalc(stats(1, MB), one(1), 'it')).toBe('1 file / 1 file al giorno = 1 giorno lavorativo')
    expect(formatCalc(stats(1, MB), one(1.5), 'en')).toContain('/ 1.5 files per day')
  })
  it('uses a decimal point and explains the minimum', () => {
    expect(formatCalc(stats(1, Math.round(180.4 * MB)), S(), 'en')).toBe('180.4 MB / 20 MB per day = 10 working days')
    expect(formatCalc(stats(1, 5 * MB), S({ minDays: 3 }), 'en')).toBe('5 MB / 20 MB per day: below the minimum, so 3 working days (minimum)')
    expect(formatCalc(stats(0, 0), S(), 'en')).toBe('0 MB / 20 MB per day: below the minimum, so 1 working day (minimum)')
  })
  it('shows a decimal rate and large day counts without grouping', () => {
    expect(formatCalc(stats(1, 30 * MB), S({ ratePerDay: { size: 7.5, fileCount: 20, pages: 10 } }), 'en')).toBe('30 MB / 7.5 MB per day = 4 working days')
    expect(formatCalc(stats(1, 30 * MB), S({ ratePerDay: { size: 7.5, fileCount: 20, pages: 10 } }), 'it')).toBe('30 MB / 7,5 MB al giorno = 4 giorni lavorativi')
    expect(formatCalc(stats(1, 2_000_000 * MB), S(), 'en')).toContain('= 36500 working days')
  })
})

describe('the shown number never contradicts the days, in both languages', () => {
  const rounding = ['up', 'nearest', 'down'] as const
  const cases: { value: number; rate: number }[] = [
    { value: 180, rate: 20 }, { value: 0.3, rate: 0.1 }, { value: 0.7, rate: 0.1 }, { value: 2.5, rate: 1 }, { value: 0.25, rate: 0.1 },
    { value: 180.4, rate: 20 }, { value: 2000 + 1 / MB, rate: 20 }, { value: 4.5, rate: 1.5 }, { value: 100, rate: 3 },
  ]
  let seed = 12345
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  for (let i = 0; i < 200; i++) cases.push({ value: Math.round(rnd() * 1e6) / 1e3, rate: [0.1, 0.5, 1, 3, 7.5, 20, 33.3][Math.floor(rnd() * 7)] })

  it('parsing the value back gives the printed days', () => {
    for (const lang of ['en', 'it'] as Lang[]) {
      for (const { value, rate } of cases) {
        for (const r of rounding) {
          for (const minDays of [1, 3]) {
            const t = task({ driveStats: { fileCount: 1, totalBytes: Math.round(value * MB), checkedAt: '' }, rateOverride: { size: rate } })
            const s = S({ rounding: r, minDays })
            const exact = t.driveStats!.totalBytes / MB
            const days = computeDays(exact, rate, r, minDays)
            const line = formatCalc(t, s, lang)!
            const m = /^(\S+) MB \/ (\S+) MB .*?(\d+) (?:working|calendar|giorn)/.exec(line)!
            expect(m, line).not.toBeNull()
            const shown = parseDecimal(m[1])
            expect(Number(m[3]), line).toBe(days)
            expect(roundDays(shown, parseDecimal(m[2]), r), `${lang} ${r} ${line}`).toBe(roundDays(exact, rate, r))
          }
        }
      }
    }
  })
})
