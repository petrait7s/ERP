/** Tamper-evident audit log: each entry stores sha256(prev_hash + canonical entry). */
import { createHash } from 'node:crypto'
import type { Row } from '@shared/ipc'
import { getEntity } from '@shared/schema'
import { newId, type Q } from './repo'
import { nowIso, type Ctx } from './context'
import { db } from '../db/manager'

const IGNORE = new Set(['updated_at', 'updated_by', 'version', 'created_at', 'created_by', 'password_hash', 'pin_hash'])

export function diff(before: Row | null, after: Row | null): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {}
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  for (const k of keys) {
    if (IGNORE.has(k) || k.startsWith('_')) continue
    const a = before?.[k] ?? null
    const b = after?.[k] ?? null
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = [a, b]
  }
  return out
}

let lastHashCache: { company: string; hash: string } | null = null

async function lastHash(q: Q, companyId: string): Promise<string> {
  if (lastHashCache && lastHashCache.company === companyId) return lastHashCache.hash
  const r = await db()
    .paginate(q.selectFrom('audit_log').select(['hash']).where('company_id', '=', companyId).orderBy('at', 'desc').orderBy('id', 'desc'), 1, 0)
    .executeTakeFirst()
  return (r as Row | undefined)?.hash ?? 'GENESIS'
}

export function entryHash(prev: string, e: Row): string {
  const canonical = JSON.stringify([e.id, e.at, e.user_name, e.action, e.entity, e.record_id, e.summary, e.changes])
  return createHash('sha256').update(prev + '|' + canonical).digest('hex')
}

export async function audit(q: Q, ctx: Ctx, action: string, entity: string, recordId: string, summary: string, changes: unknown = null): Promise<void> {
  if (ctx.demo) return
  const prev = await lastHash(q, ctx.companyId)
  const entry: Row = {
    id: newId(),
    company_id: ctx.companyId,
    at: nowIso(),
    user_name: ctx.userName,
    action,
    entity,
    record_id: recordId,
    summary: summary.slice(0, 480),
    changes: changes ? JSON.stringify(changes) : null
  }
  entry.prev_hash = prev
  entry.hash = entryHash(prev, entry)
  await q
    .insertInto('audit_log')
    .values({ ...entry, created_at: entry.at, updated_at: entry.at, created_by: ctx.userId, updated_by: ctx.userId, version: 1, device_id: ctx.deviceId })
    .execute()
  lastHashCache = { company: ctx.companyId, hash: entry.hash }
}

export function resetAuditCache(): void {
  lastHashCache = null
}

export async function auditChange(q: Q, ctx: Ctx, entity: string, before: Row | null, after: Row): Promise<void> {
  const e = getEntity(entity)
  const title = String(after[e.titleField] ?? after.code ?? after.id)
  const changes = diff(before, after)
  if (before && Object.keys(changes).length === 0) return
  await audit(q, ctx, before ? 'update' : 'create', entity, after.id, `${before ? 'Updated' : 'Created'} ${e.label[0]} ${title}`, changes)
}

export async function verifyChain(q: Q, companyId: string): Promise<{ ok: boolean; checked: number; brokenAt?: string }> {
  const rows = (await q.selectFrom('audit_log').selectAll().where('company_id', '=', companyId).orderBy('at', 'asc').orderBy('id', 'asc').execute()) as Row[]
  let prev = 'GENESIS'
  let n = 0
  for (const r of rows) {
    const h = entryHash(prev, r)
    if (r.prev_hash !== prev || r.hash !== h) return { ok: false, checked: n, brokenAt: r.id }
    prev = r.hash
    n++
  }
  return { ok: true, checked: n }
}
