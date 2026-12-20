import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { browserAuth } from './browser'
import type { Auth } from './session'
import { AuthContext, type AuthContextValue } from './useAuth'

export function AuthProvider({ auth = browserAuth(), children }: { auth?: Auth; children: ReactNode }) {
  const snap = useSyncExternalStore(auth.subscribe, auth.getSnapshot)

  useEffect(() => {
    auth.prepare()
    const onVisible = () => {
      if (document.visibilityState === 'visible') auth.checkExpiry()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [auth])

  const value = useMemo<AuthContextValue>(() => ({
    ...snap,
    signIn: auth.signIn,
    cancel: auth.cancel,
    dismissError: auth.dismissError,
    signOut: auth.signOut,
    getAccessToken: auth.getAccessToken,
    tokenFor: auth.tokenFor,
    reportUnauthorized: auth.reportUnauthorized,
  }), [auth, snap])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
