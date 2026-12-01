import { useEffect, useState } from 'react'
import { Button, Field, Input, Switch, Dropdown, Option, Text, Caption1, tokens, MessageBar, MessageBarBody, RadioGroup, Radio, Spinner, Textarea, Checkbox, Badge, ProgressBar, Link } from '@fluentui/react-components'
import { Save20Regular, Add20Regular, PlugConnected20Regular, ArrowSync20Regular, Copy20Regular, Folder20Regular, ShieldCheckmark20Regular, ArrowDownload20Regular, Delete20Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { APP_CONFIG } from '@shared/app-config'
import { MODULES, PERM_ACTIONS, label as lbl } from '@shared/schema'
import { SPECIAL_PERMS, hasPerm } from '@shared/permissions'
import type { DbConfig, Engine, MigrationReport, Row } from '@shared/ipc'
import { useUi, type Tab, type Accent, type ThemeMode } from '../../store/ui'
import { api, onEvent } from '../../lib/api'
import { useToast } from '../../lib/toast'
import { useFmt } from '../../lib/format'
import { Page, PageHeader, Card, useConfirm, Skeleton } from '../../components/ui'
import { DataGrid } from '../../components/DataGrid'
import { ImageInput } from '../../components/fields'

const SECTIONS = ['company', 'general', 'appearance', 'users', 'numbering', 'approvals', 'tax', 'print', 'database', 'backup', 'license', 'updates', 'demo', 'about'] as const
type Section = (typeof SECTIONS)[number]

export default function Settings({ tab }: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const [sec, setSec] = useState<Section>((tab.params?.section as Section) ?? 'company')
  useEffect(() => {
    if (tab.params?.section) setSec(tab.params.section as Section)
  }, [tab.params?.section])
  const label: Record<Section, string> = { company: t('set.company'), general: t('set.general'), appearance: t('set.appearance'), users: t('set.users'), numbering: t('set.numbering'), approvals: t('set.approvals'), tax: t('set.tax'), print: t('set.print'), database: t('set.database'), backup: t('set.backup'), license: t('set.license'), updates: t('set.updates'), demo: t('set.demo'), about: t('set.about') }
  return (
    <Page>
      <PageHeader title={t('nav.settings')} subtitle={label[sec]} />
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '230px 1fr', minHeight: 0 }}>
        <div style={{ borderRight: `1px solid ${tokens.colorNeutralStroke3}`, padding: 8, overflowY: 'auto', background: tokens.colorNeutralBackground2 }}>
          {SECTIONS.map((s) => (
            <div key={s} onClick={() => setSec(s)} role="link" tabIndex={0} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontWeight: s === sec ? 600 : 400, background: s === sec ? tokens.colorSubtleBackgroundSelected : undefined }}>{label[s]}</div>
          ))}
          <div onClick={() => ui.openTab({ kind: 'page', page: 'import', title: t('nav.import') })} style={{ padding: '8px 12px', cursor: 'pointer' }}>{t('set.import')} ↗</div>
        </div>
        <div style={{ overflowY: 'auto', padding: 16, background: tokens.colorNeutralBackground2 }} className="fade-in" key={sec}>
          {sec === 'company' && <CompanySection />}
          {sec === 'general' && <GeneralSection />}
          {sec === 'appearance' && <AppearanceSection />}
          {sec === 'users' && <UsersSection />}
          {sec === 'numbering' && <ListLink entity="number_series" text="Edit document number prefixes and next numbers." />}
          {sec === 'approvals' && <ListLink entity="approval_rules" text="Configure which documents need approval, from which amount, and by which roles (up to 3 levels)." />}
          {sec === 'tax' && <ListLink entity="tax_rates" text="Default VAT, VDS, AIT and TDS rates used on bills and contractor payments." />}
          {sec === 'print' && <ListLink entity="print_templates" text="Override any built-in template with your own HTML. Placeholders: {{company.name}}, {{record.code}}, {{record.amount_text}}, {{record.amount_words_bn}}, {{customer.name}}, {{unit.code}}, {{project.name}}, {{today}}. Template keys: money_receipt, sale_agreement, allotment_letter, demand_letter, purchase_order, voucher, payslips…" />}
          {sec === 'database' && <DatabaseSection />}
          {sec === 'backup' && <BackupSection />}
          {sec === 'license' && <LicenseSection />}
          {sec === 'updates' && <UpdatesSection />}
          {sec === 'demo' && <DemoSection />}
          {sec === 'about' && <AboutSection />}
        </div>
      </div>
    </Page>
  )
}

