/**
 * Generic entity service: list/get/save/delete/action for every registry entity.
 * Business rules plug in through hooks registered per entity by the modules (src/main/modules/*).
 */
import type { GetResult, ListParams, ListResult, LookupItem, LookupParams, Row, SaveParams } from '@shared/ipc'
import { ENTITIES, getEntity, lineFields, storedFields, type EntityDef } from '@shared/schema'
import { validateRecord } from '@shared/validate'
import { db } from '../db/manager'
import { E } from './errors'
import { assertCan, type Ctx } from './context'
import { applyFilters, applySearch, displayOf, findById, findWhere, fromDbRow, insertRow, listRows, refLabels, scopedSelect, softDelete, stripSensitive, updateRow, newId, type Q } from './repo'
import { nextNumber } from './series'
import { audit, auditChange } from './audit'
import { submitForApproval } from './approvals'

export interface ActionResult {
  ok?: boolean
  message?: string
  openEntity?: string
  openId?: string
}

export interface Hooks {
  defaults?(q: Q, ctx: Ctx, context: Row): Promise<Row>
  /** Mutate data/lines before validation; compute derived fields. */
  beforeSave?(q: Q, ctx: Ctx, data: Row, lines: Record<string, Row[]>, existing: Row | null): Promise<void>
  afterSave?(q: Q, ctx: Ctx, row: Row, lines: Record<string, Row[]>, existing: Row | null): Promise<void>
  beforeDelete?(q: Q, ctx: Ctx, row: Row): Promise<void>
  actions?: Record<string, (q: Q, ctx: Ctx, row: Row, params: Row) => Promise<ActionResult | void>>
}

const hooks: Record<string, Hooks> = {}

export function registerHooks(entity: string, h: Hooks): void {
  const prev = hooks[entity] ?? {}
  hooks[entity] = { ...prev, ...h, actions: { ...(prev.actions ?? {}), ...(h.actions ?? {}) } }
}

export async function tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  return db().db.transaction().execute(fn)
}

export async function listEntity(ctx: Ctx, p: ListParams): Promise<ListResult> {
  const e = getEntity(p.entity)
  assertCan(ctx, e.module, 'view')
  return listRows(db().db, ctx, p)
}

export async function getEntityRecord(ctx: Ctx, entity: string, id: string, q: Q = db().db): Promise<GetResult> {
  const e = getEntity(entity)
  assertCan(ctx, e.module, 'view')
  const row = await findById(q, ctx, entity, id)
  if (!row) throw E.notFound(e.label[0])
  const labels = (await refLabels(q, ctx, e, [row]))[row.id] ?? {}
  const lines: Record<string, Row[]> = {}
  const lineLabels: Record<string, Record<string, Record<string, string>>> = {}
  for (const lf of lineFields(e)) {
    const ce = getEntity(lf.lines!)
    const sortField = ce.defaultSort?.field ?? (ce.fields.some((f) => f.name === 'seq') ? 'seq' : 'created_at')
    const rows = (await findWhere(q, ctx, ce.name, { [lf.parentKey!]: id }, { field: sortField, dir: ce.defaultSort?.dir ?? 'asc' })).map((r) => stripSensitive(ctx, ce, r))
    lines[lf.name] = rows
    lineLabels[lf.name] = await refLabels(q, ctx, ce, rows)
  }
  delete row.password_hash
  delete row.pin_hash
  return { row: stripSensitive(ctx, e, row), labels, lines, lineLabels }
}

export async function entityDefaults(ctx: Ctx, entity: string, context: Row = {}): Promise<Row> {
  const e = getEntity(entity)
  const out: Row = {}
  for (const f of storedFields(e)) if (f.default !== undefined) out[f.name] = f.default
  for (const f of storedFields(e)) if (f.type === 'date' && f.required && (f.name === 'date' || f.name.endsWith('_date')) && out[f.name] === undefined) out[f.name] = new Date().toISOString().slice(0, 10)
  Object.assign(out, context)
  const h = hooks[entity]
  if (h?.defaults) Object.assign(out, await h.defaults(db().db, ctx, out))
  return out
}

