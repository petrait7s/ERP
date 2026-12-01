/**
 * Backup & restore. SQLite: online backup API (consistent while in use). Server engines: logical JSON dump of all tables.
 * Optional AES-256-GCM encryption with a scrypt-derived key. Restore always takes a safety backup first.
 */
import { app, BrowserWindow, dialog } from 'electron'
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import BetterSqlite3 from 'better-sqlite3'
import type { BackupInfo, Row } from '@shared/ipc'
import { db, closeDatabase, openDatabase, loadDbConfig } from '../db/manager'
import { tableCopyOrder } from '../db/migrations'
import { E } from './errors'
import { log } from '../log'
import { getSession, systemCtx } from './context'
import { getSettings } from './settings'
import { resetAuditCache } from './audit'
import { clearLedgerCache } from '../modules/ledger'

const MAGIC = Buffer.from('EOSB1')

export function backupDir(custom?: string | null): string {
  const d = custom && custom.trim() ? custom : join(app.getPath('userData'), 'backups')
  mkdirSync(d, { recursive: true })
  return d
}

function encrypt(data: Buffer, password: string): Buffer {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(password, salt, 32)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([c.update(data), c.final()])
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc])
}

function decrypt(buf: Buffer, password: string): Buffer {
  if (!buf.subarray(0, 5).equals(MAGIC)) throw E.validation('Not an encrypted EstateOS backup.')
  const salt = buf.subarray(5, 21)
  const iv = buf.subarray(21, 33)
  const tag = buf.subarray(33, 49)
  const key = scryptSync(password, salt, 32)
  const d = createDecipheriv('aes-256-gcm', key, iv)
  d.setAuthTag(tag)
  try {
    return Buffer.concat([d.update(buf.subarray(49)), d.final()])
  } catch {
    throw E.validation('Wrong backup password or the file is damaged.')
  }
}

function describe(file: string): BackupInfo {
  const name = basename(file)
  const st = statSync(file)
  const kind = (['auto', 'manual', 'pre-migration', 'pre-restore', 'pre-switch'].find((k) => name.includes(`-${k}-`) || name.startsWith(`${k}-`)) ?? 'manual') as BackupInfo['kind']
  return { file, name, size: st.size, created: st.mtime.toISOString(), encrypted: name.endsWith('.enc'), kind }
}

async function folderSetting(): Promise<string | null> {
  const s = getSession()
  if (!s) return null
  return ((await getSettings(db().db, s, ['backup.folder']))['backup.folder'] as string) || null
}

export async function listBackups(): Promise<BackupInfo[]> {
  const dirs = new Set([backupDir(), backupDir(await folderSetting())])
  const out: BackupInfo[] = []
  for (const d of dirs) {
    for (const f of readdirSync(d)) {
      if (/\.(db|eosdump|enc)$/.test(f)) out.push(describe(join(d, f)))
    }
  }
  return out.sort((a, b) => b.created.localeCompare(a.created))
}

async function logicalDump(): Promise<Buffer> {
  const out: Record<string, Row[]> = {}
  for (const t of tableCopyOrder()) out[t] = (await db().db.selectFrom(t).selectAll().execute()) as Row[]
  return gzipSync(Buffer.from(JSON.stringify({ format: 'estateos-dump-1', created: new Date().toISOString(), tables: out })))
}

export async function createBackup(opts: { password?: string; kind?: BackupInfo['kind']; dir?: string } = {}): Promise<BackupInfo> {
  const a = db()
  const kind = opts.kind ?? 'manual'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const dir = opts.dir ?? backupDir(await folderSetting())
  let file: string
  if (a.engine === 'sqlite' && a.sqlite) {
    file = join(dir, `estateos-${kind}-${stamp}.db`)
    await a.sqlite.backup(file)
    if (opts.password) {
      const enc = encrypt(readFileSync(file), opts.password)
      unlinkSync(file)
      file += '.enc'
      writeFileSync(file, enc)
    }
  } else {
    file = join(dir, `estateos-${kind}-${stamp}.eosdump`)
    let data: Buffer = await logicalDump()
    if (opts.password) {
      data = encrypt(data, opts.password)
      file += '.enc'
    }
    writeFileSync(file, data)
  }
  log.info('Backup created', basename(file))
  return describe(file)
}

function prepareSqliteFile(file: string, password?: string): string {
  let src = file
  if (file.endsWith('.enc')) {
    if (!password) throw E.validation('This backup is encrypted. Enter its password.')
    const tmp = join(app.getPath('temp'), `eos-restore-${Date.now()}.db`)
    writeFileSync(tmp, decrypt(readFileSync(file), password))
    src = tmp
  }
  return src
}

