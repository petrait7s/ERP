/**
 * Generic repository over the entity registry. All SQL is parameterised through Kysely.
 * Handles company scoping, soft delete, optimistic locking, value (de)serialisation and ref display labels.
 */
import { sql, type Kysely } from 'kysely'
import { v7 as uuidv7 } from 'uuid'
import { getEntity, storedFields, ENTITY_MAP, type EntityDef, type FieldDef } from '@shared/schema'
import type { Filter, ListParams, ListResult, Row } from '@shared/ipc'
import { db } from '../db/manager'
import { canSeeSensitive, nowIso, type Ctx } from './context'
import { E } from './errors'

export type Q = Kysely<any>

export const newId = (): string => uuidv7()

const SYS = new Set(['id', 'company_id', 'created_at', 'updated_at', 'created_by', 'updated_by', 'deleted_at', 'version', 'device_id'])

export function fieldMap(e: EntityDef): Map<string, FieldDef> {
  return new Map(storedFields(e).map((f) => [f.name, f]))
}

/** Convert a JS value to its stored representation. */
export function toDbValue(f: FieldDef | undefined, v: unknown): unknown {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  if (!f) return v
  switch (f.type) {
    case 'bool':
      return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0
    case 'json':
      return typeof v === 'string' ? v : JSON.stringify(v)
    case 'money':
    case 'int': {
      const n = typeof v === 'number' ? v : Number(v)
      if (!Number.isFinite(n)) return null
      return Math.round(n)
    }
    case 'number':
    case 'percent': {
      const n = typeof v === 'number' ? v : Number(v)
      return Number.isFinite(n) ? n : null
    }
    default:
      return typeof v === 'string' ? v : String(v)
  }
}

export function fromDbRow(e: EntityDef, r: Row): Row {
  const out: Row = { ...r }
  for (const f of storedFields(e)) {
    const v = r[f.name]
    if (v === undefined) continue
    if (f.type === 'bool') out[f.name] = v === null ? false : Number(v) === 1
    else if (f.type === 'json') {
      if (typeof v === 'string' && v) {
        try {
          out[f.name] = JSON.parse(v)
        } catch {
          out[f.name] = null
        }
      }
    } else if ((f.type === 'money' || f.type === 'int' || f.type === 'number' || f.type === 'percent') && v !== null) out[f.name] = Number(v)
  }
  if (out.version !== undefined && out.version !== null) out.version = Number(out.version)
  return out
}

export function stripSensitive(ctx: Ctx, e: EntityDef, r: Row): Row {
  if (e.name === 'users') {
    r = { ...r }
    delete r.password_hash
    delete r.pin_hash
  }
  if (canSeeSensitive(ctx)) return r
  const out = { ...r }
  for (const f of e.fields) if (f.sensitive) delete out[f.name]
  return out
}

function scoped(ctx: Ctx, e: EntityDef, qb: any, alias?: string): any {
  const col = (c: string) => (alias ? `${alias}.${c}` : c)
  if (!e.global) qb = qb.where(col('company_id'), '=', ctx.companyId)
  if (ctx.projectAccess.length && !ctx.system) {
    if (e.name === 'projects') qb = qb.where(col('id'), 'in', ctx.projectAccess)
    else if (e.fields.some((f) => f.name === 'project_id'))
      qb = qb.where((eb: any) => eb.or([eb(col('project_id'), 'in', ctx.projectAccess), eb(col('project_id'), 'is', null)]))
  }
  return qb
}

export function scopedSelect(q: Q, ctx: Ctx, entity: string, opts: { includeDeleted?: boolean } = {}): any {
  const e = getEntity(entity)
  let qb = q.selectFrom(entity).selectAll()
  qb = scoped(ctx, e, qb)
  if (!opts.includeDeleted) qb = qb.where('deleted_at', 'is', null)
  return qb
}

