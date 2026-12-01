import { useState } from 'react'
import { Button, Field, Input, makeStyles, tokens, Title2, Text, MessageBar, MessageBarBody, Dropdown, Option, Caption1 } from '@fluentui/react-components'
import { Person20Regular, LockClosed20Regular, Globe20Regular } from '@fluentui/react-icons'
import { useTranslation } from 'react-i18next'
import type { AppInfo, SessionInfo } from '@shared/ipc'
import { APP_CONFIG } from '@shared/app-config'
import { api } from '../lib/api'
import { useUi } from '../store/ui'
import { TitleBar } from '../shell/TitleBar'

const useStyles = makeStyles({
  root: { height: '100%', display: 'flex', flexDirection: 'column' },
  body: { flex: 1, display: 'grid', gridTemplateColumns: '1.1fr 1fr', minHeight: 0 },
  hero: { background: `radial-gradient(1200px 600px at 10% 10%, ${tokens.colorBrandBackground2}, transparent), linear-gradient(160deg, ${tokens.colorBrandBackground} 0%, ${tokens.colorBrandBackgroundPressed} 100%)`, color: 'white', padding: '56px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' },
  heroTitle: { fontSize: '40px', fontWeight: 700, lineHeight: 1.1, letterSpacing: '-0.5px' },
  heroSub: { fontSize: '16px', opacity: 0.9, maxWidth: '460px', marginTop: '16px', lineHeight: 1.5 },
  formWrap: { display: 'grid', placeItems: 'center', padding: '32px', background: tokens.colorNeutralBackground1 },
  form: { width: '360px', display: 'grid', gap: '16px' },
  skyline: { display: 'flex', alignItems: 'flex-end', gap: '10px', height: '160px', opacity: 0.35 }
})

export function Login({ info, onLogin }: { info: AppInfo | null; onLogin: (s: SessionInfo) => void }) {
  const s = useStyles()
  const { t } = useTranslation()
  const { lang, setLang } = useUi()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async () => {
    setBusy(true)
    setErr('')
    try {
      const sess = await api('auth.login', { username, password })
      onLogin(sess)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={s.root}>
      <TitleBar />
      <div className={s.body}>
        <div className={s.hero}>
          <div>
            <div style={{ fontSize: 14, letterSpacing: 2, opacity: 0.85, textTransform: 'uppercase' }}>{APP_CONFIG.tagline}</div>
            <div className={s.heroTitle} style={{ marginTop: 16 }}>{APP_CONFIG.name}</div>
            <div className={s.heroSub}>{t('setup.welcome')}</div>
          </div>
          <div className={s.skyline} aria-hidden>
            {[90, 140, 110, 160, 70, 120, 150, 95, 130, 80].map((h, i) => (
              <div key={i} style={{ width: 34, height: h, background: 'white', borderRadius: '3px 3px 0 0' }} />
            ))}
          </div>
          <Caption1 style={{ opacity: 0.85 }}>{t('login.offline')}</Caption1>
        </div>
        <div className={s.formWrap}>
          <form className={s.form} onSubmit={(e) => (e.preventDefault(), submit())}>
            <div>
              <Title2>{t('login.welcome')}</Title2>
              <Text block style={{ color: tokens.colorNeutralForeground3, marginTop: 4 }}>{t('login.title')}</Text>
            </div>
            {err && (
              <MessageBar intent="error">
                <MessageBarBody>{err}</MessageBarBody>
              </MessageBar>
            )}
            <Field label={t('login.username')}>
              <Input autoFocus value={username} onChange={(_, d) => setUsername(d.value)} contentBefore={<Person20Regular />} size="large" />
            </Field>
            <Field label={t('login.password')}>
              <Input type="password" value={password} onChange={(_, d) => setPassword(d.value)} contentBefore={<LockClosed20Regular />} size="large" />
            </Field>
            <Button appearance="primary" size="large" type="submit" disabled={busy || !username || !password}>
              {busy ? t('common.loading') : t('login.submit')}
            </Button>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Dropdown aria-label={t('shell.language')} value={lang === 'bn' ? 'বাংলা' : 'English'} selectedOptions={[lang]} onOptionSelect={(_, d) => setLang(d.optionValue as 'en' | 'bn')} style={{ minWidth: 130 }} expandIcon={<Globe20Regular />}>
                <Option value="en">English</Option>
                <Option value="bn">বাংলা</Option>
              </Dropdown>
              <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>v{info?.version} · {info?.dbEngine}</Caption1>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
