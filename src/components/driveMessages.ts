import type { DriveBlock } from '../drive/availability'
import type { FailureKind } from '../drive/errors'
import type { MessageKey } from '../i18n'
import type { I18n } from '../i18n/useI18n'

export type PlainFailure = Exclude<FailureKind, 'tooBig'>

/** One message per failure that needs no parameter. They say why, never what was left changed: see failureText. */
export const FAILURE_MESSAGE: Record<PlainFailure, MessageKey> = {
  cancelled: 'drive.err.cancelled',
  auth: 'drive.err.auth',
  rate: 'drive.err.rate',
  network: 'drive.err.network',
  notFound: 'drive.err.notFound',
  scope: 'drive.err.scope',
  incomplete: 'drive.err.incomplete',
  other: 'drive.err.other',
}

/**
 * Why it failed, then what is true now: nothing changed when the task still has its data, or the folder is
 * linked without data and the dates stand (a failed scan of a newly chosen folder, or of one never scanned).
 */
export function failureText(t: I18n['t'], kind: FailureKind, limit: number, hasData: boolean): string {
  const why = kind === 'tooBig' ? t('drive.err.tooBig', { limit }) : t(FAILURE_MESSAGE[kind])
  return `${why} ${t(hasData ? 'drive.err.kept' : 'drive.err.linkedNoData')}`
}

export const BLOCK_MESSAGE: Record<DriveBlock, MessageKey> = {
  local: 'drive.block.local',
  signedOut: 'drive.block.signedOut',
  expired: 'drive.block.expired',
  scope: 'drive.block.scope',
  files: 'drive.block.files',
}