export async function findById(q: Q, ctx: Ctx, entity: string, id: string, opts: { includeDeleted?: boolean } = {}): Promise<Row | null> {
  const e = getEntity(entity)
  const r = await scopedSelect(q, ctx, entity, opts).where('id', '=', id).executeTakeFirst()
  return r ? fromDbRow(e, r) : null
}

export async function mustFind(q: Q, ctx: Ctx, entity: string, id: string): Promise<Row> {
  const r = await findById(q, ctx, entity, id)
  if (!r) throw E.notFound(getEntity(entity).label[0])
  return r
}

export async function findWhere(q: Q, ctx: Ctx, entity: string, where: Row = {}, order?: { field: string; dir?: 'asc' | 'desc' }): Promise<Row[]> {
  const e = getEntity(entity)
  let qb = scopedSelect(q, ctx, entity)
  for (const [k, v] of Object.entries(where)) {
    if (v === null) qb = qb.where(k, 'is', null)
    else if (Array.isArray(v)) qb = v.length ? qb.where(k, 'in', v) : qb.where(sql.lit(1), '=', 0)
    else qb = qb.where(k, '=', toDbValue(e.fields.find((f) => f.name === k), v))
  }
  if (order) qb = qb.orderBy(order.field, order.dir ?? 'asc')
  const rows = await qb.execute()
  return rows.map((r: Row) => fromDbRow(e, r))
}

export async function findOne(q: Q, ctx: Ctx, entity: string, where: Row): Promise<Row | null> {
  return (await findWhere(q, ctx, entity, where))[0] ?? null
}

export function serialize(e: EntityDef, data: Row): Row {
  const fm = fieldMap(e)
  const out: Row = {}
  for (const [k, v] of Object.entries(data)) {
    if (SYS.has(k) || !fm.has(k)) continue
    const dv = toDbValue(fm.get(k), v)
    if (dv !== undefined) out[k] = dv
  }
  return out
}

export async function insertRow(q: Q, ctx: Ctx, entity: string, data: Row): Promise<Row> {
  const e = getEntity(entity)
  const now = nowIso()
  const id = (data.id as string) || newId()
  const row: Row = {
    ...serialize(e, data),
    id,
    company_id: e.global ? (data.company_id ?? null) : ctx.companyId,
    created_at: now,
    updated_at: now,
    created_by: ctx.userId,
    updated_by: ctx.userId,
    version: 1,
    device_id: ctx.demo ? 'demo' : ctx.deviceId
  }
  // defaults
  for (const f of storedFields(e)) {
    if (row[f.name] === undefined && f.default !== undefined) row[f.name] = toDbValue(f, f.default)
  }
  await q.insertInto(entity).values(row).execute()
  return fromDbRow(e, row)
}

export async function updateRow(q: Q, ctx: Ctx, entity: string, id: string, patch: Row, expectedVersion?: number): Promise<Row> {
  const e = getEntity(entity)
  const cur = await findById(q, ctx, entity, id)
  if (!cur) throw E.notFound(e.label[0])
  if (expectedVersion !== undefined && expectedVersion !== null && Number(cur.version) !== Number(expectedVersion)) throw E.conflict()
  const values = { ...serialize(e, patch), updated_at: nowIso(), updated_by: ctx.userId, version: Number(cur.version) + 1 }
  let qb = q.updateTable(entity).set(values).where('id', '=', id).where('version', '=', cur.version)
  if (!e.global) qb = qb.where('company_id', '=', ctx.companyId)
  const res = await qb.executeTakeFirst()
  if (Number(res.numUpdatedRows ?? 0) === 0) throw E.conflict()
  return { ...cur, ...fromDbRow(e, { ...serialize(e, patch) }), updated_at: values.updated_at, version: values.version }
}

/** Internal update without version check (system postings). */
export async function patchRow(q: Q, ctx: Ctx, entity: string, id: string, patch: Row): Promise<void> {
  const e = getEntity(entity)
  let qb = q
    .updateTable(entity)
    .set({ ...serialize(e, patch), updated_at: nowIso(), updated_by: ctx.userId, version: sql`version + 1` })
    .where('id', '=', id)
  if (!e.global) qb = qb.where('company_id', '=', ctx.companyId)
  await qb.execute()
}

