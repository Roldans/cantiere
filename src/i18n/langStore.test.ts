import { describe, expect, it } from 'vitest'
import { PROJECTS_KEY } from '../storage'
import { LANG_KEY, resolveLang, writeLang, type KeyValueStore } from './langStore'

const memory = (init: Record<string, string> = {}) => {
  const data = new Map(Object.entries(init))
  const store: KeyValueStore & { data: Map<string, string> } = {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  }
  return store
}
const project = (name: string) => ({ id: 'p1', name, tasks: [], updatedAt: '2026-01-01T00:00:00.000Z' })
const withProjects = (list: unknown) => memory({ [PROJECTS_KEY]: JSON.stringify(list) })
const boom = () => {
  throw new Error('storage blocked')
}

describe('resolveLang', () => {
  it('starts in English when there is no data, and remembers it', () => {
    const s = memory()
    expect(resolveLang(s)).toBe('en')
    expect(s.data.get(LANG_KEY)).toBe('en')
  })
  it('starts in Italian when this device already holds a saved project, and remembers it', () => {
    const s = withProjects([project('Chapel')])
    expect(resolveLang(s)).toBe('it')
    expect(s.data.get(LANG_KEY)).toBe('it')
  })
  it('starts in English for an empty project list', () => {
    expect(resolveLang(withProjects([]))).toBe('en')
  })
  it('a stored choice always wins', () => {
    const en = withProjects([project('Chapel')])
    en.data.set(LANG_KEY, 'en')
    expect(resolveLang(en)).toBe('en')
    const it = memory({ [LANG_KEY]: 'it' })
    expect(resolveLang(it)).toBe('it')
  })
  it('an invalid stored value follows the same rule as a missing one', () => {
    for (const bad of ['', 'fr', 'IT', 'null', '{"a":1}']) {
      expect(resolveLang(memory({ [LANG_KEY]: bad }))).toBe('en')
      const s = withProjects([project('Chapel')])
      s.data.set(LANG_KEY, bad)
      expect(resolveLang(s)).toBe('it')
      expect(s.data.get(LANG_KEY)).toBe('it')
    }
  })
  it('a new English user who creates a project and reloads stays in English', () => {
    const s = memory()
    expect(resolveLang(s)).toBe('en')
    s.data.set(PROJECTS_KEY, JSON.stringify([project('New project')]))
    expect(resolveLang(s)).toBe('en')
  })
  it('corrupt projects data gives English without a crash', () => {
    for (const raw of ['{not json', 'null', '5', '"x"', '{}', '[null, 3]']) {
      expect(resolveLang(memory({ [PROJECTS_KEY]: raw }))).toBe('en')
    }
  })
  it('throwing storage gives English without a crash', () => {
    expect(resolveLang({ getItem: boom, setItem: boom })).toBe('en')
    expect(resolveLang({ getItem: (k) => (k === LANG_KEY ? null : boom()), setItem: boom })).toBe('en')
    expect(resolveLang({ getItem: () => null, setItem: boom })).toBe('en')
    expect(resolveLang(null)).toBe('en')
  })
  it('does not touch the projects key', () => {
    const s = withProjects([project('Chapel')])
    const before = s.data.get(PROJECTS_KEY)
    resolveLang(s)
    expect(s.data.get(PROJECTS_KEY)).toBe(before)
  })
})

describe('writeLang', () => {
  it('round-trips through resolveLang', () => {
    const s = memory()
    writeLang('it', s)
    expect(resolveLang(s)).toBe('it')
    writeLang('en', s)
    expect(resolveLang(s)).toBe('en')
  })
  it('swallows a throwing setItem', () => {
    expect(() => writeLang('it', { getItem: () => null, setItem: boom })).not.toThrow()
    expect(() => writeLang('it', null)).not.toThrow()
  })
})
