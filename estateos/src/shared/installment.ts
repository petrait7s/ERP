/**
 * Installment engine (pure, unit-tested). All amounts are integer paisa.
 */
import { addDays, addMonths, daysBetween, todayISO } from './bd'
import { splitByWeights, splitEven, percentOf, type Paisa } from './money'

export type Frequency = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly'
export type PlanType = 'installment' | 'milestone' | 'full_payment' | 'custom'

export interface ScheduleInput {
  netPrice: Paisa
  bookingDate: string
  bookingMoney: Paisa
  downPayment: Paisa
  downPaymentDate?: string | null
  installmentCount: number
  frequency: Frequency
  firstDueDate?: string | null
  balloonAmount?: Paisa
  /** Charges due at handover, kept out of the installment base (e.g. utility connection). */
  utilityCharge?: Paisa
  handoverDate?: string | null
  planType: PlanType
  milestones?: { id: string; name: string; weight: number; plannedEnd?: string | null; completed?: boolean; completedOn?: string | null }[]
}

export interface ScheduleLine {
  seq: number
  kind: string
  title: string
  due_date: string | null
  amount: Paisa
  milestone_id: string | null
  status: 'due' | 'pending_milestone'
}

const STEP: Record<Frequency, number> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 }

export function generateSchedule(i: ScheduleInput): ScheduleLine[] {
  if (i.netPrice <= 0) throw new Error('Net price must be greater than zero')
  const utility = Math.max(0, i.utilityCharge ?? 0)
  const balloon = Math.max(0, i.balloonAmount ?? 0)
  const booking = Math.max(0, i.bookingMoney)
  const down = Math.max(0, i.downPayment)
  const remainder = i.netPrice - utility - balloon - booking - down
  if (remainder < 0) throw new Error('Booking money + down payment + balloon + utility exceed the net price')
  const handover = i.handoverDate || addMonths(i.bookingDate, Math.max(12, i.installmentCount * STEP[i.frequency] + 1))
  const lines: Omit<ScheduleLine, 'seq'>[] = []
  if (booking > 0) lines.push({ kind: 'booking_money', title: 'Booking money', due_date: i.bookingDate, amount: booking, milestone_id: null, status: 'due' })
  if (down > 0)
    lines.push({ kind: 'down_payment', title: 'Down payment', due_date: i.downPaymentDate || addDays(i.bookingDate, 30), amount: down, milestone_id: null, status: 'due' })

  if (remainder > 0) {
    if (i.planType === 'full_payment') {
      lines.push({ kind: 'installment', title: 'Full payment', due_date: i.firstDueDate || i.downPaymentDate || addDays(i.bookingDate, 30), amount: remainder, milestone_id: null, status: 'due' })
    } else if (i.planType === 'milestone') {
      const ms = (i.milestones ?? []).filter((m) => m.weight > 0)
      if (!ms.length) throw new Error('This project has no milestones with a weight. Add milestones or use an installment plan.')
      const parts = splitByWeights(remainder, ms.map((m) => m.weight))
      ms.forEach((m, k) => {
        const done = !!m.completed
        lines.push({
          kind: 'milestone',
          title: `On completion: ${m.name}`,
          due_date: done ? m.completedOn || i.bookingDate : m.plannedEnd || null,
          amount: parts[k],
          milestone_id: m.id,
          status: done ? 'due' : 'pending_milestone'
        })
      })
    } else {
      const n = Math.max(1, Math.floor(i.installmentCount))
      const parts = splitEven(remainder, n)
      const first = i.firstDueDate || addMonths(i.downPaymentDate || addDays(i.bookingDate, 30), STEP[i.frequency])
      for (let k = 0; k < n; k++) {
        lines.push({
          kind: 'installment',
          title: `Installment ${k + 1} of ${n}`,
          due_date: addMonths(first, k * STEP[i.frequency]),
          amount: parts[k],
          milestone_id: null,
          status: 'due'
        })
      }
    }
  }
  if (balloon > 0) lines.push({ kind: 'balloon', title: 'Payment at handover', due_date: handover, amount: balloon, milestone_id: null, status: 'due' })
  if (utility > 0) lines.push({ kind: 'utility', title: 'Utility & connection charges', due_date: handover, amount: utility, milestone_id: null, status: 'due' })
  const out = lines.map((l, k) => ({ ...l, seq: k + 1 }))
  const total = out.reduce((s, l) => s + l.amount, 0)
  if (total !== i.netPrice) throw new Error(`Schedule total ${total} does not equal net price ${i.netPrice}`)
  return out
}