export async function softDelete(q: Q, ctx: Ctx, entity: string, id: string): Promise<void> {
  await patchRow(q, ctx, entity, id, {})
  const e = getEntity(entity)
  let qb = q.updateTable(entity).set({ deleted_at: nowIso() }).where('id', '=', id)
  if (!e.global) qb = qb.where('company_id', '=', ctx.companyId)
  await qb.execute()
}

export async function hardDeleteWhere(q: Q, ctx: Ctx, entity: string, where: Row): Promise<void> {
  const e = getEntity(entity)
  let qb = q.deleteFrom(entity)
  if (!e.global) qb = qb.where('company_id', '=', ctx.companyId)
  for (const [k, v] of Object.entries(where)) qb = qb.where(k, '=', v as any)
  await qb.execute()
}

function lowerExpr(col: string): any {
  return db().engine === 'sqlite' ? sql`eos_lower(${sql.ref(col)})` : sql`lower(${sql.ref(col)})`
}

export function applyFilters(e: EntityDef, qb: any, filters: Filter[] = []): any {
  const fm = fieldMap(e)
  for (const f of filters) {
    const known = fm.has(f.field) || SYS.has(f.field)
    if (!known) continue
    const fd = fm.get(f.field)
    const v = Array.isArray(f.value) ? f.value.map((x) => toDbValue(fd, x)) : toDbValue(fd, f.value)
    switch (f.op) {
      case 'eq':
        qb = v === null ? qb.where(f.field, 'is', null) : qb.where(f.field, '=', v)
        break
      case 'ne':
        qb = v === null ? qb.where(f.field, 'is not', null) : qb.where((eb: any) => eb.or([eb(f.field, '<>', v), eb(f.field, 'is', null)]))
        break
      case 'gt':
        qb = qb.where(f.field, '>', v)
        break
      case 'gte':
        qb = qb.where(f.field, '>=', v)
        break
      case 'lt':
        qb = qb.where(f.field, '<', v)
        break
      case 'lte':
        qb = qb.where(f.field, '<=', v)
        break
      case 'in':
        qb = Array.isArray(v) && v.length ? qb.where(f.field, 'in', v) : qb.where(sql.lit(1), '=', 0)
        break
      case 'null':
        qb = qb.where(f.field, 'is', null)
        break
      case 'notnull':
        qb = qb.where(f.field, 'is not', null)
        break
      case 'like':
        qb = qb.where(lowerExpr(f.field), 'like', `%${String(f.value ?? '').toLowerCase()}%`)
        break
    }
  }
  return qb
}

export function applySearch(e: EntityDef, qb: any, search?: string): any {
  if (!search || !search.trim()) return qb
  const s = `%${search.trim().toLowerCase()}%`
  const cols = (e.searchFields ?? [e.titleField, 'code']).filter((c) => e.fields.some((f) => f.name === c && f.type !== 'ref'))
  if (!cols.length) return qb
  return qb.where((eb: any) => eb.or(cols.map((c) => eb(lowerExpr(c), 'like', s))))
}

export async function listRows(q: Q, ctx: Ctx, p: ListParams): Promise<ListResult> {
  const e = getEntity(p.entity)
  let qb = scopedSelect(q, ctx, p.entity, { includeDeleted: p.includeDeleted })
  qb = applyFilters(e, qb, p.filters)
  qb = applySearch(e, qb, p.search)
  const countQb = qb.clearSelect().select((eb: any) => eb.fn.countAll().as('n'))
  const totalRow = await countQb.executeTakeFirst()
  const total = Number(totalRow?.n ?? 0)
  const sorts = p.sort?.length ? p.sort : e.defaultSort ? [e.defaultSort] : [{ field: 'created_at', dir: 'desc' as const }]
  const fm = fieldMap(e)
  for (const s of sorts) if (fm.has(s.field) || SYS.has(s.field)) qb = qb.orderBy(s.field, s.dir)
  qb = qb.orderBy('id', 'asc')
  qb = db().paginate(qb, Math.min(p.limit ?? 200, 100000), p.offset ?? 0)
  const raw = await qb.execute()
  const rows = raw.map((r: Row) => stripSensitive(ctx, e, fromDbRow(e, r)))
  const labels = await refLabels(q, ctx, e, rows)
  return { rows, total, labels }
}

