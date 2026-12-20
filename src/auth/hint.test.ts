import { describe, expect, it } from 'vitest'
import { clearHint, HINT_KEY, readHint, writeHint, type HintStore } from './hint'

const memory = (): HintStore & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) }
}

describe('hint', () => {
  it('round-trips only the account id and email', () => {
    const s = memory()
    writeHint(s, { permissionId: 'p1', email: 'a@example.test', extra: 'x' } as never)
    expect(JSON.parse(s.data.get(HINT_KEY)!)).toEqual({ permissionId: 'p1', email: 'a@example.test' })
    expect(readHint(s)).toEqual({ permissionId: 'p1', email: 'a@example.test' })
  })
  it('keeps that the account allowed reading files, and only a real yes', () => {
    const s = memory()
    writeHint(s, { permissionId: 'p', email: 'e', files: true })
    expect(readHint(s)).toEqual({ permissionId: 'p', email: 'e', files: true })
    s.data.set(HINT_KEY, '{"permissionId":"p","email":"e","files":"yes"}')
    expect(readHint(s)).toEqual({ permissionId: 'p', email: 'e' })
  })
  it('ignores corrupt or incomplete values', () => {
    for (const raw of ['{', 'null', '[]', '"x"', '{}', '{"permissionId":"p"}', '{"email":"e"}', '{"permissionId":"","email":"e"}', '{"permissionId":1,"email":"e"}']) {
      const s = memory()
      s.data.set(HINT_KEY, raw)
      expect(readHint(s), raw).toBeNull()
    }
  })
  it('clears, and never throws when storage is missing or broken', () => {
    const s = memory()
    writeHint(s, { permissionId: 'p', email: 'e' })
    clearHint(s)
    expect(readHint(s)).toBeNull()
    const broken: HintStore = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') }, removeItem: () => { throw new Error('x') } }
    expect(readHint(broken)).toBeNull()
    expect(() => writeHint(broken, { permissionId: 'p', email: 'e' })).not.toThrow()
    expect(() => clearHint(broken)).not.toThrow()
    expect(readHint(null)).toBeNull()
    expect(() => writeHint(null, { permissionId: 'p', email: 'e' })).not.toThrow()
  })
})
