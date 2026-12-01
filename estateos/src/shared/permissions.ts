import type { ModuleId, PermAction } from './schema/types'

/** Permission strings: '*' (everything), '<module>.*', '<module>.<action>', 'sensitive.view', 'admin.settings', 'admin.users', 'admin.database', 'admin.backup'. */
export function hasPerm(perms: readonly string[], module: ModuleId | string, action: PermAction | string): boolean {
  if (perms.includes('*')) return true
  if (perms.includes(`${module}.*`)) return true
  return perms.includes(`${module}.${action}`)
}

const all = (m: ModuleId) => `${m}.*`
const ro = (m: ModuleId) => [`${m}.view`, `${m}.print`, `${m}.export`]
const rw = (m: ModuleId) => [`${m}.view`, `${m}.create`, `${m}.edit`, `${m}.print`, `${m}.export`]

export const DEFAULT_ROLES: { key: string; name: string; description: string; permissions: string[] }[] = [
  { key: 'owner', name: 'Owner', description: 'Managing director / owner — full access', permissions: ['*'] },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Accounts, collections, payments, reports',
    permissions: [all('accounts'), all('sales'), ...rw('procurement'), 'procurement.approve', ...ro('project'), ...ro('land'), 'land.create', 'land.edit', 'land.approve', ...ro('construction'), 'construction.approve', 'construction.create', ...ro('inventory'), ...ro('site'), ...rw('hr'), 'hr.approve', ...ro('crm'), 'sensitive.view', 'admin.backup']
  },
  {
    key: 'sales',
    name: 'Sales',
    description: 'Leads, customers, bookings and collections',
    permissions: [all('crm'), ...rw('sales'), ...ro('project')]
  },
  {
    key: 'project_manager',
    name: 'Project Manager',
    description: 'Projects, BOQ, contractors, site, procurement approval',
    permissions: [all('project'), all('construction'), all('site'), ...rw('procurement'), 'procurement.approve', ...rw('inventory'), ...ro('sales'), ...ro('land'), 'sensitive.view']
  },
  {
    key: 'site_engineer',
    name: 'Site Engineer',
    description: 'Daily progress, labour, snags, measurements, requisitions',
    permissions: [...rw('site'), ...rw('construction'), 'procurement.view', 'procurement.create', ...ro('project'), 'inventory.view', 'inventory.create']
  },
  {
    key: 'store',
    name: 'Store',
    description: 'Goods receipts, issues, transfers and stock counts',
    permissions: [...rw('inventory'), 'inventory.approve', 'procurement.view', ...ro('project')]
  },
  { key: 'hr', name: 'HR', description: 'Employees, attendance, leave and payroll', permissions: [all('hr'), 'sensitive.view'] },
  {
    key: 'viewer',
    name: 'Viewer',
    description: 'Read-only access to all modules',
    permissions: (['project', 'land', 'crm', 'sales', 'procurement', 'inventory', 'construction', 'site', 'accounts', 'hr'] as ModuleId[]).map((m) => `${m}.view`)
  }
]

export const SPECIAL_PERMS: { id: string; label: [string, string] }[] = [
  { id: 'sensitive.view', label: ['See cost, margin and salary figures', 'খরচ, মার্জিন ও বেতন দেখা'] },
  { id: 'admin.users', label: ['Manage users and roles', 'ব্যবহারকারী ও রোল ব্যবস্থাপনা'] },
  { id: 'admin.settings', label: ['Change company settings', 'কোম্পানি সেটিংস পরিবর্তন'] },
  { id: 'admin.database', label: ['Database connection & migration', 'ডাটাবেস সংযোগ ও মাইগ্রেশন'] },
  { id: 'admin.backup', label: ['Backup and restore', 'ব্যাকআপ ও রিস্টোর'] },
  { id: 'admin.audit', label: ['View audit log', 'অডিট লগ দেখা'] }
]
