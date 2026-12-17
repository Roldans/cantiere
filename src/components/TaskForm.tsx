import { useState } from 'react'
import { addDays, type Task } from '../model'
import { formatBytes } from '../sizing'

interface Props {
  task: Task
  others: Task[]
  isNew: boolean
  onSave: (task: Task) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export function TaskForm({ task, others, isNew, onSave, onDelete, onClose }: Props) {
  const [draft, setDraft] = useState<Task>(task)
  const set = <K extends keyof Task>(k: K, v: Task[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const invalid = !draft.name.trim() || draft.end < draft.start

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalid) onSave({ ...draft, name: draft.name.trim() })
        }}
      >
        <h2>{isNew ? 'Nuova attività' : 'Modifica attività'}</h2>
        <label>
          Nome
          <input autoFocus value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Es. Consolidamento della pellicola pittorica" />
        </label>
        <div className="row2">
          <label>
            Inizio
            <input type="date" value={draft.start} required
              onChange={(e) => {
                const start = e.target.value
                setDraft((d) => ({ ...d, start, end: d.end < start ? start : d.end }))
              }} />
          </label>
          <label>
            Fine
            <input type="date" value={draft.end} min={draft.start} required onChange={(e) => set('end', e.target.value)} />
          </label>
        </div>
        <label>
          Avanzamento: {draft.progress}%
          <input type="range" min={0} max={100} step={5} value={draft.progress} onChange={(e) => set('progress', Number(e.target.value))} />
        </label>
        {others.length > 0 && (
          <fieldset>
            <legend>Dopo quali attività?</legend>
            <div className="deps">
              {others.map((o) => (
                <label key={o.id} className="check">
                  <input type="checkbox" checked={draft.dependsOn.includes(o.id)}
                    onChange={(e) => set('dependsOn', e.target.checked ? [...draft.dependsOn, o.id] : draft.dependsOn.filter((x) => x !== o.id))} />
                  {o.name}
                </label>
              ))}
            </div>
            {draft.dependsOn.length > 0 && (
              <button type="button" className="link"
                onClick={() => {
                  const last = others.filter((o) => draft.dependsOn.includes(o.id)).map((o) => o.end).sort().at(-1)!
                  const len = (Date.parse(draft.end) - Date.parse(draft.start)) / 86_400_000
                  const start = addDays(last, 1)
                  setDraft((d) => ({ ...d, start, end: addDays(start, len) }))
                }}>
                Sposta subito dopo
              </button>
            )}
          </fieldset>
        )}
        <fieldset>
          <legend>Cartella di Google Drive</legend>
          {draft.driveStats ? (
            <p className="muted">
              {draft.driveFolderName ?? 'Cartella collegata'}: {draft.driveStats.fileCount} file, {formatBytes(draft.driveStats.totalBytes)}
            </p>
          ) : (
            <p className="muted">Il collegamento con Drive arriva nella prossima versione.</p>
          )}
        </fieldset>
        <label>
          Note
          <textarea rows={3} value={draft.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </label>
        <div className="actions">
          {!isNew && (
            <button type="button" className="danger" onClick={() => confirmDelete(draft, onDelete)}>
              Elimina
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>Annulla</button>
          <button type="submit" className="primary" disabled={invalid}>Salva</button>
        </div>
      </form>
    </div>
  )
}

function confirmDelete(task: Task, onDelete: (id: string) => void) {
  if (window.confirm(`Eliminare "${task.name}"?`)) onDelete(task.id)
}
