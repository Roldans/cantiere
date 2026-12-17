import { useEffect, useRef } from 'react'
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

const fmt = (iso: string) => iso.split('-').reverse().join('/')

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function ShiftSheet({ moves, blockedNames, completedNames, heldNames, onApply, onClose }: Props) {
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
  const many = moves.length !== 1
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="shift-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="shift-title">{hasMoves ? (many ? 'Spostare le attività successive?' : "Spostare l'attività successiva?") : 'Attività non spostate'}</h2>
        {hasMoves && (
          <>
            <p className="muted">
              {many ? 'Queste attività ora si sovrappongono' : 'Questa attività ora si sovrappone'} a un'attività da cui {many ? 'dipendono' : 'dipende'}.
              Le date cambiano solo se confermi.
            </p>
            <ul className="shift-list">
              {moves.map((m) => (
                <li key={m.id}>
                  <strong>{m.name}</strong>
                  {m.started && <span className="shift-tag">già iniziata</span>}
                  <span className="muted">{fmt(m.from.start)} - {fmt(m.from.end)}</span>
                  <span>{fmt(m.to.start)} - {fmt(m.to.end)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {completedNames.length > 0 && (
          <p className="notice">
            {completedNames.length === 1 ? 'Non spostata perché già completata' : 'Non spostate perché già completate'}: {completedNames.join(', ')}.
          </p>
        )}
        {blockedNames.length > 0 && (
          <p className="notice">
            {blockedNames.length === 1 ? "Lasciata com'è per dipendenza circolare" : 'Lasciate come sono per dipendenze circolari'}: {blockedNames.join(', ')}.
          </p>
        )}
        {heldNames.length > 0 && (
          <p className="notice">
            {heldNames.length === 1 ? 'Non spostata perché legata a una dipendenza circolare' : 'Non spostate perché legate a una dipendenza circolare'}: {heldNames.join(', ')}.
          </p>
        )}
        <div className="actions">
          <span className="spacer" />
          {hasMoves ? (
            <>
              <button type="button" autoFocus onClick={onClose}>Lascia come sono</button>
              <button type="button" className="primary" onClick={onApply}>Sposta</button>
            </>
          ) : (
            <button type="button" className="primary" autoFocus onClick={onClose}>Chiudi</button>
          )}
        </div>
      </div>
    </div>
  )
}