function stripForInput(e: EntityDef, data: Row, existing: Row | null, ctx: Ctx): Row {
  const out: Row = existing ? { ...existing } : {}
  for (const f of storedFields(e)) {
    if (!(f.name in data)) continue
    if (f.readonly && !ctx.system) continue
    if (f.sensitive && !ctx.system && !ctx.permissions.includes('*') && !ctx.permissions.includes('sensitive.view') && existing) continue
    out[f.name] = data[f.name]
  }
  if (data.id) out.id = data.id
  if (data.version !== undefined) out.version = data.version
  return out
}

async function checkUnique(q: Q, ctx: Ctx, e: EntityDef, data: Row, id: string | null): Promise<void> {
  const groups: string[][] = [...storedFields(e).filter((f) => f.unique).map((f) => [f.name]), ...(e.uniqueTogether ?? [])]
  for (const cols of groups) {
    if (cols.some((c) => data[c] === null || data[c] === undefined || data[c] === '')) continue
    let qb = scopedSelect(q, ctx, e.name)
    for (const c of cols) qb = qb.where(c, '=', data[c])
    if (id) qb = qb.where('id', '<>', id)
    const hit = await qb.executeTakeFirst()
    if (hit) {
      const names = cols.map((c) => e.fields.find((f) => f.name === c)?.label[0] ?? c).join(' + ')
      throw E.validation(`${names} must be unique — another ${e.label[0].toLowerCase()} already uses this value.`, { [cols[cols.length - 1]]: 'Already in use' })
    }
  }
}

export async function saveEntityInTx(q: Q, ctx: Ctx, p: SaveParams): Promise<Row> {
  const e = getEntity(p.entity)
  if (e.readOnly && !ctx.system) throw E.forbidden('These records are created by the system.')
  const id: string | null = p.data.id ?? null
  const existing = id ? await findById(q, ctx, e.name, id) : null
  if (id && !existing && !ctx.system) throw E.notFound(e.label[0])
  assertCan(ctx, e.module, existing ? 'edit' : 'create')
  if (existing && e.lockedStatuses?.includes(existing.status) && !ctx.system)
    throw E.locked(`This ${e.label[0].toLowerCase()} is ${String(existing.status).replace(/_/g, ' ')} and can no longer be edited.`)
  const data = stripForInput(e, p.data, existing, ctx)
  const lines: Record<string, Row[]> = {}
  for (const lf of lineFields(e)) lines[lf.name] = (p.lines?.[lf.name] ?? []).map((l) => ({ ...l }))
  const h = hooks[e.name]
  if (h?.beforeSave) await h.beforeSave(q, ctx, data, lines, existing)
  if (e.series && (!data.code || String(data.code).trim() === '')) {
    const dateField = data.date ?? data.booking_date ?? data.agreement_date
    data.code = await nextNumber(q, ctx, e.series, dateField || undefined)
  }
  const errors = validateRecord(e, data)
  if (Object.keys(errors).length) {
    const first = Object.keys(errors)[0]
    const f = e.fields.find((x) => x.name === first)
    throw E.validation(`${f?.label[0] ?? first}: ${errors[first]}`, errors)
  }
  for (const lf of lineFields(e)) {
    const ce = getEntity(lf.lines!)
    lines[lf.name].forEach((l, i) => {
      const le = validateRecord(ce, l)
      delete le[lf.parentKey!]
      const k = Object.keys(le)[0]
      if (k) throw E.validation(`${lf.label[0]} line ${i + 1}: ${ce.fields.find((x) => x.name === k)?.label[0] ?? k} — ${le[k]}`)
    })
  }
  await checkUnique(q, ctx, e, data, existing?.id ?? null)
  let row: Row
  if (existing) row = await updateRow(q, ctx, e.name, existing.id, data, ctx.system ? undefined : p.data.version)
  else row = await insertRow(q, ctx, e.name, data)
  // lines: upsert by id, delete removed
  for (const lf of lineFields(e)) {
    const ce = getEntity(lf.lines!)
    const current = existing ? await findWhere(q, ctx, ce.name, { [lf.parentKey!]: row.id }) : []
    const keep = new Set<string>()
    for (const l of lines[lf.name]) {
      l[lf.parentKey!] = row.id
      if (l.id && current.some((c) => c.id === l.id)) {
        keep.add(l.id)
        await updateRow(q, ctx, ce.name, l.id, l)
      } else {
        const ins = await insertRow(q, ctx, ce.name, { ...l, id: newId() })
        l.id = ins.id
        keep.add(ins.id)
      }
    }
    for (const c of current) if (!keep.has(c.id)) await q.deleteFrom(ce.name).where('id', '=', c.id).execute()
  }
  const fresh = (await findById(q, ctx, e.name, row.id))!
  await auditChange(q, ctx, e.name, existing, fresh)
  if (h?.afterSave) await h.afterSave(q, ctx, fresh, lines, existing)
  return (await findById(q, ctx, e.name, row.id))!
}

