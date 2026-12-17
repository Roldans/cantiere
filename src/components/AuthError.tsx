import type { AuthErrorCode } from '../auth/session'
import { useI18n } from '../i18n/useI18n'

export function AuthError({ code }: { code: AuthErrorCode | null }) {
  const { t } = useI18n()
  if (!code) return null
  const text = {
    cancelled: t('auth.err.cancelled'),
    popup: t('auth.err.popup'),
    scopes: t('auth.err.scopes'),
    offline: t('auth.err.offline'),
    account: t('auth.err.account'),
    generic: t('auth.err.generic'),
  }[code]
  return <p className="auth-error" role="alert">{text}</p>
}
