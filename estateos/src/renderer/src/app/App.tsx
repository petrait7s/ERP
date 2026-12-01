import { useEffect, useMemo, useState } from 'react'
import { FluentProvider, Spinner } from '@fluentui/react-components'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { AppInfo } from '@shared/ipc'
import { useUi } from '../store/ui'
import { buildTheme, densityVars } from '../lib/theme'
import { api, onAuthError, onEvent } from '../lib/api'
import { ToastProvider } from '../lib/toast'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { ConfirmProvider } from '../components/ui'
import { Setup } from './Setup'
import { Login } from './Login'
import { LockScreen } from './LockScreen'
import { Shell } from '../shell/Shell'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15000 }, mutations: { retry: 0 } }
})

export function App() {
  const { theme, accent, density, lang, session, setSession } = useUi()
  const [prefersDark, setPrefersDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [phase, setPhase] = useState<'boot' | 'setup' | 'login' | 'app'>('boot')
  const [locked, setLocked] = useState(false)
  const { i18n } = useTranslation()

  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)')
    const h = () => setPrefersDark(m.matches)
    m.addEventListener('change', h)
    return () => m.removeEventListener('change', h)
  }, [])
  useEffect(() => {
    i18n.changeLanguage(lang)
    document.documentElement.lang = lang
  }, [lang, i18n])

  const fluentTheme = useMemo(() => buildTheme(theme, accent, prefersDark), [theme, accent, prefersDark])

  useEffect(() => {
    ;(async () => {
      try {
        const inf = await api('app.info')
        setInfo(inf)
        if (!inf.setupDone) return setPhase('setup')
        const me = await api('auth.me')
        if (me) {
          setSession(me)
          setPhase('app')
        } else setPhase('login')
      } catch (e) {
        console.error('boot failed', e)
        setPhase('login')
      }
    })()
  }, [setSession])

  useEffect(() => {
    const off1 = onAuthError((e) => {
      console.warn('auth error', e.message)
      if (/locked/i.test(e.message)) setLocked(true)
      else {
        setSession(null)
        setPhase('login')
      }
    })
    const off2 = onEvent('session:locked', () => setLocked(true))
    let last = 0
    const activity = () => {
      if (Date.now() - last > 20000) {
        last = Date.now()
        api('auth.activity').catch(() => undefined)
      }
    }
    window.addEventListener('keydown', activity)
    window.addEventListener('mousedown', activity)
    return () => {
      off1()
      off2()
      window.removeEventListener('keydown', activity)
      window.removeEventListener('mousedown', activity)
    }
  }, [setSession])

  return (
    <FluentProvider theme={fluentTheme} style={{ height: '100%', background: fluentTheme.colorNeutralBackground2, ...densityVars(density) }} className={lang === 'bn' ? 'lang-bn' : ''}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <ConfirmProvider>
          <ErrorBoundary>
            {phase === 'boot' && (
              <div style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
                <Spinner label="EstateOS" />
              </div>
            )}
            {phase === 'setup' && info && (
              <Setup
                info={info}
                onDone={async () => {
                  const me = await api('auth.me')
                  setSession(me)
                  setPhase(me ? 'app' : 'login')
                }}
              />
            )}
            {phase === 'login' && (
              <Login
                info={info}
                onLogin={(s) => {
                  queryClient.clear()
                  setSession(s)
                  useUi.getState().setLang(s.language)
                  setPhase('app')
                }}
              />
            )}
            {phase === 'app' && session && (
              <Shell
                info={info}
                onSignOut={async () => {
                  await api('auth.logout').catch(() => undefined)
                  setSession(null)
                  queryClient.clear()
                  setPhase('login')
                }}
                onLock={() => setLocked(true)}
              />
            )}
            {locked && phase === 'app' && <LockScreen onUnlocked={() => setLocked(false)} onSignOut={() => { setLocked(false); setSession(null); setPhase('login') }} />}
          </ErrorBoundary>
          </ConfirmProvider>
        </ToastProvider>
      </QueryClientProvider>
    </FluentProvider>
  )
}
