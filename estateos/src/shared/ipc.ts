/**
 * Typed IPC contract shared by main and renderer. Every method is a single `rpc` invoke:
 *   window.api.call('entity.list', params) → Promise<Result>
 * Main validates params of every method with Zod (src/main/ipc/schemas.ts) before running it.
 */

export type Engine = 'sqlite' | 'postgres' | 'mysql' | 'mssql'

export interface DbConfig {
  engine: Engine
  file?: string
  host?: string
  port?: number
  database?: string
  user?: string
  password?: string
  ssl?: boolean
  trustServerCertificate?: boolean
}

export type Row = Record<string, any>

export interface Filter {
  field: string
  op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'like' | 'in' | 'null' | 'notnull'
  value?: unknown
}

export interface ListParams {
  entity: string
  search?: string
  filters?: Filter[]
  sort?: { field: string; dir: 'asc' | 'desc' }[]
  limit?: number
  offset?: number
  includeDeleted?: boolean
  /** Only return these columns (plus id). */
  columns?: string[]
}

export interface ListResult {
  rows: Row[]
  total: number
  /** Display labels for ref fields: labels[rowId][field] = text */
  labels: Record<string, Record<string, string>>
}

export interface GetResult {
  row: Row
  lines: Record<string, Row[]>
  labels: Record<string, string>
  lineLabels: Record<string, Record<string, Record<string, string>>>
}

export interface SaveParams {
  entity: string
  data: Row
  lines?: Record<string, Row[]>
}

export interface LookupParams {
  entity: string
  search?: string
  filters?: Filter[]
  limit?: number
  ids?: string[]
}

export interface LookupItem {
  id: string
  label: string
  sub?: string
  status?: string
}

export interface SessionInfo {
  userId: string
  username: string
  fullName: string
  roleId: string
  roleName: string
  permissions: string[]
  companyId: string
  companyName: string
  companies: { id: string; name: string }[]
  language: 'en' | 'bn'
  projectAccess: string[]
  mustChangePassword: boolean
}

export interface AppInfo {
  name: string
  version: string
  schemaVersion: string
  electron: string
  chrome: string
  node: string
  platform: string
  arch: string
  userData: string
  dbEngine: Engine
  dbLabel: string
  isPackaged: boolean
  setupDone: boolean
  deviceId: string
}

export interface ReportColumn {
  key: string
  label: string
  type?: 'text' | 'money' | 'number' | 'date' | 'percent' | 'int'
  total?: boolean
  width?: number
}

export interface ReportParamDef {
  name: string
  label: [string, string]
  type: 'date' | 'ref' | 'enum' | 'text' | 'int' | 'bool'
  ref?: string
  options?: string[]
  default?: unknown
  required?: boolean
}

export interface ReportDefInfo {
  id: string
  module: string
  group: string
  title: [string, string]
  description?: [string, string]
  params: ReportParamDef[]
}

export interface ReportResult {
  title: string
  subtitle?: string
  columns: ReportColumn[]
  rows: Row[]
  totals?: Row
  chart?: { type: 'bar' | 'line' | 'pie'; x: string; series: { key: string; label: string }[] }
  /** Row-level drill-down target. */
  drill?: { entity: string; idField: string }
}

export interface DashboardWidget {
  id: string
  title: [string, string]
  value?: number
  format?: 'money' | 'int' | 'percent' | 'number'
  sub?: string
  trend?: number
  drill?: { kind: 'report' | 'entity'; target: string; params?: Row }
  tone?: 'good' | 'warn' | 'bad' | 'neutral'
}

export interface DashboardData {
  kpis: DashboardWidget[]
  charts: { id: string; title: [string, string]; type: 'bar' | 'line' | 'pie' | 'area'; data: Row[]; x: string; series: { key: string; label: [string, string] }[]; format?: 'money' | 'int' | 'percent'; drill?: { kind: 'report' | 'entity'; target: string } }[]
  lists: { id: string; title: [string, string]; rows: Row[]; columns: ReportColumn[]; drill?: { entity: string; idField: string } }[]
  alerts: { level: 'info' | 'warn' | 'bad'; text: string; entity?: string; id?: string }[]
}

export interface StackCell {
  id: string
  code: string
  floor: number
  status: string
  size_sft: number
  type: string
  total_price: number
  customer?: string
  facing?: string
  hold_until?: string
}

export interface StackData {
  buildings: { id: string; name: string; floors: number; units: StackCell[] }[]
  summary: Record<string, { count: number; sft: number; value: number }>
}

export interface SchedulePreviewLine {
  seq: number
  kind: string
  title: string
  due_date: string | null
  amount: number
  milestone_id?: string | null
  status: string
}

export interface ImportPreview {
  headers: string[]
  sample: Row[]
  totalRows: number
  token: string
}