export async function saveEntity(ctx: Ctx, p: SaveParams): Promise<{ id: string; row: Row }> {
  const row = await tx((q) => saveEntityInTx(q, ctx, p))
  return { id: row.id, row: stripSensitive(ctx, getEntity(p.entity), row) }
}

/** Entities that reference `entity` by a ref field (for "in use" checks). */
function referrers(entity: string): { entity: string; field: string }[] {
  const out: { entity: string; field: string }[] = []
  for (const e of ENTITIES) {
    if (e.name === 'audit_log' || e.name === 'notifications') continue
    for (const f of storedFields(e)) if (f.type === 'ref' && f.ref === entity && !f.refFrom && !(e.child && f.name === e.parentKey)) out.push({ entity: e.name, field: f.name })
  }
  return out
}

export async function deleteEntities(ctx: Ctx, entity: string, ids: string[]): Promise<number> {
  const e = getEntity(entity)
  assertCan(ctx, e.module, 'delete')
  if (e.noDelete || (e.readOnly && !ctx.system)) throw E.forbidden('These records cannot be deleted.')
  return tx(async (q) => {
    let n = 0
    for (const id of ids) {
      const row = await findById(q, ctx, entity, id)
      if (!row) continue
      if (e.statusField && row.status && !['draft', 'rejected', 'cancelled', 'pending', 'open', 'planned', 'new', 'not_started', 'available'].includes(row.status) && e.lockedStatuses)
        throw E.locked(`${displayOf(e, row)} is ${String(row.status).replace(/_/g, ' ')} and cannot be deleted. Reverse or cancel it instead.`)
      if (row.voucher_id) throw E.locked(`${displayOf(e, row)} has ledger postings. Reverse it instead of deleting.`)
      for (const r of referrers(entity)) {
        const hit = await q.selectFrom(r.entity).select(['id']).where(r.field, '=', id).where('deleted_at', 'is', null).executeTakeFirst()
        if (hit) throw E.rule(`${displayOf(e, row)} is used in ${getEntity(r.entity).plural[0]} and cannot be deleted. Mark it inactive instead.`)
      }
      const h = hooks[entity]
      if (h?.beforeDelete) await h.beforeDelete(q, ctx, row)
      await softDelete(q, ctx, entity, id)
      await audit(q, ctx, 'delete', entity, id, `Deleted ${e.label[0]} ${displayOf(e, row)}`)
      n++
    }
    return n
  })
}

export async function restoreEntities(ctx: Ctx, entity: string, ids: string[]): Promise<number> {
  const e = getEntity(entity)
  assertCan(ctx, e.module, 'delete')
  return tx(async (q) => {
    let n = 0
    for (const id of ids) {
      let qb = q.updateTable(entity).set({ deleted_at: null, updated_at: new Date().toISOString() }).where('id', '=', id)
      if (!e.global) qb = qb.where('company_id', '=', ctx.companyId)
      await qb.execute()
      await audit(q, ctx, 'restore', entity, id, `Restored ${e.label[0]}`)
      n++
    }
    return n
  })
}

