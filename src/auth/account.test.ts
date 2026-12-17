import { describe, expect, it } from 'vitest'
import { ABOUT_URL, AccountError, fetchAccount } from './account'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('fetchAccount', () => {
  it('asks for the user fields only, with the token in a header and never in the URL', async () => {
    let seen: { url: string; init?: RequestInit } | null = null
    const f = (async (url: string, init?: RequestInit) => {
      seen = { url, init }
      return json({ user: { displayName: 'Ada', emailAddress: 'ada@example.test', permissionId: 'p-1' } })
    }) as unknown as typeof fetch
    expect(await fetchAccount(f, 'TOKEN-1')).toEqual({ permissionId: 'p-1', email: 'ada@example.test', name: 'Ada' })
    expect(seen!.url).toBe(ABOUT_URL)
    expect(decodeURIComponent(seen!.url)).toContain('fields=user(displayName,emailAddress,permissionId)')
    expect(seen!.url).not.toContain('TOKEN-1')
    expect((seen!.init!.headers as Record<string, string>).Authorization).toBe('Bearer TOKEN-1')
  })
  it('fails with AccountError on network errors, bad status, bad JSON and a missing permissionId', async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => { throw new TypeError('offline') },
      async () => json({}, 403),
      async () => new Response('<html>', { status: 200 }),
      async () => json({ user: { emailAddress: 'a@example.test' } }),
      async () => json({ user: { permissionId: '  ' } }),
      async () => json(null),
    ]
    for (const c of cases) await expect(fetchAccount((() => c()) as unknown as typeof fetch, 't')).rejects.toBeInstanceOf(AccountError)
  })
  it('tolerates a missing email or name', async () => {
    const f = (async () => json({ user: { permissionId: 'p' } })) as unknown as typeof fetch
    expect(await fetchAccount(f, 't')).toEqual({ permissionId: 'p', email: '', name: '' })
  })
})
