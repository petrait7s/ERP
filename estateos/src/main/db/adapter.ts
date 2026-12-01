/**
 * DatabaseAdapter: the only place that knows which engine is in use.
 * Repositories and services use Kysely (dialect-neutral) plus the helpers on this adapter.
 */
import { Kysely, SqliteDialect, PostgresDialect, MysqlDialect, MssqlDialect, sql, type SelectQueryBuilder } from 'kysely'
import BetterSqlite3 from 'better-sqlite3'
import type { DbConfig, Engine } from '@shared/ipc'

export interface DatabaseAdapter {
  engine: Engine
  db: Kysely<any>
  config: DbConfig
  /** Column type for a logical type on this engine. */
  type(t: LogicalType): string
  paginate<QB extends SelectQueryBuilder<any, any, any>>(qb: QB, limit: number, offset: number): QB
  /** Case-insensitive LIKE expression builder name. */
  like: 'like' | 'ilike'
  integrityCheck(): Promise<{ ok: boolean; detail: string }>
  close(): Promise<void>
  /** SQLite only: native handle for online backup. */
  sqlite?: BetterSqlite3.Database
}

export type LogicalType = 'id' | 'text' | 'long' | 'int' | 'bigint' | 'real' | 'date' | 'datetime' | 'bool'

const TYPES: Record<Engine, Record<LogicalType, string>> = {
  sqlite: { id: 'text', text: 'text', long: 'text', int: 'integer', bigint: 'integer', real: 'real', date: 'text', datetime: 'text', bool: 'integer' },
  postgres: { id: 'varchar(36)', text: 'varchar(500)', long: 'text', int: 'integer', bigint: 'bigint', real: 'double precision', date: 'varchar(10)', datetime: 'varchar(30)', bool: 'integer' },
  mysql: { id: 'varchar(36)', text: 'varchar(500)', long: 'longtext', int: 'int', bigint: 'bigint', real: 'double', date: 'varchar(10)', datetime: 'varchar(30)', bool: 'int' },
  mssql: { id: 'nvarchar(36)', text: 'nvarchar(500)', long: 'nvarchar(max)', int: 'int', bigint: 'bigint', real: 'float', date: 'nvarchar(10)', datetime: 'nvarchar(30)', bool: 'int' }
}

export async function createAdapter(config: DbConfig): Promise<DatabaseAdapter> {
  switch (config.engine) {
    case 'sqlite':
      return sqliteAdapter(config)
    case 'postgres':
      return postgresAdapter(config)
    case 'mysql':
      return mysqlAdapter(config)
    case 'mssql':
      return mssqlAdapter(config)
    default:
      throw new Error(`Unsupported engine ${(config as DbConfig).engine}`)
  }
}

function base(engine: Engine, config: DbConfig, db: Kysely<any>, close: () => Promise<void>): DatabaseAdapter {
  return {
    engine,
    db,
    config,
    type: (t) => TYPES[engine][t],
    like: engine === 'postgres' ? 'ilike' : 'like',
    paginate(qb, limit, offset) {
      if (engine === 'mssql') return qb.offset(offset).fetch(limit) as any
      return qb.limit(limit).offset(offset) as any
    },
    async integrityCheck() {
      try {
        await sql`select 1 as ok`.execute(db)
        return { ok: true, detail: 'Connection OK' }
      } catch (e) {
        return { ok: false, detail: String((e as Error).message) }
      }
    },
    close
  }
}

function sqliteAdapter(config: DbConfig): DatabaseAdapter {
  if (!config.file) throw new Error('SQLite file path missing')
  const handle = new BetterSqlite3(config.file, { timeout: 10000 })
  handle.pragma('journal_mode = WAL')
  handle.pragma('foreign_keys = ON')
  handle.pragma('synchronous = NORMAL')
  handle.pragma('busy_timeout = 10000')
  handle.pragma('cache_size = -32000')
  handle.pragma('temp_store = MEMORY')
  // Case-insensitive, Unicode-aware LIKE for Bangla/English search.
  handle.function('eos_lower', { deterministic: true }, (s: unknown) => (s === null || s === undefined ? null : String(s).toLowerCase()))
  const db = new Kysely<any>({ dialect: new SqliteDialect({ database: handle }) })
  const a = base('sqlite', config, db, async () => {
    await db.destroy()
  })
  a.sqlite = handle
  a.integrityCheck = async () => {
    try {
      const r = handle.pragma('quick_check', { simple: true })
      return { ok: r === 'ok', detail: String(r) }
    } catch (e) {
      return { ok: false, detail: String((e as Error).message) }
    }
  }
  return a
}

async function postgresAdapter(config: DbConfig): Promise<DatabaseAdapter> {
  const pg = await import('pg')
  const Pg = (pg as any).default ?? pg
  Pg.types.setTypeParser(20, (v: string) => Number(v)) // int8 → number (paisa fits in 2^53)
  Pg.types.setTypeParser(1700, (v: string) => Number(v))
  const pool = new Pg.Pool({
    host: config.host,
    port: config.port || 5432,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: config.ssl ? { rejectUnauthorized: !config.trustServerCertificate } : undefined,
    max: 10,
    connectionTimeoutMillis: 10000
  })
  const db = new Kysely<any>({ dialect: new PostgresDialect({ pool }) })
  return base('postgres', config, db, async () => {
    await db.destroy()
  })
}

async function mysqlAdapter(config: DbConfig): Promise<DatabaseAdapter> {
  const mysql = await import('mysql2')
  const M = (mysql as any).default ?? mysql
  const pool = M.createPool({
    host: config.host,
    port: config.port || 3306,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: config.ssl ? { rejectUnauthorized: !config.trustServerCertificate } : undefined,
    charset: 'utf8mb4',
    supportBigNumbers: true,
    bigNumberStrings: false,
    connectionLimit: 10,
    connectTimeout: 10000
  })
  const db = new Kysely<any>({ dialect: new MysqlDialect({ pool }) })
  return base('mysql', config, db, async () => {
    await db.destroy()
  })
}

async function mssqlAdapter(config: DbConfig): Promise<DatabaseAdapter> {
  const tedious = await import('tedious')
  const tarn = await import('tarn')
  const T = (tedious as any).default ?? tedious
  const Tarn = (tarn as any).default ?? tarn
  const db = new Kysely<any>({
    dialect: new MssqlDialect({
      tarn: { ...Tarn, options: { min: 0, max: 10 } },
      tedious: {
        ...T,
        connectionFactory: () =>
          new T.Connection({
            server: config.host,
            authentication: { type: 'default', options: { userName: config.user, password: config.password } },
            options: {
              port: config.port || 1433,
              database: config.database,
              encrypt: !!config.ssl,
              trustServerCertificate: !!config.trustServerCertificate,
              connectTimeout: 15000
            }
          })
      }
    })
  })
  return base('mssql', config, db, async () => {
    await db.destroy()
  })
}