/** Display text for a record of an entity. */
export function displayOf(e: EntityDef, r: Row): string {
  const t = r[e.titleField]
  if (e.name === 'units' || e.name === 'bookings' || e.name === 'receipts') return String(r.code ?? t ?? '')
  if (r.code && e.titleField !== 'code' && ['customers', 'vendors', 'contractors', 'items', 'employees', 'projects', 'landowners', 'workers'].includes(e.name))
    return `${t ?? ''} (${r.code})`
  if (e.name === 'accounts') return `${r.code} · ${r.name}`
  return t === null || t === undefined ? String(r.code ?? r.id ?? '') : String(t)
}

/** Resolve ref ids to labels in bulk: labels[rowId][field] = text. */
export async function refLabels(q: Q, ctx: Ctx, e: EntityDef, rows: Row[], onlyFields?: string[]): Promise<Record<string, Record<string, string>>> {
  const out: Record<string, Record<string, string>> = {}
  if (!rows.length) return out
  const refFields = storedFields(e).filter((f) => f.type === 'ref' && (!onlyFields || onlyFields.includes(f.name)))
  // group ids by target entity
  const want = new Map<string, Set<string>>()
  const targetOf = (f: FieldDef, r: Row): string | undefined => (f.refFrom ? f.refMap?.[r[f.refFrom]] : f.ref)
  for (const r of rows) {
    for (const f of refFields) {
      const id = r[f.name]
      const t = targetOf(f, r)
      if (!id || !t || !ENTITY_MAP[t]) continue
      if (!want.has(t)) want.set(t, new Set())
      want.get(t)!.add(String(id))
    }
  }
  const resolved = new Map<string, Map<string, string>>()
  for (const [t, ids] of want) {
    const te = getEntity(t)
    const m = new Map<string, string>()
    const list = [...ids]
    for (let i = 0; i < list.length; i += 500) {
      const chunk = list.slice(i, i + 500)
      const cols = ['id', te.titleField, ...(te.fields.some((f) => f.name === 'code') && te.titleField !== 'code' ? ['code'] : []), ...(te.name === 'accounts' ? ['name'] : [])]
      const uniq = [...new Set(cols)].filter((c) => c === 'id' || te.fields.some((f) => f.name === c))
      const res = await q.selectFrom(t).select(uniq).where('id', 'in', chunk).execute()
      for (const r of res as Row[]) m.set(String(r.id), displayOf(te, r))
    }
    resolved.set(t, m)
  }
  for (const r of rows) {
    const lr: Record<string, string> = {}
    for (const f of refFields) {
      const id = r[f.name]
      const t = targetOf(f, r)
      if (id && t) lr[f.name] = resolved.get(t)?.get(String(id)) ?? ''
    }
    out[r.id] = lr
  }
  void ctx
  return out
}

export async function sumWhere(q: Q, ctx: Ctx, entity: string, col: string, where: Row): Promise<number> {
  const e = getEntity(entity)
  let qb: any = q.selectFrom(entity).select((eb: any) => eb.fn.sum(col).as('s')).where('deleted_at', 'is', null)
  if (!e.global) qb = qb.where('company_id', '=', ctx.companyId)
  for (const [k, v] of Object.entries(where)) {
    if (Array.isArray(v)) qb = v.length ? qb.where(k, 'in', v) : qb.where(sql.lit(1), '=', 0)
    else qb = v === null ? qb.where(k, 'is', null) : qb.where(k, '=', v)
  }
  const r = await qb.executeTakeFirst()
  return Number(r?.s ?? 0)
}
