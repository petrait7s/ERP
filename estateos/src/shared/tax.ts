/** VAT / VDS / AIT / retention calculations (integer paisa). */
import { mulQty, percentOf, type Paisa } from './money'

export interface BillLineInput {
  qty: number
  rate: Paisa
  vat_pct?: number | null
}

export function lineAmount(l: BillLineInput): Paisa {
  return mulQty(Number(l.qty) || 0, Number(l.rate) || 0)
}

export function computeBill(lines: BillLineInput[], vdsPct = 0, aitPct = 0, discount: Paisa = 0) {
  let subtotal = 0
  let vat = 0
  for (const l of lines) {
    const a = lineAmount(l)
    subtotal += a
    vat += percentOf(a, Number(l.vat_pct) || 0)
  }
  const total = subtotal + vat - discount
  // VDS is deducted on the VAT-inclusive value per Mushak rules; AIT on the value excluding VAT.
  const vds = percentOf(total, vdsPct)
  const ait = percentOf(subtotal - discount, aitPct)
  return { subtotal, vat, discount, total, vds, ait, payable: total - vds - ait }
}

export interface RaInput {
  gross: Paisa
  retentionPct: number
  vatPct: number
  aitPct: number
  advanceRecovery?: Paisa
  otherDeduction?: Paisa
}

export function computeRaBill(i: RaInput) {
  const retention = percentOf(i.gross, i.retentionPct)
  const vat = percentOf(i.gross, i.vatPct)
  const ait = percentOf(i.gross, i.aitPct)
  const adv = Math.max(0, i.advanceRecovery ?? 0)
  const other = Math.max(0, i.otherDeduction ?? 0)
  const net = i.gross - retention - vat - ait - adv - other
  return { retention, vat, ait, advanceRecovery: adv, otherDeduction: other, net }
}

/** Unit price from area and per-sft components. */
export function unitPrice(u: {
  size_sft: number
  base_rate: Paisa
  floor_premium?: Paisa | null
  view_premium?: Paisa | null
  corner_premium?: Paisa | null
  is_corner?: boolean | null
  parking_charge?: Paisa | null
  utility_charge?: Paisa | null
  other_charge?: Paisa | null
}) {
  const rate = (u.base_rate || 0) + (u.floor_premium || 0) + (u.view_premium || 0) + (u.is_corner ? u.corner_premium || 0 : 0)
  const area = mulQty(Number(u.size_sft) || 0, rate)
  const total = area + (u.parking_charge || 0) + (u.utility_charge || 0) + (u.other_charge || 0)
  return { effectiveRate: rate, areaPrice: area, total }
}

/** Monthly salary deduction for absence: gross / working days × absent days. */
export function absenceDeduction(gross: Paisa, workingDays: number, absentDays: number): Paisa {
  if (workingDays <= 0 || absentDays <= 0) return 0
  return Math.round((gross * absentDays) / workingDays)
}

/** Straight-line monthly depreciation, or reducing balance on book value. */
export function monthlyDepreciation(a: { cost: Paisa; salvage?: Paisa | null; useful_life_years?: number | null; method?: string | null; rate_pct?: number | null; accumulated_dep?: Paisa | null }): Paisa {
  const acc = a.accumulated_dep || 0
  const depreciable = a.cost - (a.salvage || 0)
  if (acc >= depreciable) return 0
  let m: number
  if (a.method === 'reducing_balance') m = percentOf(a.cost - acc, (a.rate_pct || 20) / 12)
  else m = Math.round(depreciable / Math.max(1, (a.useful_life_years || 5) * 12))
  return Math.min(m, depreciable - acc)
}
