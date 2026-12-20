// The only thing kept between visits: who signed in last. Not a secret, and never a token.

export const HINT_KEY = 'cantiere.auth.hint.v1'

export interface Hint {
  permissionId: string
  email: string
  /** This account allowed reading files here, so the next sign-in asks for that again (a token only carries what was asked). */
  files?: true
}

export type HintStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

export function readHint(store: HintStore | null): Hint | null {
  try {
    const raw = store?.getItem(HINT_KEY)
    if (!raw) return null
    const v: unknown = JSON.parse(raw)
    if (!v || typeof v !== 'object') return null
    const o = v as Record<string, unknown>
    const permissionId = text(o.permissionId)
    const email = text(o.email)
    return permissionId && email ? { permissionId, email, ...(o.files === true ? { files: true as const } : {}) } : null
  } catch {
    return null
  }
}

export function writeHint(store: HintStore | null, hint: Hint): void {
  try {
    store?.setItem(HINT_KEY, JSON.stringify({ permissionId: hint.permissionId, email: hint.email, ...(hint.files ? { files: true } : {}) }))
  } catch {
    // Storage unavailable: the next visit just starts without a hint.
  }
}

export function clearHint(store: HintStore | null): void {
  try {
    store?.removeItem(HINT_KEY)
  } catch {
    // Nothing to clear.
  }
}
