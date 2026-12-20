import { describe, expect, it } from 'vitest'
import { formatBytes, formatDate, formatNumber, formatStamp, localDay, monthLabel, numberText, parseDecimal } from './format'

describe('formatNumber', () => {
  it('follows the language and honours grouping', () => {
    expect(formatNumber(180.4, 'en')).toBe('180.4')
    expect(formatNumber(180.4, 'it')).toBe('180,4')
    expect(formatNumber(1234567.5, 'en', { grouping: false })).toBe('1234567.5')
    expect(formatNumber(1234567.5, 'it', { grouping: false })).toBe('1234567,5')
    expect(formatNumber(12345, 'en')).toBe('12,345')
    expect(formatNumber(1234, 'it', { grouping: false })).toBe('1234')
  })
  it('limits fraction digits', () => {
    expect(formatNumber(1.23456, 'en', { maxFrac: 2 })).toBe('1.23')
    expect(formatNumber(0.1, 'en', { maxFrac: 20 })).toBe('0.1')
    expect(formatNumber(0.1 + 0.2, 'it', { maxFrac: 1 })).toBe('0,3')
  })
})

describe('formatDate and monthLabel', () => {
  it('shows 1 Feb 2027 in English, never purely numeric', () => {
    const d = formatDate('2027-02-01', 'en')
    expect(d).toBe('1 Feb 2027')
    expect(d).not.toMatch(/^\d{1,2}\/\d{1,2}\//)
  })
  it('keeps 01/02/2027 in Italian', () => {
    expect(formatDate('2027-02-01', 'it')).toBe('01/02/2027')
    expect(formatDate('2027-12-31', 'it')).toBe('31/12/2027')
  })
  it('returns text that is not a valid day as typed', () => {
    for (const lang of ['en', 'it'] as const) for (const bad of ['', 'nope', '2027-02-30']) expect(formatDate(bad, lang)).toBe(bad)
  })
  it('names all 12 months deterministically in both languages', () => {
    const en = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0')
      expect(formatDate(`2027-${mm}-01`, 'en')).toBe(`1 ${en[m - 1]} 2027`)
      expect(monthLabel(`2027-${mm}-01`, 'en')).toBe(`${en[m - 1]} 2027`)
      expect(formatDate(`2027-${mm}-09`, 'it')).toBe(`09/${mm}/2027`)
      expect(monthLabel(`2027-${mm}-01`, 'it')).toMatch(/^[a-z]{3} 2027$/)
    }
    expect(monthLabel('2027-09-01', 'it')).toBe('set 2027')
  })
  it('labels months in the language', () => {
    expect(monthLabel('2027-02-01', 'en')).toBe('Feb 2027')
    expect(monthLabel('2027-01-01', 'en')).toBe('Jan 2027')
    expect(monthLabel('2027-01-01', 'it')).toBe('gen 2027')
    expect(monthLabel('2027-02-01', 'it')).toBe('feb 2027')
  })
})

describe('formatBytes', () => {
  it('formats bytes with the language decimal mark', () => {
    expect(formatBytes(0, 'en')).toBe('0 B')
    expect(formatBytes(1536, 'en')).toBe('1.5 KB')
    expect(formatBytes(1536, 'it')).toBe('1,5 KB')
    expect(formatBytes(3 * 1024 ** 3, 'en')).toBe('3.0 GB')
    expect(formatBytes(3 * 1024 ** 3, 'it')).toBe('3,0 GB')
    expect(formatBytes(150 * 1024 ** 2, 'it')).toBe('150 MB')
  })
})

describe('parseDecimal', () => {
  it('accepts a comma or a point', () => {
    expect(parseDecimal('0,5')).toBe(0.5)
    expect(parseDecimal('0.5')).toBe(0.5)
    expect(parseDecimal(' 20 ')).toBe(20)
    expect(parseDecimal(',5')).toBe(0.5)
    expect(parseDecimal('.5')).toBe(0.5)
    expect(parseDecimal('5,')).toBe(5)
    expect(parseDecimal('1,000')).toBe(1)
  })
  it('rejects ambiguous or non-numeric text', () => {
    for (const bad of ['', '  ', '1,2,3', '1.2.3', '1,000.5', '1.000,5', 'abc', '1e3', '0x10', '-1', '+1', ',', '.', '1 2', '5 MB']) {
      expect(parseDecimal(bad), JSON.stringify(bad)).toBeNaN()
    }
  })
  it('round-trips tiny, huge and ordinary values in both languages', () => {
    const xs = [1e-21, 1.5e-10, 123e-25, 5e-324, 1e21, 1.5e22, 1.234e30, 1e300, 1.7976931348623157e308, 0.1, 20, 1234.5]
    for (const lang of ['en', 'it'] as const) {
      for (const x of xs) {
        const t = numberText(x, lang)
        expect(parseDecimal(t), `${lang} ${x} -> ${t}`).toBe(x)
        expect(t).toMatch(/^[\d.,]+$/)
      }
    }
    expect(numberText(1e-21, 'en')).toBe('0.000000000000000000001')
    expect(numberText(1e-21, 'it')).toBe('0,000000000000000000001')
  })
  it('reads back what numberText writes, in both languages', () => {
    const xs = [0, 1, 0.1, 0.5, 7.5, 20, 180.4, 1234.5678, 0.000001, 1e-7, 123456789.125, 1e15, 0.30000000000000004]
    for (let i = 1; i < 200; i++) xs.push(i * 0.37, i / 7, i * 1000.1)
    for (const lang of ['en', 'it'] as const) for (const x of xs) expect(parseDecimal(numberText(x, lang)), `${lang} ${x}`).toBe(x)
  })
})

describe('localDay and formatStamp (explicit zones, so the machine zone does not matter)', () => {
  const at = '2027-03-01T23:30:00.000Z'
  it('is the calendar day in the given zone, not the UTC day', () => {
    expect(localDay(at, 'UTC')).toBe('2027-03-01')
    expect(localDay(at, 'Pacific/Auckland')).toBe('2027-03-02')
    expect(localDay(at, 'America/Los_Angeles')).toBe('2027-03-01')
    expect(localDay('2027-03-01T00:30:00.000Z', 'America/Los_Angeles')).toBe('2027-02-28')
  })
  it('is shown in the language date style', () => {
    expect(formatStamp(at, 'it', 'Pacific/Auckland')).toBe('02/03/2027')
    expect(formatStamp(at, 'en', 'Pacific/Auckland')).toBe('2 Mar 2027')
    expect(formatStamp(at, 'en', 'UTC')).toBe('1 Mar 2027')
  })
  it('gives back text that is not a timestamp as it is', () => {
    expect(localDay('not a date', 'UTC')).toBeNull()
    expect(formatStamp('not a date', 'en', 'UTC')).toBe('not a date')
  })
  it('with no zone it uses the machine zone and equals what the platform says for that same instant', () => {
    const d = new Date(at)
    const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    expect(localDay(at)).toBe(expected)
  })
})
