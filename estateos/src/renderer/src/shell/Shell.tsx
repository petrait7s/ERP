import { Suspense, useEffect, useMemo, useState } from 'react'
import {
  makeStyles, tokens, Button, Tooltip, Menu, MenuTrigger, MenuPopover, MenuList, MenuItem, MenuDivider, Avatar, Text, Caption1, CounterBadge, Spinner,
  Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, DialogActions, Field, Input, Badge, mergeClasses
} from '@fluentui/react-components'
import {
  Navigation20Regular, Search20Regular, Dismiss12Regular, Alert20Regular, Keyboard20Regular, SignOut20Regular, LockClosed20Regular, Globe20Regular,
  WeatherMoon20Regular, WeatherSunny20Regular, Database20Regular, CloudSync20Regular, Key20Regular, Settings20Regular, ChevronRight16Regular, ChevronDown16Regular
} from '@fluentui/react-icons'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AppInfo } from '@shared/ipc'
import { label as lbl } from '@shared/schema'
import { useUi, type Tab } from '../store/ui'
import { api, onEvent } from '../lib/api'
import { useToast } from '../lib/toast'
import { Icon } from '../icons'
import { TitleBar } from './TitleBar'
import { buildNav, PAGES } from './nav'
import { CommandPalette } from './CommandPalette'
import { NotificationsPanel } from './NotificationsPanel'
import { ShortcutsDialog } from './ShortcutsDialog'
import { TabContent } from './routes'
import { ErrorBoundary } from '../components/ErrorBoundary'

const useStyles = makeStyles({
  root: { height: '100%', display: 'flex', flexDirection: 'column' },
  main: { flex: 1, display: 'flex', minHeight: 0 },
  nav: { width: '264px', flexShrink: 0, background: tokens.colorNeutralBackground3, borderRight: `1px solid ${tokens.colorNeutralStroke3}`, display: 'flex', flexDirection: 'column', transition: 'width 160ms ease' },
  navCollapsed: { width: '48px' },
  navScroll: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '6px 4px' },
  group: { display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 10px', fontSize: '12px', fontWeight: 600, color: tokens.colorNeutralForeground3, cursor: 'pointer', borderRadius: '4px', ':hover': { background: tokens.colorSubtleBackgroundHover }, textTransform: 'uppercase', letterSpacing: '0.4px' },
  item: { display: 'flex', alignItems: 'center', gap: '10px', padding: '0 10px', height: '30px', fontSize: '13px', borderRadius: '4px', cursor: 'pointer', color: tokens.colorNeutralForeground1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', position: 'relative', ':hover': { background: tokens.colorSubtleBackgroundHover } },
  itemActive: { background: tokens.colorSubtleBackgroundSelected, fontWeight: 600, '::before': { content: '""', position: 'absolute', left: 0, top: '7px', bottom: '7px', width: '3px', borderRadius: '2px', background: tokens.colorBrandBackground } },
  content: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 },
  tabs: { display: 'flex', alignItems: 'flex-end', gap: '2px', padding: '6px 8px 0', background: tokens.colorNeutralBackground3, borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, overflowX: 'auto', flexShrink: 0, minHeight: '38px' },
  tab: { display: 'flex', alignItems: 'center', gap: '6px', padding: '0 6px 0 12px', height: '32px', maxWidth: '220px', fontSize: '12.5px', borderRadius: '6px 6px 0 0', cursor: 'pointer', color: tokens.colorNeutralForeground2, whiteSpace: 'nowrap', ':hover': { background: tokens.colorSubtleBackgroundHover } },
  tabActive: { background: tokens.colorNeutralBackground1, color: tokens.colorNeutralForeground1, boxShadow: `0 -1px 0 ${tokens.colorNeutralStroke2} inset`, fontWeight: 600 },
  tabTitle: { overflow: 'hidden', textOverflow: 'ellipsis' },
  pane: { flex: 1, minHeight: 0, background: tokens.colorNeutralBackground1, position: 'relative' },
  status: { height: '26px', display: 'flex', alignItems: 'center', gap: '16px', padding: '0 12px', fontSize: '11.5px', background: tokens.colorNeutralBackground3, borderTop: `1px solid ${tokens.colorNeutralStroke3}`, color: tokens.colorNeutralForeground2, flexShrink: 0 },
  sitem: { display: 'flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' },
  search: { width: '420px', maxWidth: '50vw', height: '26px', display: 'flex', alignItems: 'center', gap: '8px', padding: '0 10px', borderRadius: '6px', background: tokens.colorNeutralBackground1, border: `1px solid ${tokens.colorNeutralStroke2}`, color: tokens.colorNeutralForeground3, fontSize: '12px', cursor: 'text' },
  empty: { height: '100%', display: 'grid', placeItems: 'center', color: tokens.colorNeutralForeground3 }
})

