import './lib/silenceConsole'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'react-toastify'
import { registerSW } from 'virtual:pwa-register'
import i18n from './i18n'
import { installConnectivityManager } from './lib/connectivity'
import { installSystemTheme } from './lib/systemTheme'
import './lib/authFetchInterceptor'
import './index.css'
import './styles/system.css'
import './styles/notifications.css'
import App from './App.tsx'

const updateToastId = 'pwa-update-available'
installSystemTheme()
installConnectivityManager()

const updateSW = registerSW({
  onNeedRefresh() {
    toast.info(
      <div className="space-y-3">
        <p>{i18n.t('pwa.updateAvailable')}</p>
        <button
          type="button"
          className="rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          onClick={() => {
            toast.dismiss(updateToastId)
            void updateSW(true)
          }}
        >
          {i18n.t('pwa.update')}
        </button>
      </div>,
      {
        toastId: updateToastId,
        autoClose: false,
        closeOnClick: false,
        draggable: false,
      },
    )
  },
  onRegisterError(error) {
    console.error('Service worker registration failed:', error)
  },
})

// Never inside another site's page: a hidden frame could make a signed-in
// person press a button without knowing it (clickjacking).
if (window.top === window.self) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