function ListLink({ entity, text }: { entity: string; text: string }) {
  const ui = useUi()
  const q = useQuery({ queryKey: ['list', entity, 'settings'], queryFn: () => api('entity.list', { entity, limit: 500 }) })
  const cols = Object.keys(q.data?.rows[0] ?? {}).filter((k) => !['id', 'company_id', 'created_at', 'updated_at', 'created_by', 'updated_by', 'deleted_at', 'version', 'device_id', 'body', 'permissions'].includes(k)).slice(0, 7)
  return (
    <Card title={entity.replace(/_/g, ' ')} actions={<Button size="small" icon={<Add20Regular />} onClick={() => ui.openTab({ kind: 'record', entity, title: 'New' })}>New</Button>}>
      <Text block style={{ marginBottom: 8 }}>{text}</Text>
      <div style={{ height: 420 }}>
        <DataGrid columns={cols.map((c) => ({ key: c, label: c.replace(/_/g, ' '), render: (r: Row) => (typeof r[c] === 'object' ? '' : r[c] === true ? '✓' : r[c] === false ? '' : String(r[c] ?? '')) }))} rows={q.data?.rows ?? []} onOpen={(r) => ui.openTab({ kind: 'record', entity, recordId: r.id, title: String(r.name ?? r.series ?? r.template_key ?? entity) })} showTotals={false} loading={q.isLoading} />
      </div>
    </Card>
  )
}

function CompanySection() {
  const ui = useUi()
  const toast = useToast()
  const [c, setC] = useState<Row | null>(null)
  useEffect(() => {
    api('entity.get', { entity: 'companies', id: ui.session!.companyId }).then((r) => setC(r.row))
  }, [ui.session])
  if (!c) return <Skeleton />
  const f = (k: string, l: string, span = 1) => <Field label={l} style={{ gridColumn: `span ${span}` }}><Input value={c[k] ?? ''} onChange={(_, d) => setC({ ...c, [k]: d.value })} /></Field>
  return (
    <Card title="Company profile & letterhead" actions={<Button appearance="primary" icon={<Save20Regular />} onClick={async () => { try { const r = await api('entity.save', { entity: 'companies', data: c }); setC(r.row); toast('Saved') } catch (e) { toast((e as Error).message, { intent: 'error' }) } }}>Save</Button>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
        {f('name', 'Company name', 2)}{f('name_bn', 'নাম (বাংলা)', 2)}{f('address', 'Address', 2)}{f('address_bn', 'ঠিকানা (বাংলা)', 2)}{f('phone', 'Phone')}{f('email', 'Email')}{f('website', 'Website')}{f('short_code', 'Short code')}{f('tin', 'TIN')}{f('bin', 'VAT BIN')}{f('trade_license', 'Trade licence')}{f('rehab_no', 'REHAB no.')}
        <Field label="Logo (used on letterhead)" style={{ gridColumn: 'span 2' }}><ImageInput value={c.logo} onChange={(v) => setC({ ...c, logo: v })} /></Field>
        <Field label="Letterhead footer" style={{ gridColumn: 'span 2' }}><Textarea value={c.letterhead_note ?? ''} onChange={(_, d) => setC({ ...c, letterhead_note: d.value })} /></Field>
      </div>
    </Card>
  )
}

const GENERAL_KEYS = ['format.bnDigits', 'format.banglaCalendar', 'format.weekStartSaturday', 'sales.discountApprovalPct', 'sales.holdDays', 'sales.cancellationDeductionPct', 'sales.defaultLateFeePct', 'sales.defaultGraceDays', 'sales.transferFee', 'alerts.dueDays', 'alerts.permitDays', 'session.timeoutMin', 'print.showLogo', 'print.footer', 'print.signatories']

function GeneralSection() {
  const toast = useToast()
  const qc = useQueryClient()
  const [v, setV] = useState<Row | null>(null)
  useEffect(() => {
    api('settings.get', { keys: GENERAL_KEYS }).then(setV)
  }, [])
  if (!v) return <Skeleton />
  const sw = (k: string, l: string) => <Switch label={l} checked={!!v[k]} onChange={(_, d) => setV({ ...v, [k]: d.checked })} />
  const num = (k: string, l: string, hint?: string) => <Field label={l} hint={hint}><Input type="number" value={String(v[k] ?? '')} onChange={(_, d) => setV({ ...v, [k]: Number(d.value) })} /></Field>
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card title="Numbers & dates">
        <div style={{ display: 'grid', gap: 8 }}>{sw('format.bnDigits', 'Show Bangla digits (০১২৩) in Bangla mode and prints')}{sw('format.banglaCalendar', 'Show Bangla calendar date (বঙ্গাব্দ) on letters')}{sw('format.weekStartSaturday', 'Week starts on Saturday')}</div>
      </Card>
      <Card title="Sales rules">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          {num('sales.discountApprovalPct', 'Discount needing approval (%)')}{num('sales.holdDays', 'Default unit hold (days)')}{num('sales.cancellationDeductionPct', 'Cancellation deduction (%)')}{num('sales.defaultLateFeePct', 'Late fee % per month')}{num('sales.defaultGraceDays', 'Grace days')}
          <Field label="Transfer fee (Tk)"><Input type="number" value={String((v['sales.transferFee'] ?? 0) / 100)} onChange={(_, d) => setV({ ...v, 'sales.transferFee': Math.round(Number(d.value) * 100) })} /></Field>
        </div>
      </Card>
      <Card title="Alerts, security & printing">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          {num('alerts.dueDays', 'Remind installments due within (days)')}{num('alerts.permitDays', 'Warn permits expiring within (days)')}{num('session.timeoutMin', 'Auto-lock after idle (minutes, 0 = never)')}
          <Field label="Print footer" style={{ gridColumn: 'span 2' }}><Input value={v['print.footer'] ?? ''} onChange={(_, d) => setV({ ...v, 'print.footer': d.value })} /></Field>
          <div style={{ alignSelf: 'end' }}>{sw('print.showLogo', 'Logo on prints')}</div>
          <Field label="Signature captions (separate with |)" style={{ gridColumn: 'span 3' }}><Input value={v['print.signatories'] ?? ''} onChange={(_, d) => setV({ ...v, 'print.signatories': d.value })} /></Field>
        </div>
      </Card>
      <div><Button appearance="primary" icon={<Save20Regular />} onClick={async () => { try { await api('settings.set', { values: v }); qc.invalidateQueries({ queryKey: ['settings'] }); toast('Saved') } catch (e) { toast((e as Error).message, { intent: 'error' }) } }}>Save settings</Button></div>
    </div>
  )
}

