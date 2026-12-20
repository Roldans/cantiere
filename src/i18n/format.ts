import { isIsoDay } from '../model'
import { langEntry, type Lang } from './index'

// Pure locale formatting and parsing. All user-visible numbers and dates go through here.

export interface NumberOpts {
  /** Most fraction digits shown. Default 3. */
  maxFrac?: number
  /** Fewest fraction digits shown. Default 0. */
  minFrac?: number
  /** Thousands separators. Default true; off wherever the text may be typed back or compared. */
  grouping?: boolean
}

const numberFormats = new Map<string, Intl.NumberFormat>()

export function formatNumber(n: number, lang: Lang, opts: NumberOpts = {}): string {
  const { maxFrac = 3, minFrac = 0, grouping = true } = opts
  const key = `${lang}|${minFrac}|${maxFrac}|${grouping}`
  let f = numberFormats.get(key)
  if (!f) {
    f = new Intl.NumberFormat(langEntry(lang).locale, { minimumFractionDigits: minFrac, maximumFractionDigits: maxFrac, useGrouping: grouping })
    numberFormats.set(key, f)
  }
  return f.format(n)
}

const dateFormats = new Map<string, Intl.DateTimeFormat>()

function dateFormat(lang: Lang, kind: 'day' | 'month'): Intl.DateTimeFormat {
  const key = `${lang}|${kind}`
  let f = dateFormats.get(key)
  if (!f) {
    const e = langEntry(lang)
    f = new Intl.DateTimeFormat(e.locale, kind === 'day' ? { ...e.date, timeZone: 'UTC' } : { month: 'short', year: 'numeric', timeZone: 'UTC' })
    dateFormats.set(key, f)
  }
  return f
}

// Engines disagree on the English short month ("Sept" vs "Sep"), so English is built by hand.
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function englishParts(iso: string): { d: number; m: string; y: number } {
  const t = new Date(iso + 'T00:00:00Z')
  return { d: t.getUTCDate(), m: EN_MONTHS[t.getUTCMonth()], y: t.getUTCFullYear() }
}

/** English "1 Feb 2027", Italian "01/02/2027". Text that is not a valid day is returned as typed. */
export function formatDate(iso: string, lang: Lang): string {
  if (!isIsoDay(iso)) return iso
  if (lang === 'en') {
    const { d, m, y } = englishParts(iso)
    return `${d} ${m} ${y}`
  }
  return dateFormat(lang, 'day').format(new Date(iso + 'T00:00:00Z'))
}

const dayParts = new Map<string, Intl.DateTimeFormat>()

/** The calendar day of an ISO timestamp in the user's own time zone (or the given one, for tests), as YYYY-MM-DD; null when unreadable. */
export function localDay(timestamp: string, timeZone?: string): string | null {
  const at = new Date(timestamp)
  if (Number.isNaN(at.getTime())) return null
  const key = timeZone ?? ''
  let f = dayParts.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit', ...(timeZone ? { timeZone } : {}) })
    dayParts.set(key, f)
  }
  const get = (type: string) => f.formatToParts(at).find((p) => p.type === type)?.value ?? ''
  const day = `${get('year').padStart(4, '0')}-${get('month')}-${get('day')}`
  return isIsoDay(day) ? day : null
}

/** A timestamp shown as the user's local day, in the language's date style. Unreadable text is returned as it is. */
export function formatStamp(timestamp: string, lang: Lang, timeZone?: string): string {
  const day = localDay(timestamp, timeZone)
  return day ? formatDate(day, lang) : timestamp
}

const EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekdays = new Map<Lang, Intl.DateTimeFormat>()

/** Short day of the week, e.g. "Mon" or "lun". */
export function weekdayName(iso: string, lang: Lang): string {
  if (!isIsoDay(iso)) return ''
  const at = new Date(iso + 'T00:00:00Z')
  if (lang === 'en') return EN_DAYS[at.getUTCDay()]
  let f = weekdays.get(lang)
  if (!f) {
    f = new Intl.DateTimeFormat(langEntry(lang).locale, { weekday: 'short', timeZone: 'UTC' })
    weekdays.set(lang, f)
  }
  return f.format(at)
}

/** Month and year for the Gantt header, e.g. "Jan 2027" or "gen 2027". */
export function monthLabel(iso: string, lang: Lang): string {
  if (lang === 'en') {
    const { m, y } = englishParts(iso)
    return `${m} ${y}`
  }
  return dateFormat(lang, 'month').format(new Date(iso + 'T00:00:00Z'))
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number, lang: Lang): string {
  let v = bytes
  let i = 0
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024
    i++
  }
  const frac = v < 10 && i > 0 ? 1 : 0
  return `${formatNumber(v, lang, { minFrac: frac, maxFrac: frac, grouping: false })} ${UNITS[i]}`
}

/** A number as typed back into a field: no grouping, every digit that matters. */
export function numberText(n: number, lang: Lang): string {
  const text = formatNumber(n, lang, { maxFrac: 20, grouping: false })
  if (parseDecimal(text) === n) return text
  return plainDecimal(n, lang)
}

/** Full decimal expansion of a finite number (no exponent), with the language's decimal mark. */
function plainDecimal(n: number, lang: Lang): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(n.toExponential())
  if (!m) return String(n)
  const [, sign, int, frac = '', exp] = m
  const digits = int + frac
  const point = int.length + Number(exp)
  const body =
    point <= 0 ? '0.' + '0'.repeat(-point) + digits : point >= digits.length ? digits + '0'.repeat(point - digits.length) : digits.slice(0, point) + '.' + digits.slice(point)
  return sign + (formatNumber(1.5, lang, { maxFrac: 1 }).includes(',') ? body.replace('.', ',') : body)
}

const DECIMAL = /^(\d+([.,]\d*)?|[.,]\d+)$/

/**
 * Reads a number typed with a comma or a point, whatever the language. One separator is always a decimal
 * mark (so "1,000" is 1); thousands grouping and exponents are not accepted. NaN when invalid.
 */
export function parseDecimal(text: string): number {
  const t = text.trim()
  return DECIMAL.test(t) ? Number(t.replace(',', '.')) : NaN
}
