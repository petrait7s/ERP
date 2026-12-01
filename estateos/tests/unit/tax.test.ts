import { describe, it, expect } from 'vitest'
import { computeBill, computeRaBill, unitPrice, absenceDeduction, monthlyDepreciation } from '@shared/tax'
import { validateRecord } from '@shared/validate'
import { getEntity, ENTITIES } from '@shared/schema'

describe('tax & pricing', () => {
  it('computes purchase bill VAT, VDS and AIT', () => {
    const b = computeBill([{ qty: 1000, rate: 540_00, vat_pct: 0 }, { qty: 2, rate: 95000_00, vat_pct: 5 }], 7.5, 5)
    expect(b.subtotal).toBe(540000_00 + 190000_00)
    expect(b.vat).toBe(9500_00)
    expect(b.total).toBe(739500_00)
    expect(b.vds).toBe(55462_50)
    expect(b.ait).toBe(36500_00)
    expect(b.payable).toBe(b.total - b.vds - b.ait)
  })
  it('computes running bill deductions', () => {
    const r = computeRaBill({ gross: 1_000_000_00, retentionPct: 5, vatPct: 7.5, aitPct: 5, advanceRecovery: 50_000_00 })
    expect(r).toMatchObject({ retention: 50_000_00, vat: 75_000_00, ait: 50_000_00, net: 775_000_00 })
  })
  it('prices units from per-sft components', () => {
    const p = unitPrice({ size_sft: 1250, base_rate: 9500_00, floor_premium: 400_00, view_premium: 200_00, corner_premium: 250_00, is_corner: true, parking_charge: 800000_00, utility_charge: 350000_00 })
    expect(p.effectiveRate).toBe(10350_00)
    expect(p.total).toBe(1250 * 10350_00 + 800000_00 + 350000_00)
  })
  it('payroll and depreciation helpers', () => {
    expect(absenceDeduction(26000_00, 26, 2)).toBe(2000_00)
    expect(monthlyDepreciation({ cost: 1200000_00, salvage: 0, useful_life_years: 5 })).toBe(20000_00)
    expect(monthlyDepreciation({ cost: 100, salvage: 0, useful_life_years: 5, accumulated_dep: 100 })).toBe(0)
  })
})

describe('registry & validation', () => {
  it('has a consistent entity registry', () => {
    const names = new Set(ENTITIES.map((e) => e.name))
    for (const e of ENTITIES) {
      for (const f of e.fields) {
        if (f.type === 'ref' && !f.refFrom) expect(names.has(f.ref!), `${e.name}.${f.name} → ${f.ref}`).toBe(true)
        if (f.type === 'lines') expect(names.has(f.lines!), `${e.name}.${f.name}`).toBe(true)
      }
      expect(e.fields.some((f) => f.name === e.titleField) || e.titleField === 'id', `${e.name} title`).toBe(true)
    }
    expect(ENTITIES.length).toBeGreaterThan(80)
  })
  it('validates customer records', () => {
    const errs = validateRecord(getEntity('customers'), { name: 'A', mobile: '123', nid: '12' })
    expect(errs.mobile).toBeTruthy()
    expect(errs.nid).toBeTruthy()
    expect(Object.keys(validateRecord(getEntity('customers'), { name: 'Karim', mobile: '01711223344', nid: '1234567890' }))).toHaveLength(0)
  })
})
