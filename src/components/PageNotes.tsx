import { useI18n } from '../i18n/useI18n'
import type { DriveStats } from '../model'

/** The pages found in a folder, and everything that is missing from that number. */
export function PageNotes({ stats }: { stats: DriveStats }) {
  const { t } = useI18n()
  const { pdf } = stats
  if (!pdf) return <p className="notice">{t('drive.pages.missing')}</p>
  const others = stats.fileCount - pdf.files
  return (
    <>
      <p className="muted">{t('drive.pages.total', { count: pdf.pages })}</p>
      {pdf.unreadable > 0 && <p className="notice">{t('drive.pages.unreadable', { count: pdf.unreadable })}</p>}
      {others > 0 && <p className="notice">{t('drive.pages.others', { count: others })}</p>}
    </>
  )
}
