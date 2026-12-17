import { describe, expect, it } from 'vitest'

// A pragmatic heuristic, not a proof. It keeps user-visible text, locale formatting and decimal-comma
// handling inside src/i18n, so a new string cannot skip the translation tables unnoticed.
// It reads source text with a small scanner and regular expressions, NOT the TypeScript parser: the installed
// TypeScript 7 is the native compiler and ships no JavaScript parser API to import. Unusual formatting can
// slip past it (for example JSX text immediately followed by a ternary container) or, rarely, raise a false alarm.

const sources = import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/i18n/messages/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
const ALLOWED_WORDS = /Cantiere/g
const hasLetters = (t: string) => /[A-Za-zÀ-ÿ]/.test(t.replace(ALLOWED_WORDS, ''))

/** Reads a quoted literal at `i`; returns its end (exclusive) and its static text (template holes left out). */
function readString(code: string, i: number): { end: number; text: string } {
  const q = code[i]
  let text = ''
  let j = i + 1
  while (j < code.length && code[j] !== q) {
    if (code[j] === '\\') j++
    else if (q === '`' && code[j] === '$' && code[j + 1] === '{') {
      j = balancedEnd(code, j + 1)
      continue
    } else text += code[j]
    j++
  }
  return { end: j + 1, text }
}

/** Index just after the brace group that opens at `open`. */
function balancedEnd(code: string, open: number): number {
  let depth = 0
  let i = open
  while (i < code.length) {
    const c = code[i]
    if (c === '"' || c === "'" || c === '`') {
      i = readString(code, i).end
      continue
    }
    if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i + 1
    i++
  }
  return code.length
}

/** Static text of string literals that stand as a value at the top level of an expression (start, or after ? : && || ?? +). */
function topLevelLiterals(expr: string): string[] {
  const out: string[] = []
  let depth = 0
  let prev = ''
  for (let i = 0; i < expr.length; ) {
    const c = expr[i]
    if (c === '"' || c === "'" || c === '`') {
      const { end, text } = readString(expr, i)
      if (depth === 0 && (prev === '' || /(?:[?:+]|&&|\|\||\?\?)$/.test(prev)) && hasLetters(text)) out.push(text)
      prev += 'S'
      i = end
      continue
    }
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    if (!/\s/.test(c)) prev = (prev + c).slice(-2)
    i++
  }
  return out
}

/** Contents of the `{...}` group that opens at `open`. */
const groupAt = (code: string, open: number) => code.slice(open + 1, balancedEnd(code, open) - 1)

