import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { useI18n } from '../i18n/useI18n'
import { panelOffset } from './panelPosition'

// A disclosure: the button toggles a panel of two actions. No menu roles, so no menu keyboard model is promised.
// While a sheet is open the whole menu is hidden (see index.css), so a form's draft cannot be lost through it.
export function AccountMenu({ unsent }: { unsent: boolean }) {
  const { t } = useI18n()
  const { status, account, hint, busy, gis, signIn, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    const onFocus = (e: FocusEvent) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      close()
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('focusin', onFocus)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [open])

  // Keep the panel inside both screen edges wherever the button wrapped to.
  useLayoutEffect(() => {
    const p = panel.current
    const b = box.current
    const tr = trigger.current
    if (!open || !p || !b || !tr) return
    const viewport = document.documentElement.clientWidth
    p.style.left = `${panelOffset(b.getBoundingClientRect().left, tr.getBoundingClientRect().right, p.offsetWidth, viewport)}px`
  }, [open])

  if (status === 'local' || status === 'signedOut') return null
  const who = account?.email || hint?.email || account?.name || t('auth.account.label')
  const run = (action: () => void) => {
    setOpen(false)
    trigger.current?.focus()
    if (unsent && !window.confirm(t('sync.leave'))) return
    action()
  }
  return (
    <div className="account-menu" ref={box}>
      <button ref={trigger} aria-expanded={open} aria-controls="account-panel" aria-label={`${who} (${t('auth.menu.label')})`} title={who} onClick={() => setOpen((o) => !o)}>
        <span className="account-name">{who}</span>
      </button>
      {open && (
        <div className="account-panel" id="account-panel" ref={panel}>
          <p className="muted">{who}</p>
          <button onClick={() => run(signOut)}>{t('auth.signout')}</button>
          <button disabled={busy || gis !== 'ready'} onClick={() => run(() => signIn({ chooseAccount: true }))}>{t('auth.switch')}</button>
        </div>
      )}
    </div>
  )
}
