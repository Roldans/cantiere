import { useEffect, useRef } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { ShiftMove } from '../shift'

interface Props {
  moves: ShiftMove[]
  /** Names of tasks left alone because of circular dependencies. */
  blockedNames: string[]
  /** Names of tasks left alone because they are 100% complete. */
  completedNames: string[]
  /** Names of tasks left alone because they sit behind a circular dependency. */
  heldNames: string[]
  onApply: () => void
  onClose: () => void
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function ShiftSheet({ moves, blockedNames, completedNames, heldNames, onApply, onClose }: Props) {
  const { t, fmtDate } = useI18n()
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      if (e.key !== 'Tab' || !dialog.current) return
      const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!dialog.current.contains(active)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const hasMoves = moves.length > 0
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="shift-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="shift-title">{hasMoves ? t('shift.title', { count: moves.length }) : t('shift.titleNone')}</h2>
        {hasMoves && (
          <>
            <p className="muted">
              {t('shift.intro', { count: moves.length })}
            </p>
            <ul className="shift-list">
              {moves.map((m) => (
                <li key={m.id}>
                  <strong>{m.name}</strong>
                  {m.started && <span className="shift-tag">{t('shift.started')}</span>}
                  <span className="muted">{fmtDate(m.from.start)} - {fmtDate(m.from.end)}</span>
                  <span>{fmtDate(m.to.start)} - {fmtDate(m.to.end)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {completedNames.length > 0 && (
          <p className="notice">
            {t('shift.completed', { count: completedNames.length, names: completedNames.join(', ') })}
          </p>
        )}
        {blockedNames.length > 0 && (
          <p className="notice">
            {t('shift.blocked', { count: blockedNames.length, names: blockedNames.join(', ') })}
          </p>
        )}
        {heldNames.length > 0 && (
          <p className="notice">
            {t('shift.held', { count: heldNames.length, names: heldNames.join(', ') })}
          </p>
        )}
        <div className="actions">
          <span className="spacer" />
          {hasMoves ? (
            <>
              <button type="button" autoFocus onClick={onClose}>{t('shift.keep')}</button>
              <button type="button" className="primary" onClick={onApply}>{t('shift.apply')}</button>
            </>
          ) : (
            <button type="button" className="primary" autoFocus onClick={onClose}>{t('common.close')}</button>
          )}
        </div>
      </div>
    </div>
  )
}