export async function lookup(ctx: Ctx, p: LookupParams): Promise<LookupItem[]> {
  const e = getEntity(p.entity)
  const q = db().db
  let qb = scopedSelect(q, ctx, p.entity)
  if (p.ids?.length) qb = qb.where('id', 'in', p.ids)
  else {
    qb = applyFilters(e, qb, p.filters)
    qb = applySearch(e, qb, p.search)
    if (e.fields.some((f) => f.name === 'is_active') && !p.filters?.some((f) => f.field === 'is_active')) qb = qb.where((eb: any) => eb.or([eb('is_active', '=', 1), eb('is_active', 'is', null)]))
    if (e.name === 'accounts') qb = qb.where((eb: any) => eb.or([eb('is_group', '=', 0), eb('is_group', 'is', null)]))
  }
  const sort = e.defaultSort?.field ?? (e.fields.some((f) => f.name === 'code') ? 'code' : e.titleField)
  qb = qb.orderBy(sort, e.defaultSort?.dir ?? 'asc')
  qb = db().paginate(qb, p.ids?.length ? p.ids.length : Math.min(p.limit ?? 50, 500), 0)
  const rows = (await qb.execute()).map((r: Row) => fromDbRow(e, r))
  const subOf = (r: Row): string | undefined => {
    switch (e.name) {
      case 'customers':
      case 'leads':
      case 'vendors':
      case 'contractors':
      case 'landowners':
        return r.mobile ?? undefined
      case 'units':
        return `${r.size_sft ?? ''} sft · floor ${r.floor ?? ''}`
      case 'bookings':
        return r.booking_date
      case 'items':
        return r.uom
      case 'accounts':
        return r.type
      default:
        return r.code && e.titleField !== 'code' ? r.code : undefined
    }
  }
  return rows.map((r: Row) => ({ id: r.id, label: displayOf(e, r), sub: subOf(r), status: r.status }))
}

export async function runAction(ctx: Ctx, entity: string, id: string, action: string, params: Row = {}): Promise<ActionResult & { row?: Row }> {
  const e = getEntity(entity)
  const def = e.actions?.find((a) => a.id === action)
  if (!def) throw E.validation(`Unknown action ${action}`)
  assertCan(ctx, e.module, def.permission ?? 'edit')
  const res = await tx(async (q) => {
    const row = await findById(q, ctx, entity, id)
    if (!row) throw E.notFound(e.label[0])
    if (def.when && row.status !== undefined && !def.when.includes(row.status))
      throw E.rule(`"${def.label[0]}" is not available while the document is ${String(row.status).replace(/_/g, ' ')}.`)
    const h = hooks[entity]
    const fn = h?.actions?.[action]
    if (fn) return (await fn(q, ctx, row, params)) ?? { ok: true }
    if (action === 'submit') {
      const r = await submitForApproval(q, ctx, entity, row)
      return { ok: true, message: r.message }
    }
    if (action === 'cancel') {
      await q.updateTable(entity).set({ status: 'cancelled', updated_at: new Date().toISOString(), updated_by: ctx.userId }).where('id', '=', id).execute()
      await audit(q, ctx, 'cancel', entity, id, `Cancelled ${e.label[0]} ${displayOf(e, row)}`)
      return { ok: true, message: 'Cancelled.' }
    }
    throw E.validation(`Action ${action} is not implemented for ${entity}`)
  })
  const fresh = await findById(db().db, ctx, entity, id)
  return { ...res, ok: res.ok ?? true, row: fresh ? stripSensitive(ctx, e, fresh) : undefined }
}

/** Run a module action from inside another transaction (no permission check; caller is trusted). */
export async function runHookAction(q: Q, ctx: Ctx, entity: string, id: string, action: string, params: Row = {}): Promise<ActionResult | void> {
  const row = await findById(q, ctx, entity, id)
  if (!row) throw E.notFound(getEntity(entity).label[0])
  const fn = hooks[entity]?.actions?.[action]
  if (!fn) throw E.validation(`Action ${action} is not implemented for ${entity}`)
  return fn(q, ctx, row, params)
}
