/** Document number series, e.g. BK-2526-00042 (prefix-fiscalYear-sequence). Increment happens inside the caller's transaction. */
import { sql } from 'kysely'
import { fiscalYearLabel, todayISO } from '@shared/bd'
import { findOne, insertRow, type Q } from './repo'
import type { Ctx } from './context'

export const SERIES_PREFIX: Record<string, string> = {
  projects: 'PRJ', landowners: 'LO', landowner_agreements: 'LOA', landowner_payments: 'LOP', leads: 'LD', customers: 'CUS',
  bookings: 'BK', receipts: 'MR', cancellations: 'CN', transfers: 'TR', vendors: 'VEN', items: 'ITM', requisitions: 'PR',
  quotations: 'CS', purchase_orders: 'PO', grns: 'GRN', purchase_bills: 'PB', vendor_payments: 'VP', purchase_returns: 'PRT',
  material_issues: 'MI', stock_transfers: 'ST', stock_adjustments: 'SA', stock_counts: 'SC', contractors: 'CON', work_orders: 'WO',
  ra_bills: 'RA', contractor_payments: 'CP', workers: 'WK', labor_payments: 'LP', dprs: 'DPR', equipment: 'EQ', vouchers: 'JV',
  loans: 'LN', fixed_assets: 'FA', inter_project_transfers: 'IPT', employees: 'EMP'
}

const NO_YEAR = new Set(['projects', 'landowners', 'customers', 'vendors', 'items', 'contractors', 'workers', 'equipment', 'employees', 'fixed_assets', 'leads'])

export async function nextNumber(q: Q, ctx: Ctx, series: string, date = todayISO()): Promise<string> {
  let s = await findOne(q, ctx, 'number_series', { series })
  if (!s) {
    s = await insertRow(q, ctx, 'number_series', {
      series,
      prefix: SERIES_PREFIX[series] ?? series.slice(0, 3).toUpperCase(),
      next_number: 1,
      padding: NO_YEAR.has(series) ? 4 : 5,
      include_year: !NO_YEAR.has(series)
    })
  }
  const n = Number(s.next_number || 1)
  await q
    .updateTable('number_series')
    .set({ next_number: sql`next_number + 1`, updated_at: new Date().toISOString() })
    .where('id', '=', s.id)
    .execute()
  const seq = String(n).padStart(Number(s.padding || 5), '0')
  const fy = fiscalYearLabel(date).replace('-', '')
  return s.include_year ? `${s.prefix}-${fy.slice(2)}-${seq}` : `${s.prefix}-${seq}`
}
