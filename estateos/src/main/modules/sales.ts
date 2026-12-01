/** Sales & CRM: units, pricing, leads, bookings, installment schedules, collections, cancellations, transfers, registration, handover. */
import type { Row } from '@shared/ipc'
import { addDays, normalizeBdMobile, todayISO } from '@shared/bd'
import { mulQty, percentOf, formatMoney } from '@shared/money'
import { unitPrice } from '@shared/tax'
import { allocateReceipt, cancellationRefund, generateSchedule, lateFeeFor, lineStatus, registrationCost, type DueLine, type Frequency, type PlanType } from '@shared/installment'
import { E } from '../core/errors'
import { findById, findOne, findWhere, insertRow, mustFind, patchRow, hardDeleteWhere, type Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { registerHooks } from '../core/entity-service'
import { nextNumber } from '../core/series'
import { getSettings } from '../core/settings'
import { audit } from '../core/audit'
import { notify } from '../core/notify'
import { postVoucher, reverseVoucher, receiptDebitAccount, bankLedger, accountId } from './ledger'
import { registerChequeReceived } from './cheques'

const FEE_ACCOUNT: Record<string, string> = { late_fee: 'late_fee_income', transfer_fee: 'fee_income', registration: 'registration_collected' }

export async function computeUnit(d: Row): Promise<void> {
  const p = unitPrice({
    size_sft: Number(d.size_sft) || 0,
    base_rate: Number(d.base_rate) || 0,
    floor_premium: d.floor_premium,
    view_premium: d.view_premium,
    corner_premium: d.corner_premium,
    is_corner: d.is_corner,
    parking_charge: d.parking_charge,
    utility_charge: d.utility_charge,
    other_charge: d.other_charge
  })
  d.effective_rate = p.effectiveRate
  d.total_price = p.total
}

/** Refresh paid/due totals on a booking and auto-complete when fully paid. */
export async function recomputeBooking(q: Q, ctx: Ctx, bookingId: string): Promise<Row> {
  const b = await mustFind(q, ctx, 'bookings', bookingId)
  const lines = await findWhere(q, ctx, 'installments', { booking_id: bookingId })
  const total = lines.reduce((s, l) => s + Number(l.amount), 0)
  const paid = lines.reduce((s, l) => s + Number(l.paid || 0), 0)
  const waived = lines.reduce((s, l) => s + Number(l.waived || 0), 0)
  const due = Math.max(0, total - paid - waived)
  const patch: Row = { paid_total: paid, due_total: due }
  if (b.status === 'active' && lines.length && due === 0) {
    patch.status = 'completed'
    await patchRow(q, ctx, 'units', b.unit_id, { status: 'sold' })
  } else if (b.status === 'completed' && due > 0) {
    patch.status = 'active'
    await patchRow(q, ctx, 'units', b.unit_id, { status: 'booked' })
  }
  await patchRow(q, ctx, 'bookings', bookingId, patch)
  return { ...b, ...patch }
}

async function projectMilestones(q: Q, ctx: Ctx, projectId: string) {
  const ms = await findWhere(q, ctx, 'milestones', { project_id: projectId, triggers_demand: true }, { field: 'sequence' })
  return ms.map((m) => ({ id: m.id, name: m.name, weight: Number(m.weight_pct) || 1, plannedEnd: m.planned_end, completed: m.status === 'completed', completedOn: m.actual_end }))
}

export async function buildSchedule(q: Q, ctx: Ctx, b: Row) {
  const project = await findById(q, ctx, 'projects', b.project_id)
  return generateSchedule({
    netPrice: Number(b.net_price),
    bookingDate: b.booking_date,
    bookingMoney: Number(b.booking_money) || 0,
    downPayment: Number(b.down_payment) || 0,
    downPaymentDate: b.down_payment_date,
    installmentCount: Number(b.installment_count) || 1,
    frequency: (b.frequency || 'monthly') as Frequency,
    firstDueDate: b.first_due_date,
    balloonAmount: Number(b.balloon_amount) || 0,
    utilityCharge: Number(b.utility_charge) || 0,
    handoverDate: project?.handover_date,
    planType: (b.plan_type || 'installment') as PlanType,
    milestones: b.plan_type === 'milestone' ? await projectMilestones(q, ctx, b.project_id) : undefined
  })
}

function computeBookingPrice(d: Row): void {
  d.net_price = (Number(d.unit_price) || 0) + (Number(d.parking_charge) || 0) + (Number(d.utility_charge) || 0) + (Number(d.other_charge) || 0) - (Number(d.discount) || 0)
}

/** Advance from customer held for a booking (receipts minus amounts that went to fee income). */
export async function advanceForBooking(q: Q, ctx: Ctx, bookingId: string): Promise<number> {
  const receipts = await findWhere(q, ctx, 'receipts', { booking_id: bookingId, status: 'posted' })
  let total = receipts.reduce((s, r) => s + Number(r.amount), 0)
  if (!receipts.length) return 0
  const allocs = await findWhere(q, ctx, 'receipt_allocations', { receipt_id: receipts.map((r) => r.id) })
  const inst = new Map((await findWhere(q, ctx, 'installments', { booking_id: bookingId })).map((i) => [i.id, i]))
  for (const a of allocs) if (FEE_ACCOUNT[inst.get(a.installment_id)?.kind]) total -= Number(a.amount)
  return total
}

async function activateBooking(q: Q, ctx: Ctx, b: Row): Promise<void> {
  const unit = await mustFind(q, ctx, 'units', b.unit_id)
  if (!['available', 'hold'].includes(unit.status) && unit.customer_id !== b.customer_id)
    throw E.rule(`Unit ${unit.code} is ${unit.status} and cannot be sold.`)
  const s = await getSettings(q, ctx, ['sales.discountApprovalPct'])
  const discPct = Number(b.unit_price) > 0 ? (Number(b.discount || 0) * 100) / Number(b.unit_price) : 0
  if (discPct > Number(s['sales.discountApprovalPct'] ?? 100) && b.status !== 'approved' && !ctx.system && !ctx.permissions.includes('*'))
    throw E.rule(`Discount of ${discPct.toFixed(1)}% is above the ${s['sales.discountApprovalPct']}% limit. Submit the booking for approval first.`)
  const lines = await buildSchedule(q, ctx, b)
  await hardDeleteWhere(q, ctx, 'installments', { booking_id: b.id })
  for (const l of lines) await insertRow(q, ctx, 'installments', { ...l, booking_id: b.id, paid: 0, waived: 0, late_fee_charged: 0 })
  await patchRow(q, ctx, 'units', unit.id, { status: 'booked', customer_id: b.customer_id, hold_until: null, hold_for: null })
  await patchRow(q, ctx, 'bookings', b.id, { status: 'active', agreement_date: b.agreement_date ?? b.booking_date, allotment_date: b.allotment_date ?? b.booking_date })
  const lead = await findOne(q, ctx, 'leads', { customer_id: b.customer_id })
  if (lead) await patchRow(q, ctx, 'leads', lead.id, { stage: 'booked' })
  await recomputeBooking(q, ctx, b.id)
  // Apply any advance receipts already taken against this booking
  const advances = await findWhere(q, ctx, 'receipts', { booking_id: b.id, status: 'posted' })
  for (const r of advances) await allocateExisting(q, ctx, r)
  await audit(q, ctx, 'activate', 'bookings', b.id, `Sale confirmed: ${b.code} · unit ${unit.code} · ${formatMoney(Number(b.net_price))}`)
}

async function allocateExisting(q: Q, ctx: Ctx, r: Row): Promise<void> {
  const already = (await findWhere(q, ctx, 'receipt_allocations', { receipt_id: r.id })).reduce((s, a) => s + Number(a.amount), 0)
  const free = Number(r.amount) - already
  if (free <= 0 || !r.booking_id) return
  const lines = await findWhere(q, ctx, 'installments', { booking_id: r.booking_id })
  const { allocations } = allocateReceipt(free, lines as DueLine[])
  for (const a of allocations) {
    const l = lines.find((x) => x.id === a.id)!
    const paid = Number(l.paid || 0) + a.amount
    await patchRow(q, ctx, 'installments', l.id, { paid, status: lineStatus({ ...(l as DueLine), paid }) })
    await insertRow(q, ctx, 'receipt_allocations', { receipt_id: r.id, installment_id: l.id, amount: a.amount })
  }
  await patchRow(q, ctx, 'receipts', r.id, { allocated: already + allocations.reduce((s, a) => s + a.amount, 0) })
}

async function undoAllocations(q: Q, ctx: Ctx, receipt: Row): Promise<void> {
  const allocs = await findWhere(q, ctx, 'receipt_allocations', { receipt_id: receipt.id })
  for (const a of allocs) {
    const l = await findById(q, ctx, 'installments', a.installment_id)
    if (l) {
      const paid = Math.max(0, Number(l.paid || 0) - Number(a.amount))
      await patchRow(q, ctx, 'installments', l.id, { paid, status: lineStatus({ ...(l as DueLine), paid }) })
    }
  }
  await hardDeleteWhere(q, ctx, 'receipt_allocations', { receipt_id: receipt.id })
  await patchRow(q, ctx, 'receipts', receipt.id, { allocated: 0 })
  if (receipt.booking_id) await recomputeBooking(q, ctx, receipt.booking_id)
}

/** Proportional WIP → cost of sales for one unit (by area among units not yet handed over). */
async function wipShareForUnit(q: Q, ctx: Ctx, projectId: string, unitSft: number) {
  const units = await findWhere(q, ctx, 'units', { project_id: projectId })
  const handed = new Set((await findWhere(q, ctx, 'bookings', { project_id: projectId, status: 'handed_over' })).map((b) => b.unit_id))
  const remainingSft = units.filter((u) => !handed.has(u.id) && u.status !== 'landowner').reduce((s, u) => s + Number(u.size_sft || 0), 0)
  if (remainingSft <= 0) return []
  const keys = ['wip_material', 'wip_contract', 'wip_labor', 'wip_land', 'wip_overhead']
  const out: { account_id: string; amount: number }[] = []
  for (const k of keys) {
    const acc = await accountId(q, ctx, k)
    const r = (await q.selectFrom('voucher_lines').select((eb: any) => [eb.fn.sum('debit').as('d'), eb.fn.sum('credit').as('c')]).where('company_id', '=', ctx.companyId).where('deleted_at', 'is', null).where('account_id', '=', acc).where('project_id', '=', projectId).executeTakeFirst()) as Row
    const bal = Number(r?.d ?? 0) - Number(r?.c ?? 0)
    if (bal <= 0) continue
    const share = Math.round((bal * unitSft) / remainingSft)
    if (share > 0) out.push({ account_id: acc, amount: share })
  }
  return out
}

export function registerSales(): void {
  registerHooks('units', {
    async defaults(q, ctx, c) {
      if (c.building_id) {
        const b = await findById(q, ctx, 'buildings', c.building_id)
        if (b) return { project_id: b.project_id }
      }
      return {}
    },
    async beforeSave(_q, _ctx, d) {
      await computeUnit(d)
    },
    actions: {
      async hold(q, ctx, row, p) {
        const s = await getSettings(q, ctx, ['sales.holdDays'])
        await patchRow(q, ctx, 'units', row.id, { status: 'hold', hold_until: p.until ?? addDays(todayISO(), Number(s['sales.holdDays'] ?? 7)), hold_for: p.for ?? ctx.userName })
        return { message: 'Unit held.' }
      },
      async release(q, ctx, row) {
        await patchRow(q, ctx, 'units', row.id, { status: 'available', hold_until: null, hold_for: null })
        return { message: 'Unit released.' }
      }
    }
  })

  registerHooks('price_revisions', {
    actions: {
      async apply(q, ctx, row) {
        let units = await findWhere(q, ctx, 'units', { project_id: row.project_id, status: ['available', 'hold'] })
        if (row.building_id) units = units.filter((u) => u.building_id === row.building_id)
        if (row.unit_type && row.unit_type !== 'all') units = units.filter((u) => u.type === row.unit_type)
        const snapshot: Row[] = []
        for (const u of units) {
          const old = Number(u.base_rate || 0)
          let nr = old
          if (row.method === 'set_rate') nr = Number(row.rate_value || 0)
          else if (row.method === 'increase_amount') nr = old + Number(row.rate_value || 0)
          else nr = old + percentOf(old, Number(row.percent_value || 0))
          const d: Row = { ...u, base_rate: nr }
          await computeUnit(d)
          await patchRow(q, ctx, 'units', u.id, { base_rate: nr, effective_rate: d.effective_rate, total_price: d.total_price })
          snapshot.push({ unit_id: u.id, code: u.code, old, new: nr })
        }
        await patchRow(q, ctx, 'price_revisions', row.id, { status: 'applied', units_affected: units.length, snapshot })
        await audit(q, ctx, 'apply', 'price_revisions', row.id, `Price revision applied to ${units.length} units`)
        return { message: `New rates applied to ${units.length} available units.` }
      }
    }
  })

  registerHooks('leads', {
    async beforeSave(q, ctx, d, _l, existing) {
      const m = normalizeBdMobile(d.mobile)
      if (m) d.mobile = m
      if (!existing && m) {
        const dup = await findOne(q, ctx, 'leads', { mobile: m })
        if (dup) d.notes = `${d.notes ? d.notes + '\n' : ''}Possible duplicate of ${dup.code} (${dup.name}).`
      }
    },
    actions: {
      async convert(q, ctx, row) {
        if (row.customer_id) return { message: 'Already converted.', openEntity: 'customers', openId: row.customer_id }
        let c = await findOne(q, ctx, 'customers', { mobile: row.mobile })
        if (!c) c = await insertRow(q, ctx, 'customers', { code: await nextNumber(q, ctx, 'customers'), name: row.name, mobile: row.mobile, email: row.email, lead_id: row.id })
        await patchRow(q, ctx, 'leads', row.id, { customer_id: c.id, stage: row.stage === 'new' ? 'negotiation' : row.stage })
        return { message: `Customer ${c.code} created. Complete the KYC details.`, openEntity: 'customers', openId: c.id }
      }
    }
  })

  registerHooks('lead_activities', {
    async afterSave(q, ctx, row) {
      const lead = await findById(q, ctx, 'leads', row.lead_id)
      if (!lead) return
      const patch: Row = {}
      if (row.next_action_date) patch.next_followup = row.next_action_date
      if (row.kind === 'site_visit' && ['new', 'contacted'].includes(lead.stage)) patch.stage = 'site_visit'
      else if (lead.stage === 'new') patch.stage = 'contacted'
      if (row.outcome === 'negotiating') patch.stage = 'negotiation'
      if (Object.keys(patch).length) await patchRow(q, ctx, 'leads', lead.id, patch)
    }
  })

  registerHooks('customers', {
    async beforeSave(_q, _ctx, d) {
      for (const k of ['mobile', 'alt_mobile', 'nominee_mobile']) {
        const m = normalizeBdMobile(d[k])
        if (m) d[k] = m
      }
    }
  })

  registerHooks('bookings', {
    async defaults(q, ctx, c) {
      const s = await getSettings(q, ctx, ['sales.defaultLateFeePct', 'sales.defaultGraceDays'])
      const out: Row = { booking_date: todayISO(), late_fee_pct: s['sales.defaultLateFeePct'], grace_days: s['sales.defaultGraceDays'], sales_person_id: ctx.system ? null : ctx.userId }
      if (c.unit_id) {
        const u = await findById(q, ctx, 'units', c.unit_id)
        if (u) {
          out.project_id = u.project_id
          out.unit_price = mulQty(Number(u.size_sft), Number(u.effective_rate || u.base_rate))
          out.parking_charge = u.parking_charge || 0
          out.utility_charge = u.utility_charge || 0
          out.other_charge = u.other_charge || 0
        }
      }
      return out
    },
    async beforeSave(q, ctx, d, lines, existing) {
      if (d.unit_id && (!existing || existing.unit_id !== d.unit_id) && !d.unit_price) {
        const u = await findById(q, ctx, 'units', d.unit_id)
        if (u) {
          d.unit_price = mulQty(Number(u.size_sft), Number(u.effective_rate || u.base_rate))
          d.parking_charge ??= u.parking_charge
          d.utility_charge ??= u.utility_charge
        }
      }
      if (d.payment_plan_id && (!existing || existing.payment_plan_id !== d.payment_plan_id)) {
        const p = await findById(q, ctx, 'payment_plans', d.payment_plan_id)
        if (p) {
          computeBookingPrice(d)
          d.plan_type = p.plan_type
          d.booking_money = percentOf(Number(d.net_price), Number(p.booking_pct) || 0)
          d.down_payment = percentOf(Number(d.net_price), Number(p.down_payment_pct) || 0)
          d.installment_count = p.installment_count
          d.frequency = p.frequency
          d.balloon_amount = percentOf(Number(d.net_price), Number(p.balloon_pct) || 0)
          d.down_payment_date ??= addDays(d.booking_date, Number(p.down_payment_days) || 30)
          d.late_fee_pct = p.late_fee_pct
          d.grace_days = p.grace_days
        }
      }
      computeBookingPrice(d)
      if (d.net_price <= 0) throw E.validation('Net price must be greater than zero.')
      if (existing && ['active', 'completed', 'handed_over', 'cancelled', 'transferred_out'].includes(existing.status)) {
        // schedule is managed by the engine once active; manual edits to unpaid lines are allowed
        const cur = await findWhere(q, ctx, 'installments', { booking_id: existing.id })
        if (!lines.installments?.length) lines.installments = cur.map((c) => ({ ...c }))
        const byId = new Map(cur.map((c) => [c.id, c]))
        for (const l of lines.installments) {
          const c = l.id ? byId.get(l.id) : undefined
          l.paid = Number(c?.paid || 0)
          l.late_fee_charged = Number(c?.late_fee_charged || 0)
          if (c && Number(c.paid || 0) > 0 && c.kind !== l.kind) l.kind = c.kind
          l.waived = Number(l.waived || 0)
          if (Number(l.amount) < l.paid) throw E.validation(`Installment ${l.seq}: amount cannot be less than what is already paid.`)
          l.status = lineStatus(l as DueLine)
        }
        const incoming = new Set(lines.installments.map((l) => l.id).filter(Boolean))
        for (const c of cur) if (Number(c.paid || 0) > 0 && !incoming.has(c.id)) throw E.validation(`Installment ${c.seq} has payments and cannot be removed.`)
        if (lines.installments?.length) {
          const tot = lines.installments.reduce((s, l) => s + Number(l.amount || 0), 0)
          const fees = lines.installments.filter((l) => FEE_ACCOUNT[l.kind]).reduce((s, l) => s + Number(l.amount || 0), 0)
          if (tot - fees !== Number(d.net_price)) throw E.validation(`Installments total ${formatMoney(tot - fees)} must equal the net price ${formatMoney(Number(d.net_price))}.`)
        }
      } else {
        // draft: keep any custom schedule the user typed, but compute status
        for (const l of lines.installments ?? []) {
          l.paid = 0
          l.waived = 0
          l.status = l.milestone_id ? 'pending_milestone' : 'due'
        }
      }
      if (d.unit_id) {
        const clash = (await findWhere(q, ctx, 'bookings', { unit_id: d.unit_id, status: ['draft', 'pending_approval', 'approved', 'active', 'completed', 'handed_over'] })).filter((b) => b.id !== existing?.id && b.id !== d.id)
        if (clash.length) throw E.validation(`Unit already has booking ${clash[0].code}.`)
      }
    },
    async afterSave(q, ctx, row) {
      if (['active', 'completed'].includes(row.status)) await recomputeBooking(q, ctx, row.id)
    },
    actions: {
      async activate(q, ctx, row) {
        await activateBooking(q, ctx, row)
        return { message: 'Sale confirmed. Unit booked and schedule generated.' }
      },
      async regenerate(q, ctx, row) {
        const existing = await findWhere(q, ctx, 'installments', { booking_id: row.id })
        const paid = existing.reduce((s, l) => s + Number(l.paid || 0), 0)
        const fees = existing.filter((l) => FEE_ACCOUNT[l.kind])
        const lines = await buildSchedule(q, ctx, row)
        // keep receipt links by re-allocating all posted receipts after rebuild
        const receipts = await findWhere(q, ctx, 'receipts', { booking_id: row.id, status: 'posted' })
        for (const r of receipts) await hardDeleteWhere(q, ctx, 'receipt_allocations', { receipt_id: r.id })
        await hardDeleteWhere(q, ctx, 'installments', { booking_id: row.id })
        let seq = 0
        for (const l of lines) await insertRow(q, ctx, 'installments', { ...l, seq: ++seq, booking_id: row.id, paid: 0, waived: 0, late_fee_charged: 0 })
        for (const f of fees) await insertRow(q, ctx, 'installments', { ...f, id: undefined, seq: ++seq, booking_id: row.id, paid: 0 })
        for (const r of receipts) {
          await patchRow(q, ctx, 'receipts', r.id, { allocated: 0 })
          await allocateExisting(q, ctx, { ...r, allocated: 0 })
        }
        await recomputeBooking(q, ctx, row.id)
        return { message: `Schedule rebuilt; ${formatMoney(paid)} of receipts re-allocated.` }
      },
      async late_fees(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'installments', { booking_id: row.id })
        let total = 0
        let seq = Math.max(0, ...lines.map((l) => Number(l.seq)))
        for (const l of lines) {
          if (FEE_ACCOUNT[l.kind]) continue
          const fee = lateFeeFor(l as DueLine, Number(row.late_fee_pct) || 0, Number(row.grace_days) || 0) - Number(l.late_fee_charged || 0)
          if (fee <= 0) continue
          total += fee
          await insertRow(q, ctx, 'installments', { booking_id: row.id, seq: ++seq, kind: 'late_fee', title: `Late fee on ${l.title}`, due_date: todayISO(), amount: fee, paid: 0, waived: 0, status: 'due' })
          await patchRow(q, ctx, 'installments', l.id, { late_fee_charged: Number(l.late_fee_charged || 0) + fee })
        }
        await recomputeBooking(q, ctx, row.id)
        return { message: total ? `Late fees of ${formatMoney(total)} added.` : 'No late fees are due.' }
      },
      async complete(q, ctx, row) {
        const b = await recomputeBooking(q, ctx, row.id)
        if (Number(b.due_total) > 0) throw E.rule(`Balance of ${formatMoney(Number(b.due_total))} is still due.`)
        return { message: 'Booking is fully paid.' }
      }
    }
  })

  registerHooks('installments', {
    async beforeSave(_q, _ctx, d) {
      d.status = lineStatus(d as DueLine)
    }
  })

  registerHooks('receipts', {
    async defaults(q, ctx, c) {
      const out: Row = { date: todayISO() }
      const cash = (await findWhere(q, ctx, 'bank_accounts', { type: 'cash', is_active: true }))[0]
      if (cash) out.bank_account_id = cash.id
      if (c.booking_id) {
        const b = await findById(q, ctx, 'bookings', c.booking_id)
        if (b) {
          out.customer_id = b.customer_id
          const next = (await findWhere(q, ctx, 'installments', { booking_id: b.id })).filter((l) => Number(l.amount) - Number(l.paid || 0) - Number(l.waived || 0) > 0 && l.status !== 'pending_milestone').sort((a, z) => String(a.due_date).localeCompare(String(z.due_date)))[0]
          if (next) out.amount = Number(next.amount) - Number(next.paid || 0) - Number(next.waived || 0)
        }
      }
      return out
    },
    async beforeSave(q, ctx, d) {
      if (Number(d.amount) <= 0) throw E.validation('Amount must be greater than zero.', { amount: 'Must be > 0' })
      if (d.booking_id) {
        const b = await mustFind(q, ctx, 'bookings', d.booking_id)
        if (b.customer_id !== d.customer_id) throw E.validation('The booking belongs to another customer.')
      }
      if (d.method === 'cheque' && !d.cheque_no) throw E.validation('Cheque number is required for cheque payments.', { cheque_no: 'Required' })
      if (['bkash', 'nagad', 'rocket', 'bank_transfer'].includes(d.method) && !d.trx_id && !d.reference) throw E.validation('Enter the transaction ID or reference.', { trx_id: 'Required' })
    },
    actions: {
      async post(q, ctx, row) {
        const customer = await mustFind(q, ctx, 'customers', row.customer_id)
        const booking = row.booking_id ? await mustFind(q, ctx, 'bookings', row.booking_id) : null
        if (booking && !['active', 'completed', 'draft', 'approved', 'pending_approval'].includes(booking.status)) throw E.rule(`Booking ${booking.code} is ${booking.status}.`)
        const credits = new Map<string, number>()
        let allocated = 0
        if (booking && booking.status === 'active') {
          const lines = await findWhere(q, ctx, 'installments', { booking_id: booking.id })
          const { allocations } = allocateReceipt(Number(row.amount), lines as DueLine[])
          for (const a of allocations) {
            const l = lines.find((x) => x.id === a.id)!
            const paid = Number(l.paid || 0) + a.amount
            await patchRow(q, ctx, 'installments', l.id, { paid, status: lineStatus({ ...(l as DueLine), paid }) })
            await insertRow(q, ctx, 'receipt_allocations', { receipt_id: row.id, installment_id: l.id, amount: a.amount })
            const acc = FEE_ACCOUNT[l.kind] ?? 'customer_advance'
            credits.set(acc, (credits.get(acc) ?? 0) + a.amount)
            allocated += a.amount
          }
        }
        const rest = Number(row.amount) - [...credits.values()].reduce((s, v) => s + v, 0)
        if (rest > 0) credits.set('customer_advance', (credits.get('customer_advance') ?? 0) + rest)
        const debitAcc = await receiptDebitAccount(q, ctx, row.method, row.bank_account_id)
        const projectId = booking?.project_id ?? null
        const lines: any[] = [{ account_id: debitAcc, debit: Number(row.amount), memo: row.method === 'cheque' ? `Cheque ${row.cheque_no}` : row.trx_id ?? null }]
        for (const [acc, amt] of credits) lines.push({ account: acc, credit: amt, party_type: 'customer', party_id: row.customer_id, project_id: projectId })
        const voucherId = await postVoucher(q, ctx, { date: row.date, type: 'receipt', narration: `Money receipt ${row.code} from ${customer.name}${booking ? ' for ' + booking.code : ''}`, project_id: projectId, reference: row.reference ?? row.trx_id, source_entity: 'receipts', source_id: row.id, lines })
        if (row.method === 'cheque' || row.method === 'pay_order') await registerChequeReceived(q, ctx, row, customer.name)
        await patchRow(q, ctx, 'receipts', row.id, { status: 'posted', voucher_id: voucherId, allocated })
        if (booking) await recomputeBooking(q, ctx, booking.id)
        await audit(q, ctx, 'post', 'receipts', row.id, `Posted money receipt ${row.code} — ${formatMoney(Number(row.amount))}`)
        return { message: 'Receipt posted and allocated to dues.' }
      },
      async bounce(q, ctx, row, p) {
        if (row.voucher_id) await reverseVoucher(q, ctx, row.voucher_id, todayISO(), 'Cheque dishonoured')
        await undoAllocations(q, ctx, row)
        await patchRow(q, ctx, 'receipts', row.id, { status: 'bounced' })
        if (!p.fromCheque) {
          const ch = await findOne(q, ctx, 'cheques', { source_entity: 'receipts', source_id: row.id })
          if (ch) await patchRow(q, ctx, 'cheques', ch.id, { status: 'bounced', bounce_reason: p.reason ?? 'Dishonoured' })
        }
        const cust = await findById(q, ctx, 'customers', row.customer_id)
        await notify(q, ctx, { kind: 'system', title: `Cheque dishonoured: ${row.cheque_no ?? row.code} (${cust?.name ?? ''})`, entity: 'receipts', record_id: row.id })
        await audit(q, ctx, 'bounce', 'receipts', row.id, `Receipt ${row.code} dishonoured`)
        return { message: 'Receipt reversed and dues restored.' }
      },
      async reverse(q, ctx, row) {
        if (row.voucher_id) await reverseVoucher(q, ctx, row.voucher_id, todayISO(), 'Receipt cancelled')
        await undoAllocations(q, ctx, row)
        const ch = await findOne(q, ctx, 'cheques', { source_entity: 'receipts', source_id: row.id })
        if (ch) await patchRow(q, ctx, 'cheques', ch.id, { status: 'cancelled' })
        await patchRow(q, ctx, 'receipts', row.id, { status: 'cancelled' })
        return { message: 'Receipt cancelled and reversed.' }
      }
    }
  })

  registerHooks('cancellations', {
    async defaults(q, ctx) {
      const s = await getSettings(q, ctx, ['sales.cancellationDeductionPct'])
      return { deduction_pct: s['sales.cancellationDeductionPct'], date: todayISO() }
    },
    async beforeSave(q, ctx, d) {
      const b = await mustFind(q, ctx, 'bookings', d.booking_id)
      if (!['active', 'completed', 'approved', 'draft', 'pending_approval'].includes(b.status)) throw E.validation(`Booking ${b.code} is ${b.status}.`)
      d.customer_id = b.customer_id
      d.total_paid = await advanceForBooking(q, ctx, b.id)
      const r = cancellationRefund(d.total_paid, Number(d.deduction_pct) || 0)
      d.deduction_amount = r.deduction
      d.refund_amount = r.refund
    },
    actions: {
      async approve_cancel(q, ctx, row) {
        const b = await mustFind(q, ctx, 'bookings', row.booking_id)
        const lines = await findWhere(q, ctx, 'installments', { booking_id: b.id })
        for (const l of lines) {
          const out = Number(l.amount) - Number(l.paid || 0) - Number(l.waived || 0)
          if (out > 0) await patchRow(q, ctx, 'installments', l.id, { waived: Number(l.waived || 0) + out, status: 'waived' })
        }
        await patchRow(q, ctx, 'bookings', b.id, { status: 'cancelled', due_total: 0 })
        await patchRow(q, ctx, 'units', b.unit_id, { status: 'available', customer_id: null })
        const paid = await advanceForBooking(q, ctx, b.id)
        const r = cancellationRefund(paid, Number(row.deduction_pct) || 0)
        await patchRow(q, ctx, 'cancellations', row.id, { status: 'approved', total_paid: paid, deduction_amount: r.deduction, refund_amount: r.refund })
        await audit(q, ctx, 'cancel', 'bookings', b.id, `Booking ${b.code} cancelled via ${row.code}`)
        return { message: `Booking cancelled; unit released. Refundable ${formatMoney(r.refund)}.` }
      },
      async refund(q, ctx, row, p) {
        const date = p.date ?? todayISO()
        const b = await mustFind(q, ctx, 'bookings', row.booking_id)
        const lines: any[] = [{ account: 'customer_advance', debit: Number(row.total_paid), party_type: 'customer', party_id: row.customer_id, project_id: b.project_id }]
        if (row.deduction_amount) lines.push({ account: 'cancellation_income', credit: Number(row.deduction_amount), project_id: b.project_id })
        if (row.refund_amount) {
          if (!row.bank_account_id) throw E.validation('Choose the cash/bank account for the refund (edit the cancellation).')
          lines.push({ account_id: await bankLedger(q, ctx, row.bank_account_id), credit: Number(row.refund_amount) })
        }
        const voucherId = Number(row.total_paid) > 0 ? await postVoucher(q, ctx, { date, type: 'payment', narration: `Refund on cancellation ${row.code} (booking ${b.code})`, project_id: b.project_id, source_entity: 'cancellations', source_id: row.id, lines }) : null
        await patchRow(q, ctx, 'cancellations', row.id, { status: 'refunded', refund_date: date, voucher_id: voucherId })
        return { message: 'Refund posted.' }
      }
    }
  })

  registerHooks('transfers', {
    async defaults(q, ctx) {
      const s = await getSettings(q, ctx, ['sales.transferFee'])
      return { fee: s['sales.transferFee'], date: todayISO() }
    },
    async beforeSave(q, ctx, d) {
      const b = await mustFind(q, ctx, 'bookings', d.booking_id)
      d.from_customer_id = b.customer_id
      if (d.to_customer_id === b.customer_id) throw E.validation('Choose a different customer to transfer to.')
    },
    actions: {
      async complete(q, ctx, row) {
        const b = await mustFind(q, ctx, 'bookings', row.booking_id)
        if (!['active', 'completed'].includes(b.status)) throw E.rule('Only active bookings can be transferred.')
        const adv = await advanceForBooking(q, ctx, b.id)
        if (adv > 0)
          await postVoucher(q, ctx, {
            date: row.date,
            type: 'journal',
            narration: `Transfer ${row.code}: booking ${b.code} advance moved to new owner`,
            project_id: b.project_id,
            source_entity: 'transfers',
            source_id: row.id,
            lines: [
              { account: 'customer_advance', debit: adv, party_type: 'customer', party_id: row.from_customer_id },
              { account: 'customer_advance', credit: adv, party_type: 'customer', party_id: row.to_customer_id }
            ]
          })
        await patchRow(q, ctx, 'bookings', b.id, { customer_id: row.to_customer_id })
        await patchRow(q, ctx, 'units', b.unit_id, { customer_id: row.to_customer_id })
        await q.updateTable('receipts').set({ customer_id: row.to_customer_id }).where('booking_id', '=', b.id).where('status', '=', 'draft').execute()
        if (Number(row.fee) > 0) {
          const seq = Math.max(0, ...(await findWhere(q, ctx, 'installments', { booking_id: b.id })).map((l) => Number(l.seq))) + 1
          await insertRow(q, ctx, 'installments', { booking_id: b.id, seq, kind: 'transfer_fee', title: `Transfer fee (${row.code})`, due_date: row.date, amount: row.fee, paid: 0, waived: 0, status: 'due' })
          if (b.status === 'completed') await patchRow(q, ctx, 'bookings', b.id, { status: 'active' })
          await recomputeBooking(q, ctx, b.id)
        }
        await patchRow(q, ctx, 'transfers', row.id, { status: 'completed' })
        await audit(q, ctx, 'transfer', 'bookings', b.id, `Booking ${b.code} transferred via ${row.code}`)
        return { message: 'Transfer completed.' }
      }
    }
  })

  registerHooks('registrations', {
    async beforeSave(q, ctx, d) {
      const b = await mustFind(q, ctx, 'bookings', d.booking_id)
      d.customer_id = b.customer_id
      if (!d.deed_value) d.deed_value = b.net_price
      const c = registrationCost(Number(d.deed_value) || 0, { stamp: Number(d.stamp_duty_pct) || 0, registration: Number(d.registration_fee_pct) || 0, local: Number(d.local_tax_pct) || 0, gain: Number(d.gain_tax_pct) || 0, vat: Number(d.vat_pct) || 0 }, Number(d.other_cost) || 0)
      d.total_cost = c.total
    },
    actions: {
      async add_due(q, ctx, row) {
        if (row.paid_by === 'developer') throw E.rule('Registration cost is borne by the developer — nothing to charge the customer.')
        const amount = row.paid_by === 'shared' ? Math.round(Number(row.total_cost) / 2) : Number(row.total_cost)
        const b = await mustFind(q, ctx, 'bookings', row.booking_id)
        const lines = await findWhere(q, ctx, 'installments', { booking_id: b.id })
        if (lines.some((l) => l.kind === 'registration')) throw E.rule('Registration cost was already added to this booking.')
        await insertRow(q, ctx, 'installments', { booking_id: b.id, seq: Math.max(0, ...lines.map((l) => Number(l.seq))) + 1, kind: 'registration', title: 'Registration costs', due_date: todayISO(), amount, paid: 0, waived: 0, status: 'due' })
        if (b.status === 'completed') await patchRow(q, ctx, 'bookings', b.id, { status: 'active' })
        await recomputeBooking(q, ctx, b.id)
        await patchRow(q, ctx, 'registrations', row.id, { status: 'documents_ready' })
        return { message: `${formatMoney(amount)} added to the customer's dues.` }
      }
    }
  })

  registerHooks('handovers', {
    async beforeSave(q, ctx, d) {
      const b = await recomputeBooking(q, ctx, d.booking_id)
      d.customer_id = b.customer_id
      d.final_settlement = b.due_total
    },
    actions: {
      async handover(q, ctx, row, p) {
        const b = await recomputeBooking(q, ctx, row.booking_id)
        if (Number(b.due_total) > 0 && !p.force) throw E.rule(`Customer still owes ${formatMoney(Number(b.due_total))}. Clear dues before handover.`)
        if (b.status === 'handed_over') throw E.rule('Already handed over.')
        const unit = await mustFind(q, ctx, 'units', b.unit_id)
        const date = row.handover_date ?? todayISO()
        const lines: any[] = [
          { account: 'customer_advance', debit: Number(b.net_price), party_type: 'customer', party_id: b.customer_id, project_id: b.project_id },
          { account: 'sales_revenue', credit: Number(b.net_price), project_id: b.project_id, memo: `Unit ${unit.code}` }
        ]
        const wip = await wipShareForUnit(q, ctx, b.project_id, Number(unit.size_sft) || 0)
        const cost = wip.reduce((s, w) => s + w.amount, 0)
        if (cost > 0) {
          lines.push({ account: 'cost_of_sales', debit: cost, project_id: b.project_id, memo: `Cost of unit ${unit.code}` })
          for (const w of wip) lines.push({ account_id: w.account_id, credit: w.amount, project_id: b.project_id })
        }
        await postVoucher(q, ctx, { date, type: 'sales', narration: `Revenue recognised on handover of unit ${unit.code} (${b.code})`, project_id: b.project_id, source_entity: 'handovers', source_id: row.id, lines })
        await patchRow(q, ctx, 'bookings', b.id, { status: 'handed_over' })
        await patchRow(q, ctx, 'units', unit.id, { status: 'sold' })
        await patchRow(q, ctx, 'handovers', row.id, { status: 'handed_over', handover_date: date, final_settlement: 0 })
        await audit(q, ctx, 'handover', 'bookings', b.id, `Unit ${unit.code} handed over`)
        return { message: `Unit handed over. Revenue ${formatMoney(Number(b.net_price))} and cost ${formatMoney(cost)} recognised.` }
      }
    }
  })
}

