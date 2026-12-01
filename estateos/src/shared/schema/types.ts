/** Metadata types that describe every business entity. Shared by main (schema, validation) and renderer (forms, grids). */

/** Bilingual label: [English, Bangla] */
export type L = readonly [string, string]

export type FieldType =
  | 'text'
  | 'longtext'
  | 'int'
  | 'number'
  | 'money'
  | 'percent'
  | 'date'
  | 'datetime'
  | 'bool'
  | 'enum'
  | 'ref'
  | 'json'
  | 'phone'
  | 'nid'
  | 'email'
  | 'image'
  | 'lines'

export type ModuleId =
  | 'admin'
  | 'project'
  | 'land'
  | 'crm'
  | 'sales'
  | 'procurement'
  | 'inventory'
  | 'construction'
  | 'site'
  | 'accounts'
  | 'hr'

export type PermAction = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'print' | 'export'

export interface FieldDef {
  name: string
  type: FieldType
  label: L
  required?: boolean
  /** Target entity for 'ref'. */
  ref?: string
  /** For polymorphic refs: name of an enum field whose value picks the target entity via refMap. */
  refFrom?: string
  refMap?: Record<string, string>
  /** Narrow ref lookups by another field of this record: { field in target: field in this record }. */
  refFilter?: Record<string, string>
  options?: readonly string[]
  default?: unknown
  /** Show as a column in list views. */
  list?: boolean
  /** Hidden from forms (system or internal). */
  hidden?: boolean
  /** Computed on the server; shown read-only. */
  readonly?: boolean
  /** Cost/margin data hidden unless the user has 'sensitive.view'. */
  sensitive?: boolean
  unique?: boolean
  index?: boolean
  section?: string
  /** Grid columns the field spans in forms (1–4). */
  span?: number
  help?: L
  min?: number
  max?: number
  /** For 'lines': the child entity and its foreign key to the parent. */
  lines?: string
  parentKey?: string
  /** Long text fields stored as unbounded text. */
  long?: boolean
}

export interface ActionDef {
  id: string
  label: L
  /** Only offered when the record's status is one of these. */
  when?: readonly string[]
  permission?: PermAction
  confirm?: L
  /** Opens a print template instead of calling the server. */
  print?: string
  icon?: string
  primary?: boolean
}

export interface SectionDef {
  id: string
  label: L
}

export interface EntityDef {
  name: string
  module: ModuleId
  label: L
  plural: L
  titleField: string
  fields: FieldDef[]
  sections?: SectionDef[]
  /** Number series for the 'code' field (auto-generated when empty). */
  series?: string
  /** Child (line) entity: not shown in navigation. */
  child?: boolean
  parentKey?: string
  /** Not scoped to a company (global tables). */
  global?: boolean
  statusField?: string
  defaultSort?: { field: string; dir: 'asc' | 'desc' }
  actions?: ActionDef[]
  /** Records are created by the system only (e.g. stock ledger). */
  readOnly?: boolean
  noDelete?: boolean
  /** Records in these statuses can no longer be edited or deleted. */
  lockedStatuses?: readonly string[]
  icon?: string
  searchFields?: string[]
  /** Composite indexes. */
  indexes?: string[][]
  /** Hide from left navigation (reached from other screens). */
  navHidden?: boolean
  /** Approval workflow key; records go through the approval engine on 'submit'. */
  approval?: boolean
  /** Fields in the soft-delete-aware uniqueness check, e.g. [['project_id','code']]. */
  uniqueTogether?: string[][]
  /** Amount field used for approval thresholds and summaries. */
  amountField?: string
  /** Print templates offered on the record. */
  prints?: { id: string; label: L }[]
}

export const SYSTEM_FIELDS = [
  'id',
  'company_id',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
  'deleted_at',
  'version',
  'device_id'
] as const
