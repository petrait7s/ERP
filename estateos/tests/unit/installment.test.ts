import { describe, it, expect } from 'vitest'
import { generateSchedule, allocateReceipt, lateFeeFor, lineStatus, ageBucket, cancellationRefund, registrationCost, type DueLine } from '@shared/installment'

describe('installment engine', () => {
  const base = { netPrice: 1_000_000_00, bookingDate: '2026-01-10', bookingMoney: 100_000_00, downPayment: 200_000_00, downPaymentDate: '2026-02-10', installmentCount: 36, frequency: 'monthly' as const, planType: 'installment' as const }
  it('generates a monthly schedule that sums exactly to the net price', () => {
    const s = generateSchedule({ ...base, utilityCharge: 3_500_00, handoverDate: '2029-06-30' })
    expect(s.reduce((a, l) => a + l.amount, 0)).toBe(base.netPrice)
    expect(s[0]).toMatchObject({ kind: 'booking_money', due_date: '2026-01-10' })
    expect(s[1]).toMatchObject({ kind: 'down_payment', due_date: '2026-02-10' })
    expect(s.filter((l) => l.kind === 'installment')).toHaveLength(36)
    expect(s[2].due_date).toBe('2026-03-10')
    expect(s[s.length - 1]).toMatchObject({ kind: 'utility', due_date: '2029-06-30' })
  })
  it('supports quarterly, balloon and full payment plans', () => {
    const q = generateSchedule({ ...base, frequency: 'quarterly', installmentCount: 8, balloonAmount: 100_000_00, handoverDate: '2028-12-31' })
    expect(q.reduce((a, l) => a + l.amount, 0)).toBe(base.netPrice)
    expect(q.find((l) => l.kind === 'balloon')?.amount).toBe(100_000_00)
    expect(q[3].due_date).toBe('2026-08-10')
    const f = generateSchedule({ ...base, planType: 'full_payment', downPayment: 0 })
    expect(f).toHaveLength(2)
  })
  it('creates milestone-linked demands', () => {
    const s = generateSchedule({ ...base, planType: 'milestone', milestones: [{ id: 'a', name: 'Piling', weight: 20, completed: true, completedOn: '2026-03-01' }, { id: 'b', name: 'Roof', weight: 80, plannedEnd: '2027-06-30' }] })
    const ms = s.filter((l) => l.kind === 'milestone')
    expect(ms[0]).toMatchObject({ status: 'due', due_date: '2026-03-01', amount: 140_000_00 })
    expect(ms[1]).toMatchObject({ status: 'pending_milestone', amount: 560_000_00 })
  })
  it('rejects plans larger than the price', () => {
    expect(() => generateSchedule({ ...base, bookingMoney: base.netPrice })).toThrow()
  })
  it('allocates receipts to the oldest dues first', () => {
    const lines: DueLine[] = [
      { id: 'c', seq: 3, due_date: '2026-03-10', amount: 300, paid: 0, waived: 0 },
      { id: 'a', seq: 1, due_date: '2026-01-10', amount: 100, paid: 100, waived: 0 },
      { id: 'b', seq: 2, due_date: '2026-02-10', amount: 200, paid: 50, waived: 0 },
      { id: 'm', seq: 4, due_date: null, amount: 500, paid: 0, waived: 0, status: 'pending_milestone' }
    ]
    const r = allocateReceipt(400, lines)
    expect(r.allocations).toEqual([{ id: 'b', amount: 150 }, { id: 'c', amount: 250 }])
    expect(r.unallocated).toBe(0)
    expect(allocateReceipt(2000, lines).unallocated).toBe(2000 - 150 - 300 - 500)
  })
  it('computes status, late fees, ageing and refunds', () => {
    expect(lineStatus({ id: 'x', seq: 1, due_date: '2026-01-01', amount: 100, paid: 100, waived: 0 })).toBe('paid')
    expect(lineStatus({ id: 'x', seq: 1, due_date: '2026-01-01', amount: 100, paid: 10, waived: 0 })).toBe('partial')
    const l: DueLine = { id: 'x', seq: 1, due_date: '2026-01-01', amount: 100_000_00, paid: 0, waived: 0 }
    expect(lateFeeFor(l, 2, 7, '2026-01-05')).toBe(0)
    expect(lateFeeFor(l, 2, 7, '2026-01-20')).toBe(2_000_00)
    expect(lateFeeFor(l, 2, 7, '2026-03-01')).toBe(4_000_00)
    expect(ageBucket('2026-01-01', '2026-01-15')).toBe('d0_30')
    expect(ageBucket('2026-01-01', '2026-05-15')).toBe('d90p')
    expect(cancellationRefund(500_000_00, 10)).toEqual({ deduction: 50_000_00, refund: 450_000_00 })
    expect(registrationCost(1_000_000_00, { stamp: 1.5, registration: 1, local: 3, gain: 4, vat: 2 }).total).toBe(115_000_00)
  })
})