/** Findings for one file's source; empty means clean. */
export function findHardcodedText(path: string, raw: string): string[] {
  const code = stripComments(raw)
  const out: string[] = []
  const inI18n = path.startsWith('/src/i18n/')
  if (/\.test\.tsx?$/.test(path) || path.startsWith('/src/i18n/messages/')) return out
  if (path.endsWith('.tsx')) {
    for (const m of code.matchAll(/(?<![=-])>([^<>{}=;()]*)</g)) {
      const text = m[1].replace(ALLOWED_WORDS, '')
      if (/[A-Za-zÀ-ÿ]/.test(text)) out.push(`JSX text "${m[1].trim()}"`)
    }
    // Expression children: a "{" straight after a tag end or another child.
    for (const m of code.matchAll(/(?<!=)([>}])\s*\{/g)) {
      for (const t of topLevelLiterals(groupAt(code, m.index + m[0].length - 1))) out.push(`literal JSX child "${t}"`)
    }
  }
  for (const m of code.matchAll(/\b(aria-label|title|placeholder|alt)=(?:("[^"]*"|'[^']*')|\{)/g)) {
    if (m[2]) out.push(`literal ${m[1]}=${m[2]}`)
    else for (const t of topLevelLiterals(groupAt(code, m.index + m[0].length - 1))) out.push(`literal ${m[1]}={"${t}"}`)
  }
  if (/[àèéìòù’]/i.test(code)) out.push('accented Italian character in code')
  if (!inI18n) {
    for (const m of code.matchAll(/window\.(confirm|prompt)\(\s*(['"`])/g)) out.push(`literal argument to window.${m[1]}`)
    if (/\.toLocale\w*\(|\bIntl\./.test(code)) out.push('locale formatting outside src/i18n')
    if (/\.replace\(\s*['"],['"]\s*,\s*['"]\.['"]\s*\)|\.replace\(\s*['"]\.['"]\s*,\s*['"],['"]\s*\)/.test(code)) out.push('inline decimal-comma handling')
  }
  return out
}

describe('no hardcoded user-visible text', () => {
  const entries = Object.entries(sources)
  it('scans the components, App and the pure modules', () => {
    const paths = entries.map(([p]) => p)
    for (const expected of ['/src/App.tsx', '/src/components/Gantt.tsx', '/src/components/TaskForm.tsx', '/src/components/ProjectSettings.tsx', '/src/components/ShiftSheet.tsx', '/src/components/LanguageSelector.tsx', '/src/duration.ts', '/src/shift.ts', '/src/sample.ts']) {
      expect(paths).toContain(expected)
    }
  })
  for (const [path, raw] of entries) {
    it(`${path} is clean`, () => {
      expect(findHardcodedText(path, raw)).toEqual([])
    })
  }
  it('scans every non-test .ts file too', () => {
    const paths = entries.map(([p]) => p)
    expect(paths).toContain('/src/i18n/format.ts')
    expect(paths).toContain('/src/storage.ts')
    expect(paths.some((p) => p.startsWith('/src/i18n/messages/'))).toBe(false)
  })
  it('catches literals in expression children and attributes (self-test)', () => {
    const bad = [
      "<b>{x ? 'Save' : 'Cancel'}</b>",
      '<b>{ok && "Done"}</b>',
      '<p><i/>{`Hello ${n}`}</p>',
      "<input placeholder={'Name'} />",
      "<input placeholder={x ? 'Name' : t('k')} />",
      '<a title={`Open ${n}`} />',
      "<img alt={'Logo'} />",
      '<b aria-label={ok ? "Close" : "Open"} />',
    ]
    for (const src of bad) expect(findHardcodedText('/src/components/X.tsx', src), src).not.toEqual([])
    expect(findHardcodedText('/src/storage.ts', "const s = 'perché'")).not.toEqual([])
    expect(findHardcodedText('/src/other.ts', '(1).toLocaleString()')).not.toEqual([])
    expect(findHardcodedText('/src/i18n/other.ts', "const s = 'perché'")).not.toEqual([])
  })
  it('accepts translated and non-text expressions (self-test)', () => {
    const good = [
      "<b>{x ? t('a') : t('b')}</b>",
      "<b className={x ? 'on' : 'off'}>{t('a')}</b>",
      '<b>{`${n}`}</b>',
      '<b>{items.map((i) => <li key={`a-${i}`}>{i}</li>)}</b>',
      "<input placeholder={t('k')} aria-label={x ? t('a') : t('b')} />",
      "<b>{x ? 'Cantiere' : ''}</b>",
    ]
    for (const src of good) expect(findHardcodedText('/src/components/X.tsx', src), src).toEqual([])
    expect(findHardcodedText('/src/i18n/format.ts', "new Intl.NumberFormat('en')")).toEqual([])
    expect(findHardcodedText('/src/model.test.ts', "const s = 'perché'; n.toLocaleString()")).toEqual([])
  })
  it('the checker catches an injected Italian literal (self-test)', () => {
    expect(findHardcodedText('/src/components/X.tsx', '<p>Nessuna attività</p>')).not.toEqual([])
    expect(findHardcodedText('/src/components/X.tsx', '<p>\n  Salva\n</p>')).not.toEqual([])
    expect(findHardcodedText('/src/components/X.tsx', '<button aria-label="Chiudi" />')).not.toEqual([])
    expect(findHardcodedText('/src/components/X.tsx', 'window.confirm(`Eliminare?`)')).not.toEqual([])
    expect(findHardcodedText('/src/components/X.tsx', "const a = 'perché'")).not.toEqual([])
    expect(findHardcodedText('/src/components/X.tsx', 'n.toLocaleString()')).not.toEqual([])
    expect(findHardcodedText('/src/components/X.tsx', "x.replace(',', '.')")).not.toEqual([])
    expect(findHardcodedText('/src/components/X.tsx', '<h1>Cantiere</h1><b>{x}</b><span>+</span> // Salva')).toEqual([])
  })
})
