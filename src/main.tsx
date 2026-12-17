import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './auth/AuthProvider'
import { Gate } from './components/Gate'
import { I18nProvider } from './i18n/I18nProvider'
import { resolveLang } from './i18n/langStore'

// Resolved (and persisted) before the first render and before anything writes projects.
const lang = resolveLang()
document.documentElement.lang = lang

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider initial={lang}>
      <AuthProvider>
        <Gate>
          <App />
        </Gate>
      </AuthProvider>
    </I18nProvider>
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {})
}