export function Shell({ info, onSignOut, onLock }: { info: AppInfo | null; onSignOut: () => void; onLock: () => void }) {
  const s = useStyles()
  const { t } = useTranslation()
  const ui = useUi()
  const toast = useToast()
  const qc = useQueryClient()
  const session = ui.session!
  const nav = useMemo(() => buildNav(session.permissions), [session.permissions])
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('eos-nav-groups') || '{}')
    } catch {
      return {}
    }
  })
  const [pwOpen, setPwOpen] = useState(!!session.mustChangePassword)
  const [pinOpen, setPinOpen] = useState(false)
  const [backupState, setBackupState] = useState('')
  const dbStatus = useQuery({ queryKey: ['db.status'], queryFn: () => api('db.status'), refetchInterval: 60000 })
  const license = useQuery({ queryKey: ['license'], queryFn: () => api('license.status'), staleTime: 3600000 })
  const approvals = useQuery({ queryKey: ['approvals', 'pending'], queryFn: () => api('approvals.inbox', { status: 'pending' }), refetchInterval: 60000 })
  const notif = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => api('notifications.list', { unreadOnly: true, limit: 200 }), refetchInterval: 120000 })

  useEffect(() => {
    try {
      localStorage.setItem('eos-nav-groups', JSON.stringify(collapsedGroups))
    } catch {}
  }, [collapsedGroups])

  useEffect(() => {
    if (!ui.tabs.length) ui.openTab(PAGES.dashboard.tab)
    const offs = [
      onEvent<{ unread: number }>('notifications:changed', () => qc.invalidateQueries({ queryKey: ['notifications'] })),
      onEvent<{ state: string; error?: string }>('backup:status', (p) => setBackupState(p.state)),
      onEvent<{ state: string; version?: string }>('updater:status', (p) => {
        if (p.state === 'available') toast(`Update ${p.version} available`, { intent: 'info', action: { label: 'Settings', onClick: () => ui.openTab({ ...PAGES.settings.tab, params: { section: 'updates' } }) } })
        if (p.state === 'downloaded') toast('Update downloaded — restart to install', { intent: 'info', action: { label: 'Restart', onClick: () => api('updater.install') } })
      })
    ]
    return () => offs.forEach((o) => o())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // keyboard shortcuts
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const st = useUi.getState()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        st.setPalette(true)
      } else if (e.key === 'F1') {
        e.preventDefault()
        st.setShortcuts(true)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w' && st.activeTab) {
        e.preventDefault()
        const tab = st.tabs.find((x) => x.id === st.activeTab)
        if (!tab?.dirty || confirm(t('common.unsaved'))) st.closeTab(st.activeTab)
      } else if (e.ctrlKey && e.key === 'Tab' && st.tabs.length) {
        e.preventDefault()
        const i = st.tabs.findIndex((x) => x.id === st.activeTab)
        const n = (i + (e.shiftKey ? -1 : 1) + st.tabs.length) % st.tabs.length
        st.activate(st.tabs[n].id)
      } else if (e.altKey && /^[1-9]$/.test(e.key)) {
        const tb = st.tabs[Number(e.key) - 1]
        if (tb) st.activate(tb.id)
      } else if (e.key === 'F5') {
        e.preventDefault()
        qc.invalidateQueries()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        st.toggleNav()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [qc, t])

  const activeTab = ui.tabs.find((x) => x.id === ui.activeTab)
  const isActiveNav = (tab: Omit<Tab, 'id'>) => activeTab && activeTab.kind === tab.kind && (tab.kind === 'list' ? activeTab.entity === tab.entity : activeTab.page === tab.page)
  const unread = notif.data?.length ?? 0
  const pending = approvals.data?.length ?? 0
  const closeTab = (tab: Tab) => {
    if (tab.dirty && !confirm(t('common.unsaved'))) return
    ui.closeTab(tab.id)
  }
  const [dragIdx, setDragIdx] = useState<number | null>(null)

  return (
    <div className={s.root}>
      <TitleBar
        right={
          <div className="nodrag" style={{ display: 'flex', alignItems: 'center', gap: 4, marginRight: 8 }}>
            {license.data && license.data.state !== 'active' && (
              <Badge appearance="tint" color={license.data.state === 'trial' ? 'informative' : 'danger'} style={{ cursor: 'pointer' }} onClick={() => ui.openTab({ ...PAGES.settings.tab, params: { section: 'license' } })}>
                {license.data.state === 'trial' ? `Trial · ${license.data.daysLeft}d` : license.data.state}
              </Badge>
            )}
            <Tooltip content={t('nav.notifications')} relationship="label">
              <Button appearance="subtle" icon={<span style={{ position: 'relative', display: 'inline-flex' }}><Alert20Regular />{unread > 0 && <CounterBadge count={unread} size="small" color="danger" style={{ position: 'absolute', top: -6, right: -8 }} />}</span>} onClick={() => ui.setNotifications(true)} />
            </Tooltip>
            <Menu>
              <MenuTrigger disableButtonEnhancement>
                <Button appearance="subtle" size="small" icon={<Avatar name={session.fullName} size={20} color="brand" />}>
                  <span style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>{session.fullName}</span>
                </Button>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <MenuItem disabled>
                    {session.roleName} · {session.companyName}
                  </MenuItem>
                  {session.companies.length > 1 &&
                    session.companies.map((c) => (
                      <MenuItem key={c.id} onClick={async () => { const ns = await api('auth.switchCompany', { companyId: c.id }); ui.setSession(ns); ui.closeAll(); qc.clear() }}>
                        {c.id === session.companyId ? '✓ ' : ''}{c.name}
                      </MenuItem>
                    ))}
                  <MenuDivider />
                  <MenuItem icon={<Globe20Regular />} onClick={() => ui.setLang(ui.lang === 'en' ? 'bn' : 'en')}>
                    {t('shell.language')}: {ui.lang === 'en' ? 'English → বাংলা' : 'বাংলা → English'}
                  </MenuItem>
                  <MenuItem icon={ui.theme === 'dark' ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />} onClick={() => ui.setTheme(ui.theme === 'dark' ? 'light' : 'dark')}>
                    {t('shell.theme')}: {ui.theme === 'dark' ? t('set.light') : t('set.dark')}
                  </MenuItem>
                  <MenuItem icon={<Keyboard20Regular />} onClick={() => ui.setShortcuts(true)}>
                    {t('shell.shortcuts')} (F1)
                  </MenuItem>
                  <MenuItem icon={<Settings20Regular />} onClick={() => ui.openTab(PAGES.settings.tab)}>
                    {t('nav.settings')}
                  </MenuItem>
                  <MenuDivider />
                  <MenuItem icon={<Key20Regular />} onClick={() => setPwOpen(true)}>{t('shell.changePassword')}</MenuItem>
                  <MenuItem icon={<LockClosed20Regular />} onClick={() => setPinOpen(true)}>{t('shell.setPin')}</MenuItem>
                  <MenuItem icon={<LockClosed20Regular />} onClick={async () => { await api('auth.lock').catch(() => undefined); onLock() }}>{t('shell.lock')}</MenuItem>
                  <MenuItem icon={<SignOut20Regular />} onClick={onSignOut}>{t('shell.signOut')}</MenuItem>
                </MenuList>
              </MenuPopover>
            </Menu>
          </div>
        }
      >
        <div className={`${s.search} nodrag`} onClick={() => ui.setPalette(true)} role="button" tabIndex={0}>
          <Search20Regular />
          <span style={{ flex: 1 }}>{t('nav.search')}</span>
          <kbd style={{ fontSize: 10, opacity: 0.7 }}>Ctrl K</kbd>
        </div>
      </TitleBar>
      <div className={s.main}>
        <nav className={mergeClasses(s.nav, ui.navCollapsed && s.navCollapsed)} aria-label="Navigation">
          <div style={{ padding: '6px 4px 0' }}>
            <Tooltip content={t('nav.collapse')} relationship="label">
              <Button appearance="subtle" icon={<Navigation20Regular />} onClick={ui.toggleNav} />
            </Tooltip>
          </div>
          <div className={s.navScroll}>
            {nav.map((g) => (
              <div key={g.id} style={{ marginBottom: 4 }}>
                {!ui.navCollapsed && (
                  <div className={s.group} onClick={() => setCollapsedGroups({ ...collapsedGroups, [g.id]: !collapsedGroups[g.id] })}>
                    {collapsedGroups[g.id] ? <ChevronRight16Regular /> : <ChevronDown16Regular />}
                    {lbl(g.label, ui.lang)}
                  </div>
                )}
                {(!collapsedGroups[g.id] || ui.navCollapsed) &&
                  g.items.map((it) => {
                    const badge = it.key === 'page:approvals' ? pending : it.key === 'page:notifications' ? unread : 0
                    const el = (
                      <div key={it.key} className={mergeClasses(s.item, isActiveNav(it.tab) && s.itemActive)} onClick={() => ui.openTab({ ...it.tab, title: lbl(it.label, ui.lang) })} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && ui.openTab({ ...it.tab, title: lbl(it.label, ui.lang) })}>
                        <Icon name={it.icon} />
                        {!ui.navCollapsed && <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{lbl(it.label, ui.lang)}</span>}
                        {!ui.navCollapsed && badge > 0 && <CounterBadge count={badge} size="small" color={it.key === 'page:approvals' ? 'brand' : 'danger'} />}
                      </div>
                    )
                    return ui.navCollapsed ? (
                      <Tooltip key={it.key} content={lbl(it.label, ui.lang)} relationship="label" positioning="after">
                        {el}
                      </Tooltip>
                    ) : (
                      el
                    )
                  })}
              </div>
            ))}
          </div>
        </nav>
        <div className={s.content}>
          <div className={s.tabs} role="tablist">
            {ui.tabs.map((tab, i) => (
              <div
                key={tab.id}
                role="tab"
                aria-selected={tab.id === ui.activeTab}
                draggable
                onDragStart={() => setDragIdx(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => dragIdx !== null && dragIdx !== i && ui.moveTab(dragIdx, i)}
                onMouseDown={(e) => e.button === 1 && closeTab(tab)}
                className={mergeClasses(s.tab, tab.id === ui.activeTab && s.tabActive)}
                onClick={() => ui.activate(tab.id)}
                title={tab.title}
              >
                <span className={s.tabTitle}>{tab.dirty ? '● ' : ''}{tab.title}</span>
                <Button size="small" appearance="transparent" icon={<Dismiss12Regular />} aria-label={t('shell.closeTab')} onClick={(e) => (e.stopPropagation(), closeTab(tab))} style={{ minWidth: 20, height: 20 }} />
              </div>
            ))}
          </div>
          <div className={s.pane}>
            {!ui.tabs.length && <div className={s.empty}>{t('shell.noTabs')}</div>}
            {ui.tabs.map((tab) => (
              <div key={tab.id} style={{ display: tab.id === ui.activeTab ? 'block' : 'none', position: 'absolute', inset: 0, overflow: 'hidden' }}>
                <ErrorBoundary inline name={tab.title}>
                  <Suspense fallback={<div style={{ padding: 24 }}><Spinner /></div>}>
                    <TabContent tab={tab} active={tab.id === ui.activeTab} />
                  </Suspense>
                </ErrorBoundary>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className={s.status}>
        <span className={s.sitem} style={{ color: dbStatus.data?.ok === false ? tokens.colorPaletteRedForeground1 : undefined, cursor: 'pointer' }} onClick={() => ui.openTab({ ...PAGES.settings.tab, params: { section: 'database' } })}>
          <Database20Regular style={{ width: 14 }} />
          {dbStatus.data ? `${dbStatus.data.engine.toUpperCase()} · ${dbStatus.data.ok ? t('status.online') : t('status.offline')}` : '…'}
        </span>
        <span className={s.sitem}>
          <CloudSync20Regular style={{ width: 14 }} /> {t('status.backup')}: {backupState === 'running' ? '…' : backupState === 'error' ? '⚠' : 'OK'}
        </span>
        <span style={{ flex: 1 }} />
        <span className={s.sitem}>{session.companyName}</span>
        <span className={s.sitem}>{session.fullName} ({session.roleName})</span>
        <span className={s.sitem} style={{ cursor: 'pointer' }} onClick={() => ui.setLang(ui.lang === 'en' ? 'bn' : 'en')}>{ui.lang === 'en' ? 'EN' : 'বাং'}</span>
        <Caption1>v{info?.version}</Caption1>
      </div>
      <CommandPalette />
      <NotificationsPanel />
      <ShortcutsDialog />
      <PasswordDialog open={pwOpen} forced={!!session.mustChangePassword} onClose={() => setPwOpen(false)} />
      <PinDialog open={pinOpen} onClose={() => setPinOpen(false)} />
    </div>
  )
}

function PasswordDialog({ open, forced, onClose }: { open: boolean; forced: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [v, setV] = useState({ current: '', next: '', confirm: '' })
  const [err, setErr] = useState('')
  const save = async () => {
    if (v.next !== v.confirm) return setErr(t('pw.mismatch'))
    try {
      await api('auth.changePassword', { current: v.current, next: v.next })
      toast(t('common.saved'))
      const me = await api('auth.me')
      if (me) useUi.getState().setSession(me)
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Dialog open={open} onOpenChange={(_, d) => !d.open && !forced && onClose()}>
      <DialogSurface style={{ maxWidth: 420 }}>
        <DialogBody>
          <DialogTitle>{t('shell.changePassword')}</DialogTitle>
          <DialogContent style={{ display: 'grid', gap: 10 }}>
            {forced && <Text>{t('pw.must')}</Text>}
            {err && <Text style={{ color: tokens.colorPaletteRedForeground1 }}>{err}</Text>}
            <Field label={t('pw.current')}><Input type="password" value={v.current} onChange={(_, d) => setV({ ...v, current: d.value })} /></Field>
            <Field label={t('pw.new')} hint="8+ characters, letters and numbers"><Input type="password" value={v.next} onChange={(_, d) => setV({ ...v, next: d.value })} /></Field>
            <Field label={t('pw.confirm')}><Input type="password" value={v.confirm} onChange={(_, d) => setV({ ...v, confirm: d.value })} /></Field>
          </DialogContent>
          <DialogActions>
            {!forced && <Button onClick={onClose}>{t('common.cancel')}</Button>}
            <Button appearance="primary" onClick={save} disabled={!v.current || v.next.length < 8}>{t('common.save')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}

function PinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [pin, setPin] = useState('')
  return (
    <Dialog open={open} onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 360 }}>
        <DialogBody>
          <DialogTitle>{t('shell.setPin')}</DialogTitle>
          <DialogContent>
            <Field label={t('lock.pin')} hint="4–6 digits"><Input type="password" inputMode="numeric" value={pin} onChange={(_, d) => setPin(d.value.replace(/\D/g, '').slice(0, 6))} /></Field>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button appearance="primary" disabled={pin.length < 4} onClick={async () => { try { await api('auth.setPin', { pin }); toast(t('common.saved')); onClose() } catch (e) { toast((e as Error).message, { intent: 'error' }) } }}>{t('common.save')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}
