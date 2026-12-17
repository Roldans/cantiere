import type { AuthSnapshot } from './session'

export interface GateView {
  /**
   * Mount the app. False means the sign-in screen only: no project component is rendered by the app.
   * This is a screen gate, not access control: projects live in this browser's storage and anyone with the device
   * can read them. resolveLang reads the stored projects once at startup, only to pick the language, before this
   * gate renders. Until #9, projects on the device are shared between Google accounts.
   */
  showApp: boolean
  notice: 'local' | 'expired' | null
  /** React key for the mounted app: a different Google account gets a fresh app, never the previous one's open forms. */
  appKey: string
}

export function gateView(s: Pick<AuthSnapshot, 'status' | 'accountKey'>): GateView {
  switch (s.status) {
    case 'local':
      return { showApp: true, notice: 'local', appKey: 'local' }
    case 'signedIn':
      return { showApp: true, notice: null, appKey: s.accountKey ?? '' }
    case 'expired':
      return { showApp: true, notice: 'expired', appKey: s.accountKey ?? '' }
    case 'signedOut':
      return { showApp: false, notice: null, appKey: '' }
  }
}

/** A signed-in session with a "use another account" attempt open, or its error, needs a place on screen. */
export function showSwitchStatus(s: Pick<AuthSnapshot, 'status' | 'busy' | 'error'>): boolean {
  return s.status === 'signedIn' && (s.busy || s.error !== null)
}
