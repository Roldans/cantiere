import { useRef } from 'react'
import { useAuth } from '../auth/useAuth'
import { useI18n } from '../i18n/useI18n'
import { AuthError } from './AuthError'
import { LanguageSelector } from './LanguageSelector'
import { useBusyFocus } from './useBusyFocus'

// Shown instead of the app while there is no session. The app (and its project components) is not rendered.
export function SignInScreen() {
  const { t } = useI18n()
  const { busy, gis, error, hint, retryReady, signIn, cancel } = useAuth()
  const main = useRef<HTMLButtonElement>(null)
  useBusyFocus(busy, main)
  const status = busy ? t('auth.signin.working') : gis === 'loading' ? t('auth.signin.loading') : retryReady ? t('auth.signin.readyAgain') : ''
  return (
    <div className="app">
      <header className="topbar">
        <h1>Cantiere</h1>
        <LanguageSelector />
      </header>
      <section className="welcome signin">
        <h2 tabIndex={-1} data-auth-focus="signin">{t('auth.signin.title')}</h2>
        <p>{t('auth.signin.intro')}</p>
        {hint && <p className="muted">{t('auth.signin.last', { email: hint.email })}</p>}
        <p className="auth-status" role="status">{status}</p>
        <AuthError code={error} />
        <div className="actions">
          <button className="primary" ref={main} onClick={() => signIn()} disabled={busy || gis === 'loading'}>{t('auth.signin.button')}</button>
          {hint && <button onClick={() => signIn({ chooseAccount: true })} disabled={busy || gis !== 'ready'}>{t('auth.switch')}</button>}
          {busy && <button onClick={cancel}>{t('auth.cancel')}</button>}
        </div>
      </section>
    </div>
  )
}