function AppearanceSection() {
  const { t } = useTranslation()
  const ui = useUi()
  const accents: Accent[] = ['teal', 'blue', 'purple', 'green', 'orange', 'red']
  const colors: Record<Accent, string> = { teal: '#0f6c6c', blue: '#0f5fbf', purple: '#6b3fa0', green: '#2f7d32', orange: '#c35a0a', red: '#b3261e' }
  return (
    <Card title={t('set.appearance')}>
      <div style={{ display: 'grid', gap: 16 }}>
        <Field label={t('shell.theme')}>
          <RadioGroup layout="horizontal" value={ui.theme} onChange={(_, d) => ui.setTheme(d.value as ThemeMode)}>
            <Radio value="light" label={t('set.light')} /><Radio value="dark" label={t('set.dark')} /><Radio value="contrast" label={t('set.contrast')} /><Radio value="system" label={t('set.system')} />
          </RadioGroup>
        </Field>
        <Field label={t('set.accent')}>
          <div style={{ display: 'flex', gap: 10 }}>{accents.map((a) => <button key={a} aria-label={a} onClick={() => ui.setAccent(a)} style={{ width: 34, height: 34, borderRadius: 17, border: ui.accent === a ? `3px solid ${tokens.colorNeutralForeground1}` : '2px solid transparent', background: colors[a], cursor: 'pointer' }} />)}</div>
        </Field>
        <Field label={t('set.density')}>
          <RadioGroup layout="horizontal" value={ui.density} onChange={(_, d) => ui.setDensity(d.value as 'comfortable' | 'compact')}><Radio value="comfortable" label={t('set.comfortable')} /><Radio value="compact" label={t('set.compact')} /></RadioGroup>
        </Field>
        <Field label={t('shell.language')}>
          <RadioGroup layout="horizontal" value={ui.lang} onChange={(_, d) => ui.setLang(d.value as 'en' | 'bn')}><Radio value="en" label="English" /><Radio value="bn" label="বাংলা" /></RadioGroup>
        </Field>
      </div>
    </Card>
  )
}

