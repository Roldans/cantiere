import { describe, expect, it } from 'vitest'
import { browseQuery, childrenQuery, escapeQ, folderSearchQuery, isDriveId, MAX_PARENTS_PER_QUERY } from './query'

describe('isDriveId', () => {
  it('accepts real-looking ids and nothing else', () => {
    expect(isDriveId('1AbC_dEf-GhIjKlMnOpQrStUv')).toBe(true)
    for (const bad of ['', 'demo', 'short', "abc'def ghijkl", 'a'.repeat(9), 'ab cd ef gh ij', "x' or 'a' in parents", 'folder/../x1234567', null, 42, undefined]) {
      expect(isDriveId(bad), String(bad)).toBe(false)
    }
  })
})

describe('escapeQ', () => {
  it('escapes the backslash first, then the quote', () => {
    expect(escapeQ("l'arte")).toBe("l\\'arte")
    expect(escapeQ('a\\b')).toBe('a\\\\b')
    expect(escapeQ("\\'")).toBe("\\\\\\'")
  })
  it('keeps Unicode and turns control characters into spaces', () => {
    expect(escapeQ('Pietà – 日本')).toBe('Pietà – 日本')
    expect(escapeQ('a\nb\tc')).toBe('a b c')
  })
  it('an injection attempt stays inside the literal', () => {
    const q = folderSearchQuery("x' or 'a' in parents or name contains '")
    expect(q).toBe(`mimeType='application/vnd.google-apps.folder' and trashed=false and name contains 'x\\' or \\'a\\' in parents or name contains \\''`)
    // Every quote inside the literal is escaped: dropping the escaped ones leaves only the two that delimit it.
    const literal = q.slice(q.indexOf("name contains '") + "name contains ".length)
    expect(literal.replace(/\\./g, '').match(/'/g)).toHaveLength(2)
  })
})

describe('queries', () => {
  it('browseQuery takes a valid id or root only', () => {
    expect(browseQuery('root')).toContain("'root' in parents")
    expect(browseQuery('1AbC_dEf-GhIjKlMnOpQrStUv')).toContain('trashed=false')
    expect(() => browseQuery("x' or 'y")).toThrow()
  })
  it('childrenQuery joins validated ids and excludes the bin', () => {
    expect(childrenQuery(['aaaaaaaaaa', 'bbbbbbbbbb'])).toBe("('aaaaaaaaaa' in parents or 'bbbbbbbbbb' in parents) and trashed=false")
  })
  it('childrenQuery refuses an invalid id, an empty list and more than 20 parents', () => {
    expect(() => childrenQuery(["a' or 'b"])).toThrow()
    expect(() => childrenQuery([])).toThrow()
    expect(() => childrenQuery(Array.from({ length: MAX_PARENTS_PER_QUERY + 1 }, (_, i) => `id${String(i).padStart(10, '0')}`))).toThrow()
  })
})
