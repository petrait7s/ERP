import { useState } from 'react'
import { Button, Field, Input, makeStyles, tokens, Title3, Text, MessageBar, MessageBarBody, Link } from '@fluentui/react-components'
import { LockClosed48Regular } from '@fluentui/react-icons'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { useUi } from '../store/ui'

const useStyles = makeStyles({
  overlay: { position: 'fixed', inset: 0, zIndex: 1000, backdropFilter: 'blur(14px)', background: 'rgba(20,24,28,0.45)', display: 'grid', placeItems: 'center' },
  card: { width: '360px', background: tokens.colorNeutralBackground1, borderRadius: '12px', padding: '28px', boxShadow: tokens.shadow64, display: 'grid', gap: '14px', justifyItems: 'center', textAlign: 'center' }
})

export function LockScreen({ onUnlocked, onSignOut }: { onUnlocked: () => void; onSignOut: () => void }) {
  const s = useStyles()
  const { t } = useTranslation()
  const session = useUi((x) => x.session)
  const [usePw, setUsePw] = useState(false)
  const [val, setVal] = useState('')
  const [err, setErr] = useState('')
  const unlock = async () => {
    try {
      await api('auth.unlock', usePw ? { password: val } : { pin: val })
      onUnlocked()
    } catch (e) {
      setErr((e as Error).message)
      setVal('')
    }
  }
  return (
    <div className={s.overlay}>
      <form className={s.card} onSubmit={(e) => (e.preventDefault(), unlock())}>
        <LockClosed48Regular color={tokens.colorBrandForeground1} />
        <Title3>{t('lock.title')}</Title3>
        <Text>{session?.fullName}</Text>
        <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>{t('lock.body')}</Text>
        {err && (
          <MessageBar intent="error">
            <MessageBarBody>{err}</MessageBarBody>
          </MessageBar>
        )}
        <Field label={usePw ? t('login.password') : t('lock.pin')} style={{ width: '100%' }}>
          <Input autoFocus type="password" value={val} onChange={(_, d) => setVal(d.value)} />
        </Field>
        <Button appearance="primary" type="submit" style={{ width: '100%' }} disabled={!val}>
          {t('lock.unlock')}
        </Button>
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
          <Link onClick={() => setUsePw(!usePw)}>{usePw ? t('lock.pin') : t('lock.usePassword')}</Link>
          <Link onClick={() => api('auth.logout').finally(onSignOut)}>{t('shell.signOut')}</Link>
        </div>
      </form>
    </div>
  )
}
