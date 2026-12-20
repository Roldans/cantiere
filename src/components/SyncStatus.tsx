import type { MessageKey } from '../i18n'
import { useI18n } from '../i18n/useI18n'
import type { ProjectSync, SyncProblem, SyncSnapshot } from '../sync/projectSync'

const PROBLEM: Record<SyncProblem, MessageKey> = {
  auth: 'sync.err.auth',
  network: 'sync.err.network',
  rate: 'sync.err.rate',
  newer: 'sync.err.newer',
  unreadable: 'sync.err.unreadable',
  other: 'sync.err.other',
}

/** Where the projects are right now: loading, saved, waiting, or why not. Nothing in local-only mode. */
export function SyncStatus({ sync, snapshot }: { sync: ProjectSync; snapshot: SyncSnapshot }) {
  const { t } = useI18n()
  const { phase, save, problem } = snapshot
  if (save === 'local') return null
  if (phase === 'failed' || (phase === 'ready' && save === 'failed')) {
    return (
      <div className="sync-status failed" role="alert">
        <span>{t(phase === 'failed' ? 'sync.loadFailed' : 'sync.saveFailed')} {problem && t(PROBLEM[problem])}</span>
        {problem !== 'auth' && <button onClick={() => sync.resume()}>{t('sync.retry')}</button>}
      </div>
    )
  }
  return <p className="sync-status" role="status">{t(phase === 'loading' ? 'sync.loading' : save === 'saved' ? 'sync.saved' : 'sync.saving')}</p>
}
