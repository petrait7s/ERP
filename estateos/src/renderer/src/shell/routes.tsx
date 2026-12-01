import { lazy } from 'react'
import type { Tab } from '../store/ui'

const EntityList = lazy(() => import('../pages/EntityList'))
const EntityForm = lazy(() => import('../pages/EntityForm'))
const ReportView = lazy(() => import('../pages/ReportView'))

const PAGES: Record<string, React.LazyExoticComponent<React.ComponentType<{ tab: Tab; active: boolean }>>> = {
  dashboard: lazy(() => import('../pages/Dashboard')),
  stack: lazy(() => import('../pages/UnitStack')),
  'booking-wizard': lazy(() => import('../pages/BookingWizard')),
  statement: lazy(() => import('../pages/Statement')),
  kanban: lazy(() => import('../pages/LeadsKanban')),
  gantt: lazy(() => import('../pages/Gantt')),
  recon: lazy(() => import('../pages/BankRecon')),
  opening: lazy(() => import('../pages/OpeningBalances')),
  periods: lazy(() => import('../pages/Periods')),
  reports: lazy(() => import('../pages/ReportCenter')),
  approvals: lazy(() => import('../pages/Approvals')),
  notifications: lazy(() => import('../pages/Notifications')),
  documents: lazy(() => import('../pages/Documents')),
  audit: lazy(() => import('../pages/AuditLog')),
  import: lazy(() => import('../pages/ImportWizard')),
  tools: lazy(() => import('../pages/Tools')),
  settings: lazy(() => import('../pages/settings/Settings'))
}

export function TabContent({ tab, active }: { tab: Tab; active: boolean }) {
  if (tab.kind === 'list') return <EntityList tab={tab} active={active} />
  if (tab.kind === 'record') return <EntityForm tab={tab} active={active} />
  if (tab.kind === 'report') return <ReportView tab={tab} active={active} />
  const P = tab.page ? PAGES[tab.page] : undefined
  if (!P) return <div style={{ padding: 24 }}>Unknown page: {tab.page}</div>
  return <P tab={tab} active={active} />
}
