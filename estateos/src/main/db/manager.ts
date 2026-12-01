/**
 * Owns the active DatabaseAdapter. Loads the encrypted connection config, runs integrity checks and migrations
 * (with an automatic pre-migration backup), and performs the "switch database" flow.
 */
import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, renameSync, statSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createAdapter, type DatabaseAdapter } from './adapter'
import { runMigrations, pendingMigrations, currentSchemaVersion } from './migrations'
import type { DbConfig } from '@shared/ipc'
import { log } from '../log'

let adapter: DatabaseAdapter | null = null

export function dataDir(): string {
  const d = join(app.getPath('userData'), 'data')
  mkdirSync(d, { recursive: true })
  return d
}

export function defaultSqliteFile(): string {
  return join(dataDir(), 'estateos.db')
}

const configFile = () => join(app.getPath('userData'), 'db-config.json')

interface StoredConfig extends Omit<DbConfig, 'password'> {
  passwordEnc?: string
  passwordPlain?: string
}

export function loadDbConfig(): DbConfig {
  try {
    if (existsSync(configFile())) {
      const s = JSON.parse(readFileSync(configFile(), 'utf8')) as StoredConfig
      let password: string | undefined
      if (s.passwordEnc && safeStorage.isEncryptionAvailable()) {
        password = safeStorage.decryptString(Buffer.from(s.passwordEnc, 'base64'))
      } else if (s.passwordPlain) {
        password = Buffer.from(s.passwordPlain, 'base64').toString('utf8')
      }
      const { passwordEnc: _e, passwordPlain: _p, ...rest } = s
      return { ...rest, password }
    }
  } catch (e) {
    log.error('Failed to read db config, falling back to SQLite', e)
  }
  return { engine: 'sqlite', file: defaultSqliteFile() }
}

export function saveDbConfig(c: DbConfig): void {
  const { password, ...rest } = c
  const s: StoredConfig = { ...rest }
  if (password) {
    if (safeStorage.isEncryptionAvailable()) s.passwordEnc = safeStorage.encryptString(password).toString('base64')
    else s.passwordPlain = Buffer.from(password, 'utf8').toString('base64')
  }
  writeFileSync(configFile(), JSON.stringify(s, null, 2), 'utf8')
}

export function describeConfig(c: DbConfig): string {
  if (c.engine === 'sqlite') return `SQLite · ${c.file}`
  const names = { postgres: 'PostgreSQL', mysql: 'MySQL/MariaDB', mssql: 'SQL Server' } as const
  return `${names[c.engine]} · ${c.user ?? ''}@${c.host}:${c.port ?? ''}/${c.database}`
}

export function db(): DatabaseAdapter {
  if (!adapter) throw new Error('Database is not open')
  return adapter
}

export function hasDb(): boolean {
  return adapter !== null
}

/** Copy a SQLite file aside before migrations or risky operations. */
function sqliteSnapshot(file: string, kind: string): string | null {
  if (!existsSync(file)) return null
  const dir = join(app.getPath('userData'), 'backups')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const out = join(dir, `${kind}-${stamp}.db`)
  copyFileSync(file, out)
  return out
}

export async function openDatabase(config = loadDbConfig()): Promise<DatabaseAdapter> {
  if (config.engine === 'sqlite') {
    const file = config.file || defaultSqliteFile()
    config.file = file
    if (existsSync(file)) {
      // Recover from a corrupt file: test-open, quick_check, otherwise quarantine and restore the newest backup.
      try {
        const probe = await createAdapter(config)
        const chk = await probe.integrityCheck()
        await probe.close()
        if (!chk.ok) throw new Error('Integrity check failed: ' + chk.detail)
      } catch (e) {
        log.error('Database integrity problem', e)
        const quarantine = file + '.corrupt-' + Date.now()
        try {
          renameSync(file, quarantine)
        } catch {}
        const restored = restoreNewestSnapshot(file)
        log.warn(`Quarantined damaged database to ${quarantine}; restored=${restored}`)
      }
    }
  }
  const a = await createAdapter(config)
  try {
    const pending = await pendingMigrations(a)
    if (pending.length > 0) {
      if (config.engine === 'sqlite' && config.file && existsSync(config.file) && statSync(config.file).size > 0) {
        try {
          a.sqlite?.pragma('wal_checkpoint(TRUNCATE)')
        } catch {}
        sqliteSnapshot(config.file, 'pre-migration')
      }
      const r = await runMigrations(a)
      log.info('Migrations applied', r.applied)
    }
  } catch (e) {
    await a.close().catch(() => undefined)
    throw e
  }
  adapter = a
  return a
}

function restoreNewestSnapshot(target: string): boolean {
  const dir = join(app.getPath('userData'), 'backups')
  if (!existsSync(dir)) return false
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((x, y) => y.t - x.t)
  if (!files.length) return false
  copyFileSync(join(dir, files[0].f), target)
  return true
}

export async function closeDatabase(): Promise<void> {
  if (!adapter) return
  const a = adapter
  adapter = null
  try {
    a.sqlite?.pragma('wal_checkpoint(TRUNCATE)')
  } catch {}
  await a.close()
}

export async function schemaVersion(): Promise<string> {
  return adapter ? currentSchemaVersion(adapter) : 'none'
}

export async function testConnection(c: DbConfig): Promise<{ ok: boolean; detail: string }> {
  try {
    const a = await createAdapter(c)
    const r = await a.integrityCheck()
    await a.close()
    return r
  } catch (e) {
    return { ok: false, detail: (e as Error).message }
  }
}

export { sqliteSnapshot }