export async function verifyBackup(file: string, password?: string): Promise<{ ok: boolean; detail: string }> {
  try {
    if (!existsSync(file)) return { ok: false, detail: 'File not found' }
    const isDump = file.includes('.eosdump')
    if (isDump) {
      let buf: Buffer = readFileSync(file)
      if (file.endsWith('.enc')) buf = decrypt(buf, password ?? '')
      const j = JSON.parse(gunzipSync(buf).toString('utf8'))
      return { ok: j.format === 'estateos-dump-1', detail: `${Object.keys(j.tables).length} tables, created ${j.created}` }
    }
    const src = prepareSqliteFile(file, password)
    const h = new BetterSqlite3(src, { readonly: true, fileMustExist: true })
    try {
      const chk = h.pragma('integrity_check', { simple: true })
      const users = (h.prepare('select count(*) as n from users').get() as { n: number }).n
      const tables = (h.prepare("select count(*) as n from sqlite_master where type='table'").get() as { n: number }).n
      return { ok: chk === 'ok', detail: `Integrity ${chk}; ${tables} tables; ${users} users` }
    } finally {
      h.close()
    }
  } catch (e) {
    return { ok: false, detail: (e as Error).message }
  }
}

export async function restoreBackup(file: string, password?: string): Promise<void> {
  const v = await verifyBackup(file, password)
  if (!v.ok) throw E.validation(`Backup failed verification: ${v.detail}`)
  await createBackup({ kind: 'pre-restore' })
  const config = loadDbConfig()
  if (file.includes('.eosdump')) {
    let buf: Buffer = readFileSync(file)
    if (file.endsWith('.enc')) buf = decrypt(buf, password ?? '')
    const j = JSON.parse(gunzipSync(buf).toString('utf8')) as { tables: Record<string, Row[]> }
    await db()
      .db.transaction()
      .execute(async (q) => {
        for (const t of [...tableCopyOrder()].reverse()) await q.deleteFrom(t).execute()
        for (const t of tableCopyOrder()) {
          const rows = j.tables[t] ?? []
          for (let i = 0; i < rows.length; i += 200) if (rows.slice(i, i + 200).length) await q.insertInto(t).values(rows.slice(i, i + 200)).execute()
        }
      })
  } else {
    if (config.engine !== 'sqlite') throw E.rule('A SQLite backup can only be restored while using SQLite. Use the migration tool to load it into a server database.')
    const src = prepareSqliteFile(file, password)
    await closeDatabase()
    for (const ext of ['-wal', '-shm']) if (existsSync(config.file + ext)) unlinkSync(config.file + ext)
    copyFileSync(src, config.file!)
    await openDatabase(config)
  }
  resetAuditCache()
  clearLedgerCache()
  log.warn('Database restored from', basename(file))
}

export async function restoreFromDialog(password?: string): Promise<boolean> {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'EstateOS backup', extensions: ['db', 'enc', 'eosdump'] }] })
  if (r.canceled || !r.filePaths[0]) return false
  await restoreBackup(r.filePaths[0], password)
  return true
}

export async function exportBackupTo(file: string): Promise<boolean> {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const r = await dialog.showSaveDialog(win, { defaultPath: basename(file) })
  if (r.canceled || !r.filePath) return false
  copyFileSync(file, r.filePath)
  return true
}

/** Daily automatic backup with retention. Runs on startup and hourly. */
export async function autoBackupTick(companyId: string | null): Promise<void> {
  try {
    if (!companyId) return
    const ctx = systemCtx(companyId)
    const s = await getSettings(db().db, ctx, ['backup.auto', 'backup.retention', 'backup.folder'])
    if (s['backup.auto'] === false) return
    const dir = backupDir((s['backup.folder'] as string) || null)
    const today = new Date().toISOString().slice(0, 10)
    const autos = readdirSync(dir).filter((f) => f.includes('-auto-')).sort()
    if (autos.some((f) => f.includes(`-auto-${today}`))) return
    await createBackup({ kind: 'auto', dir })
    const keep = Math.max(1, Number(s['backup.retention'] ?? 14))
    const all = readdirSync(dir).filter((f) => f.includes('-auto-')).sort()
    for (const f of all.slice(0, Math.max(0, all.length - keep))) {
      try {
        unlinkSync(join(dir, f))
      } catch {}
    }
  } catch (e) {
    log.error('Auto backup failed', e)
  }
}
