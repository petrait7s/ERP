/** Report registry: analytic reports plus an automatic register (listing) report for every business entity. */
import type { ReportDefInfo, ReportResult, Row, ReportColumn } from '@shared/ipc'
import { ENTITIES, getEntity, storedFields, type EntityDef } from '@shared/schema'
import { E } from '../core/errors'
import { assertCan, type Ctx } from '../core/context'
import { db } from '../db/manager'
import { listRows } from '../core/repo'
import { financialReports } from './financial'
import { salesReports, opsReports } from './operations'
import { P, type ReportDef } from './util'

const SKIP = new Set(['settings', 'audit_log', 'notifications', 'report_presets', 'saved_views', 'receipt_allocations', 'number_series', 'print_templates', 'approval_requests', 'companies', 'roles', 'users', 'fiscal_periods', 'documents', 'bank_statement_lines', 'reminders'])

function colType(t: string): ReportColumn['type'] {
  switch (t) {
    case 'money':
      return 'money'
    case 'date':
      return 'date'
    case 'number':
      return 'number'
    case 'percent':
      return 'percent'
    case 'int':
      return 'int'
    default:
      return 'text'
  }
}

function registerFor(e: EntityDef): ReportDef {
  const hasDate = e.fields.find((f) => f.type === 'date' && (f.name === 'date' || f.list))
  const hasProject = e.fields.some((f) => f.name === 'project_id')
  const hasStatus = e.fields.find((f) => f.name === 'status' && f.type === 'enum')
  const params = [
    ...(hasDate ? [P.from('2000-01-01'), P.to()] : []),
    ...(hasProject ? [P.project()] : []),
    ...(hasStatus ? [P.enumOf('status', [...(hasStatus.options ?? [])], 'Status', 'অবস্থা')] : [])
  ]
  return {
    id: `register_${e.name}`,
    module: e.module,
    group: 'Registers',
    title: [`${e.plural[0]} register`, `${e.plural[1]} রেজিস্টার`],
    params,
    async run(q, ctx, p) {
      const filters: any[] = []
      if (hasDate && p.from) filters.push({ field: hasDate.name, op: 'gte', value: p.from })
      if (hasDate && p.to) filters.push({ field: hasDate.name, op: 'lte', value: p.to })
      if (hasProject && p.project_id) filters.push({ field: 'project_id', op: 'eq', value: p.project_id })
      if (hasStatus && p.status) filters.push({ field: 'status', op: 'eq', value: p.status })
      const res = await listRows(q, ctx, { entity: e.name, filters, limit: 50000, sort: hasDate ? [{ field: hasDate.name, dir: 'asc' }] : undefined })
      const cols = storedFields(e).filter((f) => f.list && f.type !== 'json' && f.type !== 'image')
      const rows = res.rows.map((r) => {
        const o: Row = { id: r.id }
        for (const f of cols) o[f.name] = f.type === 'ref' ? res.labels[r.id]?.[f.name] ?? '' : f.type === 'bool' ? (r[f.name] ? 'Yes' : 'No') : r[f.name]
        return o
      })
      const columns: ReportColumn[] = cols.map((f) => ({ key: f.name, label: f.label[0], type: colType(f.type), total: f.type === 'money' && !f.name.includes('rate'), width: f.type === 'text' ? 160 : undefined }))
      const totals: Row = {}
      for (const c of columns) if (c.total) totals[c.key] = rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0)
      return { title: `${e.plural[0]} register`, subtitle: p.from ? `${p.from} to ${p.to}` : undefined, columns, rows, totals: Object.keys(totals).length ? totals : undefined, drill: { entity: e.name, idField: 'id' } }
    }
  }
}

const REPORTS: ReportDef[] = [...financialReports, ...salesReports, ...opsReports, ...ENTITIES.filter((e) => !e.child && !SKIP.has(e.name)).map(registerFor)]
const BY_ID = new Map(REPORTS.map((r) => [r.id, r]))

export function listReports(ctx: Ctx): ReportDefInfo[] {
  return REPORTS.filter((r) => ctx.system || ctx.permissions.includes('*') || ctx.permissions.some((p) => p === `${r.module}.view` || p === `${r.module}.*`)).map((r) => ({ id: r.id, module: r.module, group: r.group, title: r.title, description: r.description, params: r.params }))
}

export async function runReport(ctx: Ctx, id: string, params: Row): Promise<ReportResult> {
  const r = BY_ID.get(id)
  if (!r) throw E.notFound('Report')
  assertCan(ctx, r.module, 'view')
  const p: Row = {}
  for (const d of r.params) p[d.name] = params[d.name] ?? d.default ?? null
  for (const d of r.params) if (d.required && (p[d.name] === null || p[d.name] === '')) throw E.validation(`${d.label[0]} is required.`)
  const res = await r.run(db().db, ctx, p)
  return res
}

export function reportCount(): number {
  return REPORTS.length
}

export function reportTitle(id: string): string {
  return BY_ID.get(id)?.title[0] ?? id
}

void getEntity
