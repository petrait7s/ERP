/**
 * Forward-only, engine-neutral migrations. Written once with Kysely's schema builder and run on every engine.
 * Migration 001 materialises the v1 entity registry. Any later schema change MUST be a new migration below
 * (add column / table / index) — never edit 001 after release.
 */
import { createHash } from 'node:crypto'
import { Kysely, Migrator, sql, type Migration, type MigrationProvider } from 'kysely'
import type { DatabaseAdapter, LogicalType } from './adapter'
import { ENTITIES, storedFields, type EntityDef, type FieldDef } from '@shared/schema'

export function logicalType(f: FieldDef): LogicalType {
  switch (f.type) {
    case 'ref':
      return 'id'
    case 'int':
      return 'int'
    case 'money':
      return 'bigint'
    case 'number':
    case 'percent':
      return 'real'
    case 'date':
      return 'date'
    case 'datetime':
      return 'datetime'
    case 'bool':
      return 'bool'
    case 'longtext':
    case 'json':
    case 'image':
      return 'long'
    default:
      return f.long ? 'long' : 'text'
  }
}

export function indexName(table: string, cols: string[]): string {
  const n = `ix_${table}_${cols.join('_')}`
  if (n.length <= 60) return n
  return n.slice(0, 50) + '_' + createHash('sha1').update(n).digest('hex').slice(0, 8)
}

async function createEntityTable(a: DatabaseAdapter, db: Kysely<any>, e: EntityDef): Promise<void> {
  let t = db.schema
    .createTable(e.name)
    .addColumn('id', sql.raw(a.type('id')), (c) => c.primaryKey().notNull())
    .addColumn('company_id', sql.raw(a.type('id')))
  for (const f of storedFields(e)) {
    if (['id', 'company_id'].includes(f.name)) continue
    t = t.addColumn(f.name, sql.raw(a.type(logicalType(f))))
  }
  t = t
    .addColumn('created_at', sql.raw(a.type('datetime')))
    .addColumn('updated_at', sql.raw(a.type('datetime')))
    .addColumn('created_by', sql.raw(a.type('id')))
    .addColumn('updated_by', sql.raw(a.type('id')))
    .addColumn('deleted_at', sql.raw(a.type('datetime')))
    .addColumn('version', sql.raw(a.type('int')), (c) => c.notNull().defaultTo(1))
    .addColumn('device_id', sql.raw(a.type('text')))
  await t.execute()

  const idx: string[][] = [['company_id', 'deleted_at']]
  for (const f of storedFields(e)) {
    if ((f.index || f.unique) && logicalType(f) !== 'long') idx.push([f.name])
  }
  if (e.parentKey) idx.push([e.parentKey])
  for (const i of e.indexes ?? []) idx.push(i)
  const seen = new Set<string>()
  for (const cols of idx) {
    const k = cols.join(',')
    if (seen.has(k)) continue
    seen.add(k)
    await db.schema.createIndex(indexName(e.name, cols)).on(e.name).columns(cols).execute()
  }
}

const m001: Migration = {
  async up(db) {
    const a = currentAdapterForMigration!
    for (const e of ENTITIES) await createEntityTable(a, db, e)
  }
}

const m002: Migration = {
  // Key-value store for device-level metadata (schema info, demo flags) independent of companies.
  async up(db) {
    const a = currentAdapterForMigration!
    await db.schema
      .createTable('app_meta')
      .addColumn('meta_key', sql.raw(a.type('id') === 'text' ? 'text' : a.engine === 'mssql' ? 'nvarchar(100)' : 'varchar(100)'), (c) => c.primaryKey().notNull())
      .addColumn('meta_value', sql.raw(a.type('long')))
      .execute()
  }
}

export const MIGRATIONS: Record<string, Migration> = {
  '001_initial_schema': m001,
  '002_app_meta': m002
}

export const SCHEMA_VERSION = Object.keys(MIGRATIONS).sort().slice(-1)[0]

let currentAdapterForMigration: DatabaseAdapter | null = null

class StaticProvider implements MigrationProvider {
  async getMigrations() {
    return MIGRATIONS
  }
}

export async function pendingMigrations(a: DatabaseAdapter): Promise<string[]> {
  const migrator = new Migrator({ db: a.db, provider: new StaticProvider() })
  const list = await migrator.getMigrations()
  return list.filter((m) => !m.executedAt).map((m) => m.name)
}

export async function runMigrations(a: DatabaseAdapter): Promise<{ applied: string[] }> {
  currentAdapterForMigration = a
  try {
    const migrator = new Migrator({ db: a.db, provider: new StaticProvider() })
    const { error, results } = await migrator.migrateToLatest()
    if (error) throw error instanceof Error ? error : new Error(String(error))
    return { applied: (results ?? []).filter((r) => r.status === 'Success').map((r) => r.migrationName) }
  } finally {
    currentAdapterForMigration = null
  }
}

export async function currentSchemaVersion(a: DatabaseAdapter): Promise<string> {
  try {
    const migrator = new Migrator({ db: a.db, provider: new StaticProvider() })
    const list = await migrator.getMigrations()
    const done = list.filter((m) => m.executedAt).map((m) => m.name)
    return done.sort().slice(-1)[0] ?? 'none'
  } catch {
    return 'none'
  }
}

/** Tables in dependency-safe copy order (parents before line tables). */
export function tableCopyOrder(): string[] {
  const parents = ENTITIES.filter((e) => !e.child).map((e) => e.name)
  const children = ENTITIES.filter((e) => e.child).map((e) => e.name)
  return [...parents, ...children, 'app_meta']
}
