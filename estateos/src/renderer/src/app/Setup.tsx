import { useState } from 'react'
import { Button, Field, Input, makeStyles, tokens, Title2, Text, MessageBar, MessageBarBody, Checkbox, RadioGroup, Radio, Spinner, Caption1 } from '@fluentui/react-components'
import { CheckmarkCircle20Filled, Circle20Regular, Database20Regular } from '@fluentui/react-icons'
import { useTranslation } from 'react-i18next'
import type { AppInfo } from '@shared/ipc'
import { APP_CONFIG } from '@shared/app-config'
import { isValidBdMobile, isValidEmail } from '@shared/bd'
import { api } from '../lib/api'
import { useUi, type ThemeMode } from '../store/ui'
import { TitleBar } from '../shell/TitleBar'

const useStyles = makeStyles({
  root: { height: '100%', display: 'flex', flexDirection: 'column' },
  body: { flex: 1, display: 'grid', gridTemplateColumns: '280px 1fr', minHeight: 0 },
  steps: { background: tokens.colorNeutralBackground3, padding: '32px 24px', display: 'grid', alignContent: 'start', gap: '14px', borderRight: `1px solid ${tokens.colorNeutralStroke2}` },
  step: { display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px' },
  main: { padding: '40px 56px', overflow: 'auto' },
  card: { maxWidth: '640px', display: 'grid', gap: '16px' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' },
  foot: { display: 'flex', gap: '8px', marginTop: '12px' }
})

export function Setup({ info, onDone }: { info: AppInfo; onDone: () => void }) {
  const s = useStyles()
  const { t } = useTranslation()
  const ui = useUi()
  const [step, setStep] = useState(0)
  const [company, setCompany] = useState({ name: '', name_bn: '', address: '', phone: '', email: '', tin: '', bin: '' })
  const year = new Date().getMonth() >= 6 ? new Date().getFullYear() : new Date().getFullYear() - 1
  const [fy, setFy] = useState(`${year}-07-01`)
  const [admin, setAdmin] = useState({ username: 'admin', full_name: '', password: '', confirm: '' })
  const [demo, setDemo] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const steps = [t('setup.company'), t('setup.preferences'), t('setup.database'), t('setup.admin'), t('setup.finish')]

  const valid = [
    company.name.trim().length >= 2 && (!company.phone || isValidBdMobile(company.phone) || company.phone.length > 5) && (!company.email || isValidEmail(company.email)),
    /^\d{4}-\d{2}-\d{2}$/.test(fy),
    true,
    admin.username.length >= 3 && admin.full_name.length >= 2 && admin.password.length >= 8 && /\d/.test(admin.password) && /[a-z]/i.test(admin.password) && admin.password === admin.confirm,
    true
  ]

  const run = async () => {
    setBusy(true)
    setErr('')
    try {
      await api('setup.run', { company: Object.fromEntries(Object.entries(company).filter(([, v]) => v)) as any, fiscalYearStart: fy, language: ui.lang, admin: { username: admin.username, full_name: admin.full_name, password: admin.password }, demo })
      onDone()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  const c = (k: keyof typeof company) => ({ value: company[k], onChange: (_: unknown, d: { value: string }) => setCompany({ ...company, [k]: d.value }) })
  return (
    <div className={s.root}>
      <TitleBar />
      <div className={s.body}>
        <div className={s.steps}>
          <Title2 style={{ marginBottom: 12 }}>{APP_CONFIG.name}</Title2>
          {steps.map((x, i) => (
            <div key={x} className={s.step} style={{ fontWeight: i === step ? 600 : 400, color: i <= step ? tokens.colorNeutralForeground1 : tokens.colorNeutralForeground3 }}>
              {i < step ? <CheckmarkCircle20Filled color={tokens.colorBrandForeground1} /> : <Circle20Regular />}
              {x}
            </div>
          ))}
        </div>
        <div className={s.main}>
          <div className={`${s.card} fade-in`} key={step}>
            <Title2>{t('setup.title')} — {steps[step]}</Title2>
            {err && (
              <MessageBar intent="error">
                <MessageBarBody>{err}</MessageBarBody>
              </MessageBar>
            )}
            {step === 0 && (
              <>
                <Text>{t('setup.welcome')}</Text>
                <div className={s.grid}>
                  <Field label="Company name" required>
                    <Input {...c('name')} autoFocus />
                  </Field>
                  <Field label="কোম্পানির নাম (বাংলা)">
                    <Input {...c('name_bn')} />
                  </Field>
                  <Field label="Address" style={{ gridColumn: 'span 2' }}>
                    <Input {...c('address')} />
                  </Field>
                  <Field label="Phone">
                    <Input {...c('phone')} placeholder="01XXXXXXXXX" />
                  </Field>
                  <Field label="Email" validationMessage={company.email && !isValidEmail(company.email) ? 'Invalid email' : undefined}>
                    <Input {...c('email')} />
                  </Field>
                  <Field label="TIN">
                    <Input {...c('tin')} />
                  </Field>
                  <Field label="VAT BIN">
                    <Input {...c('bin')} />
                  </Field>
                </div>
              </>
            )}
            {step === 1 && (
              <div className={s.grid}>
                <Field label={t('shell.language')}>
                  <RadioGroup value={ui.lang} onChange={(_, d) => ui.setLang(d.value as 'en' | 'bn')}>
                    <Radio value="en" label="English" />
                    <Radio value="bn" label="বাংলা" />
                  </RadioGroup>
                </Field>
                <Field label={t('shell.theme')}>
                  <RadioGroup value={ui.theme} onChange={(_, d) => ui.setTheme(d.value as ThemeMode)}>
                    <Radio value="light" label={t('set.light')} />
                    <Radio value="dark" label={t('set.dark')} />
                    <Radio value="system" label={t('set.system')} />
                  </RadioGroup>
                </Field>
                <Field label={t('setup.fy')} hint="Bangladesh fiscal year normally starts 1 July">
                  <Input type="date" value={fy} onChange={(_, d) => setFy(d.value)} />
                </Field>
              </div>
            )}
            {step === 2 && (
              <>
                <RadioGroup value="sqlite">
                  <Radio value="sqlite" label={t('setup.dbLocal')} />
                </RadioGroup>
                <MessageBar intent="info" icon={<Database20Regular />}>
                  <MessageBarBody>{t('setup.dbLater')}</MessageBarBody>
                </MessageBar>
                <Caption1>{info.dbLabel}</Caption1>
              </>
            )}
            {step === 3 && (
              <div className={s.grid}>
                <Field label="Full name" required>
                  <Input value={admin.full_name} onChange={(_, d) => setAdmin({ ...admin, full_name: d.value })} autoFocus />
                </Field>
                <Field label={t('login.username')} required>
                  <Input value={admin.username} onChange={(_, d) => setAdmin({ ...admin, username: d.value.toLowerCase() })} />
                </Field>
                <Field label={t('login.password')} required hint="At least 8 characters with letters and numbers">
                  <Input type="password" value={admin.password} onChange={(_, d) => setAdmin({ ...admin, password: d.value })} />
                </Field>
                <Field label={t('pw.confirm')} required validationMessage={admin.confirm && admin.confirm !== admin.password ? t('pw.mismatch') : undefined}>
                  <Input type="password" value={admin.confirm} onChange={(_, d) => setAdmin({ ...admin, confirm: d.value })} />
                </Field>
              </div>
            )}
            {step === 4 && (
              <>
                <Text>
                  <b>{company.name}</b> · FY {fy} · {ui.lang === 'bn' ? 'বাংলা' : 'English'} · {admin.username}
                </Text>
                <Checkbox checked={demo} onChange={(_, d) => setDemo(!!d.checked)} label={t('setup.demo')} />
                {busy && <Spinner label={t('setup.running')} />}
              </>
            )}
            <div className={s.foot}>
              {step > 0 && (
                <Button disabled={busy} onClick={() => setStep(step - 1)}>
                  {t('common.back')}
                </Button>
              )}
              {step < 4 ? (
                <Button appearance="primary" disabled={!valid[step]} onClick={() => setStep(step + 1)}>
                  {t('common.next')}
                </Button>
              ) : (
                <Button appearance="primary" disabled={busy} onClick={run}>
                  {t('common.finish')}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