function UsersSection() {
  const toast = useToast()
  const ui = useUi()
  const qc = useQueryClient()
  const users = useQuery({ queryKey: ['users'], queryFn: () => api('entity.list', { entity: 'users', limit: 500 }) })
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api('entity.list', { entity: 'roles', limit: 100 }) })
  const projects = useQuery({ queryKey: ['lookup', 'projects', 'all'], queryFn: () => api('entity.lookup', { entity: 'projects', limit: 200 }) })
  const [u, setU] = useState<Row | null>(null)
  const [pw, setPw] = useState('')
  const [role, setRole] = useState<Row | null>(null)
  const canManage = hasPerm(ui.session?.permissions ?? [], 'admin', 'users')
  const saveUser = async () => {
    try {
      await api('users.save', { data: u!, password: pw || undefined })
      toast('User saved')
      setU(null)
      setPw('')
      qc.invalidateQueries({ queryKey: ['users'] })
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  const saveRole = async () => {
    try {
      await api('roles.save', { data: role! })
      toast('Role saved')
      setRole(null)
      qc.invalidateQueries({ queryKey: ['roles'] })
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  const perms: string[] = Array.isArray(role?.permissions) ? role!.permissions : []
  const toggle = (p: string) => setRole({ ...role!, permissions: perms.includes(p) ? perms.filter((x) => x !== p) : [...perms, p] })
  if (!canManage) return <MessageBar intent="warning"><MessageBarBody>You need the “Manage users and roles” permission.</MessageBarBody></MessageBar>
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card title="Users" actions={<Button size="small" icon={<Add20Regular />} onClick={() => setU({ is_active: true, language: 'en', role_id: roles.data?.rows.find((r) => r.name === 'Viewer')?.id })}>New user</Button>}>
        <div style={{ height: 260 }}>
          <DataGrid columns={[{ key: 'username', label: 'Username' }, { key: 'full_name', label: 'Name', width: 200 }, { key: 'role', label: 'Role', render: (r) => roles.data?.rows.find((x) => x.id === r.role_id)?.name ?? '' }, { key: 'phone', label: 'Mobile' }, { key: 'is_active', label: 'Active', type: 'bool', width: 70 }, { key: 'last_login', label: 'Last login', render: (r) => (r.last_login ? new Date(r.last_login).toLocaleString() : '') }]} rows={users.data?.rows ?? []} onOpen={(r) => { setU({ ...r, project_access: r.project_access ?? [] }); setPw('') }} showTotals={false} />
        </div>
        {u && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginTop: 12, padding: 12, border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: 8 }}>
            <Field label="Username" required><Input value={u.username ?? ''} disabled={!!u.id} onChange={(_, d) => setU({ ...u, username: d.value })} /></Field>
            <Field label="Full name" required><Input value={u.full_name ?? ''} onChange={(_, d) => setU({ ...u, full_name: d.value })} /></Field>
            <Field label="Role" required><Dropdown value={roles.data?.rows.find((r) => r.id === u.role_id)?.name ?? ''} onOptionSelect={(_, d) => setU({ ...u, role_id: d.optionValue })}>{(roles.data?.rows ?? []).map((r) => <Option key={r.id} value={r.id}>{r.name}</Option>)}</Dropdown></Field>
            <Field label={u.id ? 'New password (leave empty to keep)' : 'Password'} required={!u.id}><Input type="password" value={pw} onChange={(_, d) => setPw(d.value)} /></Field>
            <Field label="Mobile"><Input value={u.phone ?? ''} onChange={(_, d) => setU({ ...u, phone: d.value })} /></Field>
            <Field label="Email"><Input value={u.email ?? ''} onChange={(_, d) => setU({ ...u, email: d.value })} /></Field>
            <Field label="Language"><Dropdown value={u.language === 'bn' ? 'বাংলা' : 'English'} onOptionSelect={(_, d) => setU({ ...u, language: d.optionValue })}><Option value="en">English</Option><Option value="bn">বাংলা</Option></Dropdown></Field>
            <div style={{ alignSelf: 'end' }}><Switch label="Active" checked={!!u.is_active} onChange={(_, d) => setU({ ...u, is_active: d.checked })} /></div>
            <Field label="Project access (none ticked = all projects)" style={{ gridColumn: 'span 4' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{(projects.data ?? []).map((p) => <Checkbox key={p.id} label={p.label} checked={(u.project_access ?? []).includes(p.id)} onChange={(_, d) => setU({ ...u, project_access: d.checked ? [...(u.project_access ?? []), p.id] : (u.project_access ?? []).filter((x: string) => x !== p.id) })} />)}</div>
            </Field>
            <div style={{ gridColumn: 'span 4', display: 'flex', gap: 8 }}><Button appearance="primary" onClick={saveUser}>Save user</Button><Button onClick={() => setU(null)}>Cancel</Button></div>
          </div>
        )}
      </Card>
      <Card title="Roles & permissions" actions={<Button size="small" icon={<Add20Regular />} onClick={() => setRole({ name: '', description: '', permissions: [] })}>New role</Button>}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{(roles.data?.rows ?? []).map((r) => <Button key={r.id} size="small" appearance={role?.id === r.id ? 'primary' : 'secondary'} onClick={() => setRole(r)}>{r.name}</Button>)}</div>
        {role && (
          <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', gap: 12 }}>
              <Field label="Role name"><Input value={role.name} onChange={(_, d) => setRole({ ...role, name: d.value })} disabled={role.is_system && role.name === 'Owner'} /></Field>
              <Field label="Description" style={{ flex: 1 }}><Input value={role.description ?? ''} onChange={(_, d) => setRole({ ...role, description: d.value })} /></Field>
            </div>
            {perms.includes('*') ? <MessageBar><MessageBarBody>Full access to everything.</MessageBarBody></MessageBar> : (
              <table style={{ borderCollapse: 'collapse' }}>
                <thead><tr><th style={{ textAlign: 'left', padding: 4 }}>Module</th>{PERM_ACTIONS.map((a) => <th key={a} style={{ padding: 4, fontSize: 12 }}>{a}</th>)}<th style={{ fontSize: 12 }}>all</th></tr></thead>
                <tbody>
                  {MODULES.filter((m) => m.id !== 'admin').map((m) => (
                    <tr key={m.id} style={{ borderTop: `1px solid ${tokens.colorNeutralStroke3}` }}>
                      <td style={{ padding: 4 }}>{lbl(m.label, ui.lang)}</td>
                      {PERM_ACTIONS.map((a) => <td key={a} style={{ textAlign: 'center' }}><Checkbox checked={perms.includes(`${m.id}.${a}`) || perms.includes(`${m.id}.*`)} disabled={perms.includes(`${m.id}.*`)} onChange={() => toggle(`${m.id}.${a}`)} /></td>)}
                      <td style={{ textAlign: 'center' }}><Checkbox checked={perms.includes(`${m.id}.*`)} onChange={() => toggle(`${m.id}.*`)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!perms.includes('*') && <div style={{ display: 'grid', gap: 4 }}>{SPECIAL_PERMS.map((p) => <Checkbox key={p.id} label={lbl(p.label, ui.lang)} checked={perms.includes(p.id)} onChange={() => toggle(p.id)} />)}</div>}
            <div style={{ display: 'flex', gap: 8 }}><Button appearance="primary" onClick={saveRole}>Save role</Button><Button onClick={() => setRole(null)}>Cancel</Button></div>
          </div>
        )}
      </Card>
    </div>
  )
}

function DatabaseSection() {
  const toast = useToast()
  const confirm = useConfirm()
  const status = useQuery({ queryKey: ['db.status'], queryFn: () => api('db.status') })
  const [cfg, setCfg] = useState<DbConfig>({ engine: 'postgres', host: 'localhost', port: 5432, database: 'estateos', user: '', password: '', ssl: false })
  const [test, setTest] = useState<{ ok: boolean; detail: string } | null>(null)
  const [report, setReport] = useState<MigrationReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number; label?: string } | null>(null)
  useEffect(() => onEvent<{ done: number; total: number; label?: string }>('progress', setProgress), [])
  const ports: Record<Engine, number> = { sqlite: 0, postgres: 5432, mysql: 3306, mssql: 1433 }
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }
  return (
    <div style={{ display: 'grid', gap: 12, maxWidth: 900 }}>
      <Card title="Current database">
        {status.data && <Text block><Badge appearance="tint" color={status.data.ok ? 'success' : 'danger'}>{status.data.ok ? 'Connected' : 'Problem'}</Badge> {status.data.label}</Text>}
        <Caption1 block>Schema {status.data?.schemaVersion}{status.data?.sizeBytes ? ` · ${(status.data.sizeBytes / 1048576).toFixed(1)} MB` : ''} · {status.data?.detail}</Caption1>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <Button icon={<ShieldCheckmark20Regular />} onClick={async () => { const r = await api('db.integrity'); toast(r.ok ? 'Integrity OK' : r.detail, { intent: r.ok ? 'success' : 'error' }) }}>Integrity check</Button>
          <Button icon={<ArrowDownload20Regular />} disabled={busy} onClick={() => run(async () => { const r = await api('db.exportSqlite'); if (r) setReport(r) })}>Export to standalone SQLite file</Button>
        </div>
      </Card>
      <Card title="Connect a server database (PostgreSQL / MySQL / SQL Server)">
        <MessageBar intent="info" style={{ marginBottom: 10 }}><MessageBarBody>Create an empty database on the server first. A full backup is taken automatically before switching. Data is copied and verified table-by-table (row counts + checksums); if anything fails you stay on the current database.</MessageBarBody></MessageBar>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          <Field label="Engine"><Dropdown value={{ sqlite: 'SQLite (file)', postgres: 'PostgreSQL', mysql: 'MySQL / MariaDB', mssql: 'Microsoft SQL Server' }[cfg.engine]} onOptionSelect={(_, d) => setCfg({ ...cfg, engine: d.optionValue as Engine, port: ports[d.optionValue as Engine] })}>{(['postgres', 'mysql', 'mssql', 'sqlite'] as Engine[]).map((e) => <Option key={e} value={e}>{{ sqlite: 'SQLite (file)', postgres: 'PostgreSQL', mysql: 'MySQL / MariaDB', mssql: 'Microsoft SQL Server' }[e]}</Option>)}</Dropdown></Field>
          {cfg.engine === 'sqlite' ? (
            <Field label="File path" style={{ gridColumn: 'span 2' }}><Input value={cfg.file ?? ''} onChange={(_, d) => setCfg({ ...cfg, file: d.value })} placeholder="D:\\EstateOS\\data.db" /></Field>
          ) : (
            <>
              <Field label="Host"><Input value={cfg.host ?? ''} onChange={(_, d) => setCfg({ ...cfg, host: d.value })} /></Field>
              <Field label="Port"><Input type="number" value={String(cfg.port ?? '')} onChange={(_, d) => setCfg({ ...cfg, port: Number(d.value) })} /></Field>
              <Field label="Database"><Input value={cfg.database ?? ''} onChange={(_, d) => setCfg({ ...cfg, database: d.value })} /></Field>
              <Field label="Username"><Input value={cfg.user ?? ''} onChange={(_, d) => setCfg({ ...cfg, user: d.value })} /></Field>
              <Field label="Password (stored encrypted)"><Input type="password" value={cfg.password ?? ''} onChange={(_, d) => setCfg({ ...cfg, password: d.value })} /></Field>
              <Switch label="Use SSL / encryption" checked={!!cfg.ssl} onChange={(_, d) => setCfg({ ...cfg, ssl: d.checked })} />
              <Switch label="Trust server certificate" checked={!!cfg.trustServerCertificate} onChange={(_, d) => setCfg({ ...cfg, trustServerCertificate: d.checked })} />
            </>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
          <Button icon={<PlugConnected20Regular />} disabled={busy} onClick={() => run(async () => setTest(await api('db.test', cfg)))}>Test connection</Button>
          <Button icon={<ArrowSync20Regular />} disabled={busy || !test?.ok} onClick={() => run(async () => setReport(await api('db.migrateTo', { config: cfg })))}>Copy data only (dry run)</Button>
          <Button appearance="primary" disabled={busy || !test?.ok} onClick={async () => { if (await confirm({ title: 'Switch database', body: 'Copy all data to the new database and switch to it? You will need to sign in again.' })) run(async () => { const r = await api('db.switch', { config: cfg, migrateData: true }); setReport(r); if (r.ok) setTimeout(() => location.reload(), 1500) }) }}>Migrate & switch</Button>
          {busy && <Spinner size="tiny" />}
        </div>
        {test && <MessageBar intent={test.ok ? 'success' : 'error'} style={{ marginTop: 8 }}><MessageBarBody>{test.ok ? 'Connection successful' : test.detail}</MessageBarBody></MessageBar>}
        {progress && <div style={{ marginTop: 8 }}><ProgressBar value={progress.total ? progress.done / progress.total : 0} /><Caption1>{progress.label} ({progress.done}/{progress.total})</Caption1></div>}
      </Card>
      {report && (
        <Card title={report.ok ? 'Migration verified ✓' : 'Migration failed'}>
          {report.error && <MessageBar intent="error"><MessageBarBody>{report.error}</MessageBarBody></MessageBar>}
          <Caption1>{report.tables.length} tables · {(report.durationMs / 1000).toFixed(1)} s</Caption1>
          <div style={{ height: 260 }}><DataGrid columns={[{ key: 'table', label: 'Table', width: 220 }, { key: 'source', label: 'Source rows', type: 'int' }, { key: 'target', label: 'Target rows', type: 'int' }, { key: 'checksumOk', label: 'Checksum', render: (r) => (r.checksumOk ? '✓' : '✗') }]} rows={report.tables.map((t) => ({ ...t, id: t.table }))} showTotals={false} /></div>
        </Card>
      )}
    </div>
  )
}

function BackupSection() {
  const toast = useToast()
  const confirm = useConfirm()
  const fmt = useFmt()
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['backups'], queryFn: () => api('backup.list') })
  const [s, setS] = useState<Row | null>(null)
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api('settings.get', { keys: ['backup.auto', 'backup.retention', 'backup.folder'] }).then(setS)
  }, [])
  const restore = async (file?: string) => {
    if (!(await confirm({ title: 'Restore backup', body: 'Replace ALL current data with this backup? A safety backup of the current data is taken first. You will be signed out.', danger: true }))) return
    try {
      const ok = file ? await api('backup.restore', { file, password: pw || undefined }) : await api('backup.restoreFromFile', { password: pw || undefined })
      if (ok) {
        toast('Restored. Please sign in again.')
        setTimeout(() => location.reload(), 1200)
      }
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card title="Back up now">
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <Field label="Encryption password (optional)"><Input type="password" value={pw} onChange={(_, d) => setPw(d.value)} /></Field>
          <Button appearance="primary" disabled={busy} onClick={async () => { setBusy(true); try { const b = await api('backup.create', { password: pw || undefined }); toast(`Backup created: ${b.name}`); qc.invalidateQueries({ queryKey: ['backups'] }) } catch (e) { toast((e as Error).message, { intent: 'error' }) } finally { setBusy(false) } }}>{busy ? <Spinner size="tiny" /> : 'Create backup'}</Button>
          <Button onClick={() => restore()}>Restore from file…</Button>
        </div>
      </Card>
      {s && (
        <Card title="Automatic backups">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, alignItems: 'end' }}>
            <Switch label="Daily automatic backup" checked={s['backup.auto'] !== false} onChange={(_, d) => setS({ ...s, 'backup.auto': d.checked })} />
            <Field label="Keep last (days)"><Input type="number" value={String(s['backup.retention'] ?? 14)} onChange={(_, d) => setS({ ...s, 'backup.retention': Number(d.value) })} /></Field>
            <Field label="Folder (e.g. external drive; empty = app data)"><Input value={s['backup.folder'] ?? ''} contentBefore={<Folder20Regular />} onChange={(_, d) => setS({ ...s, 'backup.folder': d.value })} /></Field>
          </div>
          <Button style={{ marginTop: 10 }} icon={<Save20Regular />} onClick={async () => { await api('settings.set', { values: s }); toast('Saved') }}>Save</Button>
        </Card>
      )}
      <Card title={`Backups (${list.data?.length ?? 0})`}>
        <div style={{ height: 320 }}>
          <DataGrid columns={[{ key: 'name', label: 'File', width: 320 }, { key: 'kind', label: 'Type', type: 'enum' }, { key: 'created', label: 'Created', render: (r) => new Date(r.created).toLocaleString() }, { key: 'size', label: 'Size', render: (r) => `${(r.size / 1048576).toFixed(1)} MB` }, { key: 'encrypted', label: 'Encrypted', type: 'bool' }, { key: 'actions', label: '', width: 260, render: (r) => <div style={{ display: 'flex', gap: 4 }}><Button size="small" onClick={async () => { const v = await api('backup.verify', { file: r.file, password: pw || undefined }); toast(v.detail, { intent: v.ok ? 'success' : 'error' }) }}>Verify</Button><Button size="small" onClick={() => api('backup.exportTo', { file: r.file })}>Copy to…</Button><Button size="small" onClick={() => restore(r.file)}>Restore</Button></div> }]} rows={(list.data ?? []).map((b) => ({ ...b, id: b.file }))} showTotals={false} />
        </div>
        <Caption1>{fmt.lang === 'bn' ? 'এনক্রিপ্টেড ব্যাকআপ যাচাই/রিস্টোর করতে উপরে পাসওয়ার্ড দিন।' : 'Enter the password above to verify or restore encrypted backups.'}</Caption1>
      </Card>
    </div>
  )
}

function LicenseSection() {
  const toast = useToast()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['license'], queryFn: () => api('license.status') })
  const [key, setKey] = useState('')
  return (
    <Card title="License">
      {q.data && (
        <div style={{ display: 'grid', gap: 8 }}>
          <MessageBar intent={q.data.state === 'active' ? 'success' : q.data.state === 'trial' || q.data.state === 'grace' ? 'warning' : 'error'}><MessageBarBody>{q.data.message}</MessageBarBody></MessageBar>
          <Text>Machine ID: <b className="selectable">{q.data.machineId}</b> <Button size="small" appearance="subtle" icon={<Copy20Regular />} onClick={() => navigator.clipboard.writeText(q.data!.machineId)} /></Text>
          {q.data.licensee && <Text>Licensed to {q.data.licensee} · {q.data.edition} · expires {q.data.expires}</Text>}
          <Field label="License key"><Textarea value={key} onChange={(_, d) => setKey(d.value)} rows={3} /></Field>
          <div><Button appearance="primary" disabled={key.length < 10} onClick={async () => { try { await api('license.activate', { key }); toast('License activated'); setKey(''); qc.invalidateQueries({ queryKey: ['license'] }) } catch (e) { toast((e as Error).message, { intent: 'error' }) } }}>Activate</Button></div>
          <Caption1>Send the Machine ID to {APP_CONFIG.supportEmail} to receive a key. Keys can be bound to one computer or issued for any computer.</Caption1>
        </div>
      )}
    </Card>
  )
}

