/** Company-scoped settings stored as JSON in the settings table (key prefixed with the company id). */
import type { Row } from '@shared/ipc'
import { db } from '../db/manager'
import { newId, type Q } from './repo'
import type { Ctx } from './context'

export const DEFAULT_SETTINGS: Row = {
  'company.name': 'My Company',
  'format.bnDigits': false,
  'format.dateStyle': 'dmy',
  'format.banglaCalendar': false,
  'format.weekStartSaturday': true,
  'sales.discountApprovalPct': 3,
  'sales.holdDays': 7,
  'sales.cancellationDeductionPct': 10,
  'sales.defaultLateFeePct': 2,
  'sales.defaultGraceDays': 7,
  'sales.transferFee': 5000000,
  'alerts.dueDays': 7,
  'alerts.permitDays': 30,
  'backup.auto': true,
  'backup.retention': 14,
  'backup.folder': '',
  'backup.encrypt': false,
  'session.timeoutMin': 30,
  'updates.url': '',
  'updates.auto': true,
  'print.showLogo': true,
  'print.footer': 'This is a computer generated document.',
  'print.signatories': 'Prepared by|Checked by|Authorised by'
}

const k = (companyId: string, key: string) => `${companyId}:${key}`

export async function getSettings(q: Q, ctx: Ctx, keys: string[]): Promise<Row> {
  const out: Row = {}
  const full = keys.map((x) => k(ctx.companyId, x))
  const rows = full.length ? ((await q.selectFrom('settings').select(['key', 'value']).where('key', 'in', full).where('deleted_at', 'is', null).execute()) as Row[]) : []
  const map = new Map(rows.map((r) => [r.key, r.value]))
  for (const key of keys) {
    const v = map.get(k(ctx.companyId, key))
    if (v !== undefined && v !== null) {
      try {
        out[key] = JSON.parse(v)
      } catch {
        out[key] = v
      }
    } else out[key] = DEFAULT_SETTINGS[key] ?? null
  }
  return out
}

export async function getSetting<T = unknown>(q: Q, ctx: Ctx, key: string): Promise<T> {
  return (await getSettings(q, ctx, [key]))[key] as T
}

export async function setSettings(q: Q, ctx: Ctx, values: Row): Promise<void> {
  const now = new Date().toISOString()
  for (const [key, value] of Object.entries(values)) {
    const full = k(ctx.companyId, key)
    const existing = (await q.selectFrom('settings').select(['id']).where('key', '=', full).executeTakeFirst()) as Row | undefined
    const json = JSON.stringify(value)
    if (existing) await q.updateTable('settings').set({ value: json, updated_at: now, updated_by: ctx.userId, deleted_at: null }).where('id', '=', existing.id).execute()
    else
      await q
        .insertInto('settings')
        .values({ id: newId(), key: full, value: json, created_at: now, updated_at: now, created_by: ctx.userId, updated_by: ctx.userId, version: 1, device_id: ctx.deviceId })
        .execute()
  }
}

/** Device-level metadata not tied to a company (e.g. setup flag). */
export async function getMeta(key: string): Promise<string | null> {
  const r = (await db().db.selectFrom('app_meta').select(['meta_value']).where('meta_key', '=', key).executeTakeFirst()) as Row | undefined
  return r?.meta_value ?? null
}

export async function setMeta(key: string, value: string | null, q: Q = db().db): Promise<void> {
  await q.deleteFrom('app_meta').where('meta_key', '=', key).execute()
  if (value !== null) await q.insertInto('app_meta').values({ meta_key: key, meta_value: value }).execute()
}
