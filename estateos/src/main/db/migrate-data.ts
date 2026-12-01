/**
 * Data migration tool: copy everything from the current database to a target (any engine), verify row counts
 * and per-table checksums. The source is never modified; a failed copy leaves the source in use.
 */
import { createHash } from 'node:crypto'
import type { DbConfig, MigrationReport, Row } from '@shared/ipc'
import { createAdapter, type DatabaseAdapter } from './adapter'
import { runMigrations, tableCopyOrder } from './migrations'
import { db } from './manager'
import { log } from '../log'

function checksum(rows: Row[]): string {
  const h = createHash('sha256')
  const key = (r: Row) => String(r.id ?? r.meta_key)
  for (const r of [...rows].sort((a, b) => key(a).localeCompare(key(b)))) h.update(`${key(r)}|${r.version ?? ''}|${r.updated_at ?? ''}|${r.meta_value ?? ''};`)
  return h.digest('hex')
}

function normalise(rows: Row[]): Row[] {
  return rows.map((r) => {
    const o: Row = {}
    for (const [k, v] of Object.entries(r)) o[k] = typeof v === 'bigint' ? Number(v) : v instanceof Date ? v.toISOString() : v
    return o
  })
}

export async function migrateTo(target: DbConfig, onProgress?: (done: number, total: number, label: string) => void): Promise<MigrationReport> {
  const started = Date.now()
  const src = db()
  let dst: DatabaseAdapter | null = null
  const report: MigrationReport = { ok: false, tables: [], durationMs: 0 }
  try {
    dst = await createAdapter(target)
    const chk = await dst.integrityCheck()
    if (!chk.ok) throw new Error('Cannot connect to target: ' + chk.detail)
    await runMigrations(dst)
    const tables = tableCopyOrder()
    // Target must be empty (or contain only what migrations created) to avoid mixing data.
    for (const t of tables) {
      const r = (await dst.db.selectFrom(t).select((eb: any) => eb.fn.countAll().as('n')).executeTakeFirst()) as Row
      if (Number(r?.n ?? 0) > 0) throw new Error(`Target table "${t}" is not empty. Use an empty database.`)
    }
    let i = 0
    for (const t of tables) {
      onProgress?.(i++, tables.length, t)
      const rows = normalise((await src.db.selectFrom(t).selectAll().execute()) as Row[])
      await dst.db.transaction().execute(async (q) => {
        const batch = dst!.engine === 'mssql' ? 50 : 200
        for (let k = 0; k < rows.length; k += batch) await q.insertInto(t).values(rows.slice(k, k + batch)).execute()
      })
      const back = normalise((await dst.db.selectFrom(t).selectAll().execute()) as Row[])
      const ok = checksum(rows) === checksum(back)
      report.tables.push({ table: t, source: rows.length, target: back.length, checksumOk: ok && rows.length === back.length })
      if (!ok || rows.length !== back.length) throw new Error(`Verification failed for table ${t}`)
    }
    onProgress?.(tables.length, tables.length, 'done')
    report.ok = true
  } catch (e) {
    report.error = (e as Error).message
    log.error('Data migration failed', e)
  } finally {
    report.durationMs = Date.now() - started
    if (dst) await dst.close().catch(() => undefined)
  }
  return report
}