function UpdatesSection() {
  const toast = useToast()
  const [s, setS] = useState<Row | null>(null)
  const [st, setSt] = useState<string>('')
  useEffect(() => {
    api('settings.get', { keys: ['updates.url', 'updates.auto'] }).then(setS)
    return onEvent<{ state: string; percent?: number; version?: string }>('updater:status', (p) => setSt(`${p.state}${p.percent ? ` ${p.percent}%` : ''}${p.version ? ` (${p.version})` : ''}`))
  }, [])
  return (
    <Card title="Software updates">
      {s && (
        <div style={{ display: 'grid', gap: 10, maxWidth: 640 }}>
          <Field label="Update server URL" hint={`Default: ${APP_CONFIG.updateUrl}`}><Input value={s['updates.url'] ?? ''} onChange={(_, d) => setS({ ...s, 'updates.url': d.value })} /></Field>
          <Switch label="Check automatically on start" checked={s['updates.auto'] !== false} onChange={(_, d) => setS({ ...s, 'updates.auto': d.checked })} />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={async () => { await api('settings.set', { values: s }); toast('Saved') }}>Save</Button>
            <Button appearance="primary" onClick={async () => { const r = await api('updater.check'); if (r.error) toast(r.error, { intent: 'warning' }); else if (r.available) toast(`Version ${r.version} available`, { action: { label: 'Download', onClick: () => api('updater.download') } }); else toast('You have the latest version') }}>Check now</Button>
          </div>
          {st && <Caption1>Status: {st}</Caption1>}
        </div>
      )}
    </Card>
  )
}