/** Booking + optional new customer in one step (booking wizard). */
export async function quickBook(q: Q, ctx: Ctx, booking: Row, customer: Row | undefined, activate: boolean, save: (q: Q, ctx: Ctx, p: { entity: string; data: Row; lines?: Record<string, Row[]> }) => Promise<Row>, act: (q: Q, ctx: Ctx, entity: string, id: string, action: string) => Promise<unknown>): Promise<string> {
  let customerId = booking.customer_id
  if (!customerId && customer) {
    const m = normalizeBdMobile(customer.mobile)
    const existing = m ? await findOne(q, ctx, 'customers', { mobile: m }) : null
    customerId = existing ? existing.id : (await save(q, ctx, { entity: 'customers', data: customer })).id
  }
  if (!customerId) throw E.validation('Choose or create a customer.')
  const b = await save(q, ctx, { entity: 'bookings', data: { ...booking, customer_id: customerId, status: 'draft' }, lines: { installments: [] } })
  if (activate) await act(q, ctx, 'bookings', b.id, 'activate')
  return b.id
}

export async function previewSchedule(q: Q, ctx: Ctx, data: Row) {
  const d = { ...data }
  computeBookingPrice(d)
  if (d.payment_plan_id && d.booking_money === undefined) {
    const p = await findById(q, ctx, 'payment_plans', d.payment_plan_id)
    if (p) {
      d.booking_money = percentOf(d.net_price, Number(p.booking_pct) || 0)
      d.down_payment = percentOf(d.net_price, Number(p.down_payment_pct) || 0)
      d.installment_count = p.installment_count
      d.frequency = p.frequency
      d.plan_type = p.plan_type
    }
  }
  return buildSchedule(q, ctx, { ...d, booking_date: d.booking_date || todayISO() })
}

export async function customerStatement(q: Q, ctx: Ctx, p: { customerId?: string; bookingId?: string }) {
  let bookings: Row[]
  if (p.bookingId) bookings = [await mustFind(q, ctx, 'bookings', p.bookingId)]
  else bookings = await findWhere(q, ctx, 'bookings', { customer_id: p.customerId }, { field: 'booking_date' })
  const customer = await mustFind(q, ctx, 'customers', p.customerId ?? bookings[0]?.customer_id)
  const out: Row[] = []
  for (const b of bookings) {
    const unit = await findById(q, ctx, 'units', b.unit_id)
    const project = await findById(q, ctx, 'projects', b.project_id)
    const inst = await findWhere(q, ctx, 'installments', { booking_id: b.id }, { field: 'seq' })
    const receipts = (await findWhere(q, ctx, 'receipts', { booking_id: b.id }, { field: 'date' })).filter((r) => ['posted', 'bounced'].includes(r.status))
    out.push({ booking: b, unit, project, installments: inst, receipts })
  }
  const unassigned = (await findWhere(q, ctx, 'receipts', { customer_id: customer.id, booking_id: null, status: 'posted' })) as Row[]
  return { customer, bookings: out, advances: unassigned }
}

export { accountId }