export interface ImportResult {
  inserted: number
  updated: number
  errors: { row: number; message: string }[]
}

export interface BackupInfo {
  file: string
  name: string
  size: number
  created: string
  encrypted: boolean
  kind: 'auto' | 'manual' | 'pre-migration' | 'pre-restore' | 'pre-switch'
}

export interface MigrationReport {
  ok: boolean
  tables: { table: string; source: number; target: number; checksumOk: boolean }[]
  durationMs: number
  error?: string
}

export interface LicenseStatus {
  state: 'trial' | 'active' | 'grace' | 'expired' | 'invalid'
  licensee?: string
  edition?: string
  expires?: string
  daysLeft: number
  machineId: string
  message: string
}

export interface NotificationItem {
  id: string
  kind: string
  title: string
  body?: string
  entity?: string
  record_id?: string
  due_date?: string
  is_read: boolean
  created_at: string
}

/** Method → [params, result] */
export interface Api {
  'app.info': [void, AppInfo]
  'app.diagnostics': [void, string]
  'app.openLogs': [void, boolean]
  'app.geo': [void, { divisions: any[]; districts: any[]; upazilas: any[]; unions: any[] }]
  'app.relaunch': [void, boolean]
  'setup.status': [void, { done: boolean; hasUsers: boolean; dbEngine: Engine }]
  'setup.run': [
    {
      company: { name: string; name_bn?: string; address?: string; phone?: string; email?: string; tin?: string; bin?: string }
      fiscalYearStart: string
      language: 'en' | 'bn'
      admin: { username: string; full_name: string; password: string }
      demo: boolean
    },
    { ok: boolean }
  ]
  'auth.login': [{ username: string; password: string; companyId?: string }, SessionInfo]
  'auth.logout': [void, boolean]
  'auth.me': [void, SessionInfo | null]
  'auth.changePassword': [{ current: string; next: string }, boolean]
  'auth.setPin': [{ pin: string }, boolean]
  'auth.unlock': [{ pin?: string; password?: string }, boolean]
  'auth.activity': [void, { locked: boolean }]
  'auth.lock': [void, boolean]
  'auth.switchCompany': [{ companyId: string }, SessionInfo]
  'entity.list': [ListParams, ListResult]
  'entity.get': [{ entity: string; id: string }, GetResult]
  'entity.save': [SaveParams, { id: string; row: Row }]
  'entity.delete': [{ entity: string; ids: string[] }, { deleted: number }]
  'entity.restore': [{ entity: string; ids: string[] }, { restored: number }]
  'entity.lookup': [LookupParams, LookupItem[]]
  'entity.action': [{ entity: string; id: string; action: string; params?: Row }, { ok: boolean; message?: string; openEntity?: string; openId?: string; row?: Row }]
  'entity.defaults': [{ entity: string; context?: Row }, Row]
  'search.global': [{ q: string }, { entity: string; id: string; label: string; sub?: string }[]]
  'users.save': [{ data: Row; password?: string }, { id: string }]
  'users.resetPassword': [{ id: string; password: string }, boolean]
  'roles.save': [{ data: Row }, { id: string }]
  'settings.get': [{ keys: string[] }, Row]
  'settings.set': [{ values: Row }, boolean]
  'dashboard.get': [{ kind: 'owner' | 'sales' | 'accounts' | 'site' | 'store'; projectId?: string }, DashboardData]
  'units.stack': [{ projectId: string; buildingId?: string }, StackData]
  'sales.preview': [{ data: Row }, SchedulePreviewLine[]]
  'sales.quickBook': [{ booking: Row; customer?: Row; activate: boolean }, { bookingId: string }]
  'sales.statement': [{ customerId?: string; bookingId?: string }, Row]
  'leads.kanban': [{ projectId?: string; assignedTo?: string }, Row[]]
  'leads.move': [{ id: string; stage: string }, boolean]
  'leads.checkDuplicate': [{ mobile: string; excludeId?: string }, Row[]]
  'bank.recon': [{ bankAccountId: string; from?: string; to?: string }, Row]
  'bank.match': [{ statementLineId: string; voucherLineId: string | null; ignore?: boolean }, boolean]
  'bank.autoMatch': [{ bankAccountId: string }, { matched: number }]
  'accounts.opening': [{ lines: { account_id: string; amount: number }[]; date: string }, { voucherId: string }]
  'accounts.depreciation': [{ upTo: string }, { voucherId: string | null; assets: number }]
  'accounts.closeYear': [{ fiscalYearId: string }, boolean]
  'accounts.lockPeriod': [{ periodId: string; locked: boolean }, boolean]
  'accounts.createFiscalYear': [{ startDate: string }, { id: string }]
  'reports.list': [void, ReportDefInfo[]]
  'reports.run': [{ id: string; params: Row }, ReportResult]
  'reports.export': [{ id: string; params: Row; format: 'xlsx' | 'csv' | 'pdf' }, { file: string } | null]
  'grid.export': [{ title: string; columns: ReportColumn[]; rows: Row[]; format: 'xlsx' | 'csv' | 'pdf' }, { file: string } | null]
  'print.html': [{ template: string; entity?: string; id?: string; params?: Row; lang?: 'en' | 'bn' }, { html: string; title: string }]
  'print.pdf': [{ template: string; entity?: string; id?: string; params?: Row; lang?: 'en' | 'bn' }, { file: string } | null]
  'print.print': [{ template: string; entity?: string; id?: string; params?: Row; lang?: 'en' | 'bn' }, boolean]
  'approvals.inbox': [{ status?: string }, Row[]]
  'approvals.act': [{ id: string; decision: 'approve' | 'reject'; comment?: string }, boolean]
  'approvals.delegate': [{ id: string; userId: string }, boolean]
  'notifications.list': [{ unreadOnly?: boolean; limit?: number }, NotificationItem[]]
  'notifications.markRead': [{ ids: string[] | 'all' }, boolean]
  'notifications.scan': [void, { created: number }]
  'documents.list': [{ entity: string; recordId: string }, Row[]]
  'documents.attach': [{ entity: string; recordId: string; category: string; title?: string; caption?: string; groupId?: string }, Row[]]
  'documents.open': [{ id: string }, boolean]
  'documents.preview': [{ id: string }, { dataUrl: string; mime: string } | null]
  'documents.delete': [{ id: string }, boolean]
  'documents.saveAs': [{ id: string }, boolean]
  'image.pick': [void, string | null]
  'backup.list': [void, BackupInfo[]]
  'backup.create': [{ password?: string; kind?: 'manual' }, BackupInfo]
  'backup.restore': [{ file: string; password?: string }, boolean]
  'backup.restoreFromFile': [{ password?: string }, boolean]
  'backup.exportTo': [{ file: string }, boolean]
  'backup.verify': [{ file: string; password?: string }, { ok: boolean; detail: string }]
  'db.status': [void, { engine: Engine; label: string; ok: boolean; detail: string; schemaVersion: string; sizeBytes?: number }]
  'db.getConfig': [void, DbConfig]
  'db.test': [DbConfig, { ok: boolean; detail: string }]
  'db.switch': [{ config: DbConfig; migrateData: boolean }, MigrationReport]
  'db.migrateTo': [{ config: DbConfig }, MigrationReport]
  'db.exportSqlite': [void, MigrationReport | null]
  'db.integrity': [void, { ok: boolean; detail: string }]
  'import.kinds': [void, { id: string; label: [string, string]; fields: { name: string; label: [string, string]; required?: boolean }[] }[]]
  'import.parse': [{ kind: string }, ImportPreview | null]
  'import.commit': [{ kind: string; token: string; mapping: Record<string, string> ; dryRun?: boolean }, ImportResult]
  'import.template': [{ kind: string }, { file: string } | null]
  'license.status': [void, LicenseStatus]
  'license.activate': [{ key: string }, LicenseStatus]
  'audit.verify': [void, { ok: boolean; checked: number; brokenAt?: string }]
  'updater.check': [void, { available: boolean; version?: string; notes?: string; error?: string }]
  'updater.download': [void, boolean]
  'updater.install': [void, boolean]
  'demo.load': [void, boolean]
  'demo.remove': [void, { removed: number }]
  'demo.status': [void, { loaded: boolean }]
  'boq.import': [{ projectId: string }, ImportResult | null]
  'boq.export': [{ projectId: string }, { file: string } | null]
  'stock.balance': [{ itemId?: string; storeId?: string; projectId?: string }, Row[]]
  'progress.gantt': [{ projectId: string }, Row[]]
}

export type ApiMethod = keyof Api
export type ApiParams<M extends ApiMethod> = Api[M][0]
export type ApiResult<M extends ApiMethod> = Api[M][1]

export interface RpcError {
  code: string
  message: string
  details?: unknown
}

export type RpcResponse<T> = { ok: true; data: T } | { ok: false; error: RpcError }

/** Events pushed from main to renderer. */
export interface MainEvents {
  'session:locked': { reason: string }
  'db:status': { ok: boolean; engine: Engine; label: string }
  'updater:status': { state: 'checking' | 'available' | 'none' | 'downloading' | 'downloaded' | 'error'; version?: string; notes?: string; percent?: number; error?: string }
  'backup:status': { state: 'running' | 'done' | 'error'; file?: string; error?: string }
  'progress': { task: string; done: number; total: number; label?: string }
  'notifications:changed': { unread: number }
  'window:maximized': { maximized: boolean }
}
