import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useAuth } from '../auth/useAuth'
import { useI18n } from '../i18n/useI18n'
import { AuthError } from './AuthError'
import { useBusyFocus } from './useBusyFocus'

export function LocalNotice() {
  const { t } = useI18n()
  return <p className="local-notice">{t('auth.local.notice')}</p>
}

// Publishes its height as --banner-h so open sheets start below it, and gives focus back to where it was
// (or to the account button) when the banner disappears while one of its own buttons had it.
function useBanner(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const apply = () => root.style.setProperty('--banner-h', `${el.offsetHeight}px`)
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    const before = document.activeElement instanceof HTMLElement && !el.contains(document.activeElement) ? document.activeElement : null
    let touched = false
    const touch = () => { touched = true }
    el.addEventListener('focusin', touch)
    el.addEventListener('pointerdown', touch)
    return () => {
      el.removeEventListener('focusin', touch)
      el.removeEventListener('pointerdown', touch)
      ro.disconnect()
      root.style.removeProperty('--banner-h')
      const active = document.activeElement
      const lost = !active || active === document.body || el.contains(active)
      if (lost && (touched || before)) {
        const back = before?.isConnected && before !== document.body ? before : document.querySelector<HTMLElement>('.account-menu > button')
        back?.focus()
      }
    }
  }, [ref])
}

// Sticks to the top above any open sheet, so an expired session can be renewed without closing a form.
export function ExpiredBanner() {
  const { t } = useI18n()
  const { busy, gis, error, signIn, cancel } = useAuth()
  const box = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLButtonElement>(null)
  useBanner(box)
  useBusyFocus(busy, main)
  return (
    <div className="session-banner" ref={box}>
      <p role="status">{busy ? t('auth.signin.working') : gis === 'loading' ? t('auth.signin.loading') : t('auth.expired')}</p>
      <AuthError code={error} />
      <div className="banner-actions">
        <button className="primary" ref={main} onClick={() => signIn()} disabled={busy || gis === 'loading'}>{t('auth.expired.action')}</button>
        {busy && <button onClick={cancel}>{t('auth.cancel')}</button>}
      </div>
    </div>
  )
}

// A "use another account" attempt on a live session: the session stays as it was until the new account arrives.
export function SwitchBanner() {
  const { t } = useI18n()
  const { busy, error, cancel, dismissError } = useAuth()
  const box = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLButtonElement>(null)
  useBanner(box)
  useBusyFocus(busy, main)
  return (
    <div className="session-banner" ref={box}>
      <p role="status">{busy ? t('auth.switching') : ''}</p>
      <AuthError code={error} />
      <div className="banner-actions">
        {busy ? <button onClick={cancel}>{t('auth.cancel')}</button> : <button ref={main} onClick={dismissError}>{t('auth.dismiss')}</button>}
      </div>
    </div>
  )
}
