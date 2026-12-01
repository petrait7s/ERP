import { ENTITY_MAP, MODULES, type L, type ModuleId } from '@shared/schema'
import { hasPerm } from '@shared/permissions'
import type { Tab } from '../store/ui'

export interface NavItem {
  key: string
  label: L
  icon: string
  tab: Omit<Tab, 'id'>
  module: ModuleId | 'home'
}

export interface NavGroup {
  id: string
  label: L
  icon: string
  items: NavItem[]
}

const page = (page: string, label: L, icon: string, module: ModuleId | 'home', params?: Record<string, unknown>): NavItem => ({ key: `page:${page}`, label, icon, module, tab: { kind: 'page', page, title: label[0], params } })
const list = (entity: string): NavItem => {
  const e = ENTITY_MAP[entity]
  return { key: `list:${entity}`, label: e.plural, icon: e.icon ?? 'Apps', module: e.module, tab: { kind: 'list', entity, title: e.plural[0] } }
}

export const PAGES = {
  dashboard: page('dashboard', ['Dashboard', 'ড্যাশবোর্ড'], 'Home', 'home'),
  stack: page('stack', ['Unit availability chart', 'ইউনিট প্রাপ্যতা চার্ট'], 'Grid', 'sales'),
  wizard: page('booking-wizard', ['New sale (booking wizard)', 'নতুন বিক্রয় (উইজার্ড)'], 'DocumentSignature', 'sales'),
  statement: page('statement', ['Customer statement', 'গ্রাহক স্টেটমেন্ট'], 'DocumentBulletList', 'sales'),
  kanban: page('kanban', ['Lead pipeline (kanban)', 'লিড পাইপলাইন (কানবান)'], 'Board', 'crm'),
  gantt: page('gantt', ['Project schedule (Gantt)', 'প্রকল্প সময়সূচি (গ্যান্ট)'], 'Timeline', 'project'),
  recon: page('recon', ['Bank reconciliation', 'ব্যাংক রিকনসিলিয়েশন'], 'BuildingBank', 'accounts'),
  opening: page('opening', ['Opening balances', 'প্রারম্ভিক জের'], 'BookNumber', 'accounts'),
  periods: page('periods', ['Financial years & periods', 'অর্থবছর ও পিরিয়ড'], 'CalendarLtr', 'accounts'),
  reports: page('reports', ['Report center', 'রিপোর্ট সেন্টার'], 'DataPie', 'home'),
  approvals: page('approvals', ['Approvals inbox', 'অনুমোদন ইনবক্স'], 'MailInbox', 'home'),
  notifications: page('notifications', ['Notifications & reminders', 'নোটিফিকেশন ও রিমাইন্ডার'], 'Alert', 'home'),
  documents: page('documents', ['Document manager', 'ডকুমেন্ট ম্যানেজার'], 'DocumentFolder', 'home'),
  audit: page('audit', ['Audit log', 'অডিট লগ'], 'History', 'admin'),
  importer: page('import', ['Import data (Excel/CSV)', 'ডাটা ইমপোর্ট'], 'ArrowDownload', 'admin'),
  tools: page('tools', ['Area converter & calculators', 'এরিয়া রূপান্তর ও ক্যালকুলেটর'], 'Calculator', 'home'),
  settings: page('settings', ['Settings', 'সেটিংস'], 'Settings', 'home')
}

const GROUPS: { id: ModuleId; items: (NavItem | string)[] }[] = [
  { id: 'project', items: ['projects', 'buildings', 'permits', PAGES.gantt, 'project_phases'] },
  { id: 'land', items: ['land_parcels', 'landowners', 'landowner_agreements', 'landowner_payments'] },
  { id: 'crm', items: [PAGES.kanban, 'leads', 'lead_activities'] },
  { id: 'sales', items: [PAGES.stack, PAGES.wizard, 'units', 'customers', 'bookings', 'receipts', PAGES.statement, 'cancellations', 'transfers', 'registrations', 'handovers', 'payment_plans', 'price_revisions'] },
  { id: 'procurement', items: ['vendors', 'requisitions', 'quotations', 'purchase_orders', 'purchase_bills', 'vendor_payments'] },
  { id: 'inventory', items: ['items', 'stores', 'grns', 'material_issues', 'stock_transfers', 'stock_adjustments', 'stock_counts', 'purchase_returns', 'stock_moves', 'item_categories'] },
  { id: 'construction', items: ['boq_items', 'rate_library', 'contractors', 'work_orders', 'measurements', 'ra_bills', 'contractor_payments'] },
  { id: 'site', items: ['dprs', 'milestones', 'floor_progress', 'workers', 'labor_attendance', 'labor_payments', 'labor_advances', 'snags', 'equipment', 'equipment_logs', 'incidents', 'inspections', 'quality_tests'] },
  { id: 'accounts', items: ['vouchers', 'accounts', 'bank_accounts', 'cheques', PAGES.recon, PAGES.opening, 'loans', 'loan_transactions', 'fixed_assets', 'inter_project_transfers', 'cost_centers', PAGES.periods] },
  { id: 'hr', items: ['employees', 'departments', 'hr_attendance', 'leaves', 'employee_loans', 'payroll_runs'] },
  { id: 'admin', items: [PAGES.audit, PAGES.importer] }
]

export function buildNav(perms: string[]): NavGroup[] {
  const out: NavGroup[] = [{ id: 'home', label: ['Home', 'হোম'], icon: 'Home', items: [PAGES.dashboard, PAGES.approvals, PAGES.notifications, PAGES.reports, PAGES.documents, PAGES.tools] }]
  for (const g of GROUPS) {
    const m = MODULES.find((x) => x.id === g.id)!
    const items = g.items.map((i) => (typeof i === 'string' ? list(i) : i)).filter((i) => (i.module === 'admin' ? hasPerm(perms, 'admin', 'audit') || perms.includes('*') : hasPerm(perms, i.module, 'view')))
    if (items.length) out.push({ id: g.id, label: m.label, icon: m.icon, items })
  }
  return out
}

export function allNavItems(perms: string[]): NavItem[] {
  return [...buildNav(perms).flatMap((g) => g.items), PAGES.settings]
}
