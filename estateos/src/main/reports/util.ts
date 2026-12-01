import type { ReportColumn, ReportParamDef, ReportResult, Row } from '@shared/ipc'
import { getEntity } from '@shared/schema'
import { todayISO, addMonths } from '@shared/bd'
import type { Q } from '../core/repo'
import type { Ctx } from '../core/context'

export interface ReportDef {
  id: string
  module: string
  group: string
  title: [string, string]
  description?: [string, string]
  params: ReportParamDef[]
  run(q: Q, ctx: Ctx, p: Row): Promise<ReportResult>
}

export const P = {
  from: (def?: string): ReportParamDef => ({ name: 'from', label: ['From', 'হতে'], type: 'date', default: def ?? addMonths(todayISO(), -1).slice(0, 8) + '01', required: true }),
  to: (): ReportParamDef => ({ name: 'to', label: ['To', 'পর্যন্ত'], type: 'date', default: todayISO(), required: true }),
  asOf: (): ReportParamDef => ({ name: 'as_of', label: ['As of', 'তারিখ পর্যন্ত'], type: 'date', default: todayISO(), required: true }),
  project: (required = false): ReportParamDef => ({ name: 'project_id', label: ['Project', 'প্রকল্প'], type: 'ref', ref: 'projects', required }),
  ref: (name: string, ref: string, en: string, bn: string, required = false): ReportParamDef => ({ name, label: [en, bn], type: 'ref', ref, required }),
  enumOf: (name: string, options: string[], en: string, bn: string): ReportParamDef => ({ name, label: [en, bn], type: 'enum', options }),
  month: (): ReportParamDef => ({ name: 'month', label: ['Month (YYYY-MM)', 'মাস'], type: 'text', default: todayISO().slice(0, 7), required: true }),
  int: (name: string, en: string, bn: string, def: number): ReportParamDef => ({ name, label: [en, bn], type: 'int', default: def })
}

export const C = {
  t: (key: string, label: string, width?: number): ReportColumn => ({ key, label, type: 'text', width }),
  d: (key: string, label: string): ReportColumn => ({ key, label, type: 'date', width: 100 }),
  m: (key: string, label: string, total = true): ReportColumn => ({ key, label, type: 'money', total, width: 130 }),
  n: (key: string, label: string, total = false): ReportColumn => ({ key, label, type: 'number', total, width: 100 }),
  i: (key: string, label: string, total = false): ReportColumn => ({ key, label, type: 'int', total, width: 80 }),
  p: (key: string, label: string): ReportColumn => ({ key, label, type: 'percent', width: 80 })
}

/** Base select on an entity table, company scoped and excluding deleted rows. */
export function base(q: Q, ctx: Ctx, table: string, alias?: string): any {
  const a = alias ?? table
  const e = getEntity(table)
  let qb: any = q.selectFrom(alias ? `${table} as ${alias}` : table).where(`${a}.deleted_at`, 'is', null)
  if (!e.global) qb = qb.where(`${a}.company_id`, '=', ctx.companyId)
  return qb
}

export function totals(columns: ReportColumn[], rows: Row[]): Row {
  const t: Row = {}
  for (const c of columns) if (c.total) t[c.key] = rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0)
  return t
}

export function result(title: string, columns: ReportColumn[], rows: Row[], extra: Partial<ReportResult> = {}): ReportResult {
  return { title, columns, rows, totals: columns.some((c) => c.total) ? totals(columns, rows) : undefined, ...extra }
}

export function period(p: Row): string {
  if (p.from && p.to) return `${p.from} to ${p.to}`
  if (p.as_of) return `As of ${p.as_of}`
  if (p.month) return p.month
  return ''
}

export async function nameMap(q: Q, ctx: Ctx, table: string, ids: (string | null | undefined)[], field = 'name'): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean) as string[])]
  const m = new Map<string, string>()
  for (let i = 0; i < uniq.length; i += 500) {
    const rows = (await base(q, ctx, table).select(['id', field]).where('id', 'in', uniq.slice(i, i + 500)).execute()) as Row[]
    for (const r of rows) m.set(r.id, r[field])
  }
  return m
}

export const monthKey = (d: string | null | undefined): string => (d ? d.slice(0, 7) : '')
