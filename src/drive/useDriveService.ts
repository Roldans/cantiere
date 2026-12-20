import { useMemo } from 'react'
import { useAuth } from '../auth/useAuth'
import { createBrowserDrive } from './browser'
import type { DriveService } from './service'

/** One Drive service per mounted app (the app remounts when the Google account changes, so pasted resource keys never cross accounts). */
export function useDriveService(): DriveService {
  const { accountKey, getAccessToken, reportUnauthorized } = useAuth()
  return useMemo(() => createBrowserDrive({ getToken: getAccessToken, onUnauthorized: reportUnauthorized }, accountKey ?? ''), [accountKey, getAccessToken, reportUnauthorized])
}