function DemoSection() {
  const toast = useToast()
  const confirm = useConfirm()
  const q = useQuery({ queryKey: ['demo'], queryFn: () => api('demo.status') })
  const [busy, setBusy] = useState(false)
  return (
    <Card title="Demo data">
      <Text block style={{ marginBottom: 10 }}>{q.data?.loaded ? 'Demo data is loaded (3 projects, ~230 units, 120 customers with installment histories, procurement, construction bills, site reports and a posted ledger).' : 'Demo data is not loaded.'}</Text>
      <div style={{ display: 'flex', gap: 8 }}>
        {!q.data?.loaded && <Button appearance="primary" disabled={busy} onClick={async () => { setBusy(true); try { await api('demo.load'); toast('Demo data loaded'); setTimeout(() => location.reload(), 800) } catch (e) { toast((e as Error).message, { intent: 'error' }) } finally { setBusy(false) } }}>Load demo data</Button>}
        {q.data?.loaded && <Button icon={<Delete20Regular />} disabled={busy} onClick={async () => { if (!(await confirm({ body: 'Remove all demo records? Records you created that reference demo data may lose links. A backup is taken first.', danger: true }))) return; setBusy(true); try { const r = await api('demo.remove'); toast(`${r.removed} demo records removed`); setTimeout(() => location.reload(), 800) } catch (e) { toast((e as Error).message, { intent: 'error' }) } finally { setBusy(false) } }}>Remove demo data</Button>}
        {busy && <Spinner size="tiny" />}
      </div>
    </Card>
  )
}

