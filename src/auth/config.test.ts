import { describe, expect, it } from 'vitest'
import { resolveClientId, SCOPE_APPDATA, SCOPE_METADATA, SCOPES } from './config'

describe('resolveClientId', () => {
  it('trims a real value', () => {
    expect(resolveClientId('  abc.apps  ')).toBe('abc.apps')
  })
  it('treats missing, blank and non-text values as local-only mode', () => {
    for (const v of [undefined, null, '', '   ', '\n\t', 42, {}, true]) expect(resolveClientId(v), String(v)).toBeNull()
  })
})

describe('scopes', () => {
  it('asks for exactly the two Drive scopes and nothing else', () => {
    expect(SCOPES.split(' ')).toEqual([SCOPE_APPDATA, SCOPE_METADATA])
    expect(SCOPE_APPDATA).toBe('https://www.googleapis.com/auth/drive.appdata')
    expect(SCOPE_METADATA).toBe('https://www.googleapis.com/auth/drive.metadata.readonly')
  })
})

describe('no secrets in the repository sources', () => {
  const sources = import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/auth/config.test.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const forbidden = [['GOC', 'SPX-'], ['client', '_secret'], ['.apps.google', 'usercontent.com']].map((p) => p.join(''))
  it('finds no client secret or client ID value', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10)
    for (const [path, text] of Object.entries(sources)) {
      for (const f of forbidden) expect(text.includes(f), `${path} contains ${f}`).toBe(false)
    }
  })
})
