import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import { gateView, showSwitchStatus } from '../auth/gate'
import { useAuth } from '../auth/useAuth'
import { ExpiredBanner, LocalNotice, SwitchBanner } from './SessionBanner'
import { SignInScreen } from './SignInScreen'

export function Gate({ children }: { children: ReactNode }) {
  const { status, accountKey, busy, error } = useAuth()
  const view = gateView({ status, accountKey })
  const shown = useRef(`${view.showApp}:${view.appKey}`)
  useEffect(() => {
    const now = `${view.showApp}:${view.appKey}`
    if (shown.current === now) return
    shown.current = now
    document.querySelector<HTMLElement>(view.showApp ? '[data-auth-focus="app"]' : '[data-auth-focus="signin"]')?.focus()
  }, [view.showApp, view.appKey])
  if (!view.showApp) return <SignInScreen />
  return (
    <>
      {view.notice === 'expired' && <ExpiredBanner />}
      {showSwitchStatus({ status, busy, error }) && <SwitchBanner />}
      <Fragment key={view.appKey}>{children}</Fragment>
      {view.notice === 'local' && <LocalNotice />}
    </>
  )
}
