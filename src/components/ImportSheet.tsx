import { useI18n } from '../i18n/useI18n'
import type { Project } from '../model'

/** Projects this browser saved before they were kept in Drive: add them to this account, or leave them for later. */
export function ImportSheet({ projects, onAnswer }: { projects: Project[]; onAnswer: (add: boolean) => void }) {
  const { t } = useI18n()
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <h2 id="import-title">{t('sync.import.title')}</h2>
        <p>{t('sync.import.text', { count: projects.length })}</p>
        <ul>{projects.map((p) => <li key={p.id}>{p.name}</li>)}</ul>
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={() => onAnswer(false)}>{t('sync.import.later')}</button>
          <button type="button" className="primary" autoFocus onClick={() => onAnswer(true)}>{t('sync.import.add')}</button>
        </div>
      </div>
    </div>
  )
}