function AboutSection() {
  const toast = useToast()
  const info = useQuery({ queryKey: ['app.info'], queryFn: () => api('app.info') })
  return (
    <Card title={`${APP_CONFIG.name} — ${APP_CONFIG.tagline}`}>
      {info.data && (
        <div style={{ display: 'grid', gap: 4 }}>
          <Text>Version {info.data.version} · Schema {info.data.schemaVersion}</Text>
          <Text>Electron {info.data.electron} · Chrome {info.data.chrome} · Node {info.data.node} · {info.data.platform} {info.data.arch}</Text>
          <Text>Database: {info.data.dbLabel}</Text>
          <Text className="selectable">Data folder: {info.data.userData}</Text>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <Button icon={<Copy20Regular />} onClick={async () => { await navigator.clipboard.writeText(await api('app.diagnostics')); toast('Diagnostics copied') }}>Copy diagnostics</Button>
            <Button icon={<Folder20Regular />} onClick={() => api('app.openLogs')}>Open log folder</Button>
          </div>
          <Caption1 style={{ marginTop: 8 }}>Support: <Link href={`mailto:${APP_CONFIG.supportEmail}`}>{APP_CONFIG.supportEmail}</Link> · Bangladesh geo data © nuhil/bangladesh-geocode (MIT)</Caption1>
        </div>
      )}
    </Card>
  )
}