export interface DueLine {
  id: string
  seq: number
  due_date: string | null
  amount: Paisa
  paid: Paisa
  waived: Paisa
  kind?: string
  status?: string
}

export const outstanding = (l: DueLine): Paisa => Math.max(0, l.amount - l.paid - l.waived)

/** Sort for allocation: dated lines oldest first, then undated (future milestones), by sequence. */
export function allocationOrder(lines: DueLine[]): DueLine[] {
  return [...lines].sort((a, b) => {
    if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1
    if (a.due_date && !b.due_date) return -1
    if (!a.due_date && b.due_date) return 1
    return a.seq - b.seq
  })
}

/** Allocate a receipt to dues, oldest first. Returns allocations and the unallocated (advance) remainder. */
export function allocateReceipt(amount: Paisa, lines: DueLine[]): { allocations: { id: string; amount: Paisa }[]; unallocated: Paisa } {
  let left = amount
  const allocations: { id: string; amount: Paisa }[] = []
  for (const l of allocationOrder(lines)) {
    if (left <= 0) break
    const o = outstanding(l)
    if (o <= 0) continue
    const a = Math.min(o, left)
    allocations.push({ id: l.id, amount: a })
    left -= a
  }
  return { allocations, unallocated: left }
}

export function lineStatus(l: DueLine): 'due' | 'partial' | 'paid' | 'waived' | 'pending_milestone' {
  if (l.status === 'pending_milestone' && l.paid === 0) return 'pending_milestone'
  const o = outstanding(l)
  if (o === 0) return l.waived > 0 && l.paid === 0 ? 'waived' : 'paid'
  if (l.paid > 0) return 'partial'
  return l.status === 'pending_milestone' ? 'pending_milestone' : 'due'
}

/**
 * Late fee: outstanding × rate% per started month after the grace period. Returns the total fee that should have been
 * charged up to `asOf`; the caller subtracts what was already charged.
 */
export function lateFeeFor(l: DueLine, ratePctPerMonth: number, graceDays: number, asOf = todayISO()): Paisa {
  if (!l.due_date || l.status === 'pending_milestone') return 0
  const o = outstanding(l)
  if (o <= 0 || ratePctPerMonth <= 0) return 0
  const late = daysBetween(l.due_date, asOf) - graceDays
  if (late <= 0) return 0
  const months = Math.ceil(late / 30)
  return percentOf(o, ratePctPerMonth * months)
}

export type AgeBucket = 'current' | 'd0_30' | 'd31_60' | 'd61_90' | 'd90p'

export function ageBucket(dueDate: string | null, asOf = todayISO()): AgeBucket {
  if (!dueDate) return 'current'
  const d = daysBetween(dueDate, asOf)
  if (d <= 0) return 'current'
  if (d <= 30) return 'd0_30'
  if (d <= 60) return 'd31_60'
  if (d <= 90) return 'd61_90'
  return 'd90p'
}

/** Cancellation refund: total paid minus deduction %, never negative. */
export function cancellationRefund(totalPaid: Paisa, deductionPct: number): { deduction: Paisa; refund: Paisa } {
  const deduction = Math.min(totalPaid, percentOf(totalPaid, deductionPct))
  return { deduction, refund: totalPaid - deduction }
}

/** Registration cost: deed value × each percentage + other costs. */
export function registrationCost(deedValue: Paisa, pcts: { stamp: number; registration: number; local: number; gain: number; vat: number }, other: Paisa = 0) {
  const parts = {
    stamp: percentOf(deedValue, pcts.stamp),
    registration: percentOf(deedValue, pcts.registration),
    local: percentOf(deedValue, pcts.local),
    gain: percentOf(deedValue, pcts.gain),
    vat: percentOf(deedValue, pcts.vat)
  }
  const total = parts.stamp + parts.registration + parts.local + parts.gain + parts.vat + other
  return { ...parts, other, total }
}
