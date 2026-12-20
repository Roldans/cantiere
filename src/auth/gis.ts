// Minimal typings for the part of Google Identity Services this app uses (token model, popup flow).
// No npm dependency: the script is added to the page on demand, and never in local-only mode.

export interface TokenResponse {
  access_token?: string
  /** Seconds. Documented loosely, so callers coerce with Number and validate. */
  expires_in?: number | string
  scope?: string
  error?: string
  error_description?: string
}

export interface TokenError {
  type?: string
  message?: string
}

export interface TokenClientConfig {
  client_id: string
  scope: string
  callback: (response: TokenResponse) => void
  error_callback?: (error: TokenError) => void
  include_granted_scopes?: boolean
  prompt?: '' | 'none' | 'consent' | 'select_account'
  login_hint?: string
}

export interface TokenClient {
  requestAccessToken(overrides?: { prompt?: TokenClientConfig['prompt']; login_hint?: string }): void
}

export interface Oauth2Api {
  initTokenClient(config: TokenClientConfig): TokenClient
}

export const GIS_SRC = 'https://accounts.google.com/gsi/client'

export class GisLoadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GisLoadError'
  }
}

interface ScriptLike {
  src: string
  async: boolean
  onload: (() => void) | null
  onerror: (() => void) | null
  remove?: () => void
}

export interface GisLoaderEnv {
  doc: { createElement(tag: 'script'): ScriptLike; head: { appendChild(node: ScriptLike): unknown } }
  /** Reads `window.google?.accounts?.oauth2`. */
  getApi: () => Oauth2Api | undefined
  timeoutMs: number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

/** Loads the GIS script once per page; a failed attempt is forgotten so the next call can retry. */
export function createGisLoader(env: GisLoaderEnv): () => Promise<Oauth2Api> {
  let inflight: Promise<Oauth2Api> | null = null
  return () => {
    const ready = env.getApi()
    if (ready) return Promise.resolve(ready)
    if (inflight) return inflight
    inflight = new Promise<Oauth2Api>((resolve, reject) => {
      const script = env.doc.createElement('script')
      let timer: unknown = null
      const fail = (why: string) => {
        if (timer !== null) env.clearTimer(timer)
        script.onload = script.onerror = null
        script.remove?.()
        inflight = null
        reject(new GisLoadError(why))
      }
      script.src = GIS_SRC
      script.async = true
      script.onload = () => {
        const api = env.getApi()
        if (!api) return fail('loaded without the oauth2 API')
        if (timer !== null) env.clearTimer(timer)
        resolve(api)
      }
      script.onerror = () => fail('script failed to load')
      timer = env.setTimer(() => fail('script timed out'), env.timeoutMs)
      env.doc.head.appendChild(script)
    })
    return inflight
  }
}
