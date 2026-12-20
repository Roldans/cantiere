import { createContext, useContext } from 'react'
import type { Auth, AuthSnapshot } from './session'

export interface AuthContextValue extends AuthSnapshot {
  signIn: Auth['signIn']
  cancel: Auth['cancel']
  dismissError: Auth['dismissError']
  signOut: Auth['signOut']
  /** Token while valid, else null. For the Drive calls of later issues; never store it. */
  getAccessToken: Auth['getAccessToken']
  tokenFor: Auth['tokenFor']
  reportUnauthorized: Auth['reportUnauthorized']
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const v = useContext(AuthContext)
  if (!v) throw new Error('useAuth needs an AuthProvider')
  return v
}
