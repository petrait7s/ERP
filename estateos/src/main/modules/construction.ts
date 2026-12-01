/** BOQ & estimating, contractors, work orders, measurement book, running bills, contractor payments, site labour, progress. */
import type { Row } from '@shared/ipc'
import { mulQty, percentOf, formatMoney } from '@shared/money'
import { computeRaBill } from '@shared/tax'
import { todayISO, daysBetween, addDays } from '@shared/bd'
import { E } from '../core/errors'
import { findById, findWhere, insertRow, mustFind, patchRow, hardDeleteWhere, type Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { registerHooks } from '../core/entity-service'
import { nextNumber } from '../core/series'
import { assertApprovedIfRequired } from '../core/approvals'
import { audit } from '../core/audit'
import { notify } from '../core/notify'
import { postVoucher, reverseVoucher, bankLedger } from './ledger'
import { registerChequeIssued } from './cheques'
import { recomputeProjectProgress } from './project'
import { recomputeBooking } from './sales'

export function boqSortKey(code: string): string {
  return String(code || '')
    .split('.')
    .map((p) => p.trim().padStart(4, '0'))
    .join('.')
}

async function recomputeWorkOrder(q: Q, ctx: Ctx, woId: string): Promise<void> {
  const bills = (await findWhere(q, ctx, 'ra_bills', { work_order_id: woId })).filter((b) => ['posted', 'partially_paid', 'paid'].includes(b.status))
  const adv = (await findWhere(q, ctx, 'contractor_payments', { work_order_id: woId, kind: 'advance', status: 'posted' })).reduce((s, p) => s + Number(p.amount), 0)
  await patchRow(q, ctx, 'work_orders', woId, { billed_total: bills.reduce((s, b) => s + Number(b.gross_amount || 0), 0), advance_amount: adv })
}

export function registerConstruction(): void {
  registerHooks('rate_library', {
    async beforeSave(_q, _ctx, d) {
      const base = (Number(d.material_rate) || 0) + (Number(d.labor_rate) || 0) + (Number(d.equipment_rate) || 0)
      d.total_rate = base + percentOf(base, Number(d.overhead_pct) || 0)
    }
  })

  registerHooks('boq_items', {
    async beforeSave(q, ctx, d) {
      d.sort_key = boqSortKey(d.code)
      if (d.rate_library_id && !d.rate) {
        const r = await findById(q, ctx, 'rate_library', d.rate_library_id)
        if (r) {
          d.material_rate = r.material_rate
          d.labor_rate = r.labor_rate
          d.equipment_rate = r.equipment_rate
          d.rate = r.total_rate
          d.unit ??= r.unit
        }
      }
      if (!d.rate && (d.material_rate || d.labor_rate || d.equipment_rate)) d.rate = (Number(d.material_rate) || 0) + (Number(d.labor_rate) || 0) + (Number(d.equipment_rate) || 0)
      d.amount = d.is_group ? 0 : mulQty(Number(d.quantity) || 0, Number(d.rate) || 0)
      if (!d.parent_id && String(d.code).includes('.')) {
        const parentCode = String(d.code).split('.').slice(0, -1).join('.')
        const p = (await findWhere(q, ctx, 'boq_items', { project_id: d.project_id, code: parentCode }))[0]
        if (p) d.parent_id = p.id
      }
    },
    async afterSave(q, ctx, row) {
      // roll up group totals
      let pid = row.parent_id
      let guard = 0
      while (pid && guard++ < 10) {
        const kids = await findWhere(q, ctx, 'boq_items', { parent_id: pid })
        const total = kids.reduce((s, k) => s + Number(k.amount || 0), 0)
        const actual = kids.reduce((s, k) => s + Number(k.actual_cost || 0), 0)
        await patchRow(q, ctx, 'boq_items', pid, { amount: total, actual_cost: actual })
        pid = (await findById(q, ctx, 'boq_items', pid))?.parent_id
      }
    }
  })

  registerHooks('work_orders', {
    async beforeSave(_q, _ctx, d, lines) {
      for (const l of lines.lines ?? []) {
        l.amount = mulQty(Number(l.qty) || 0, Number(l.rate) || 0)
        l.done_qty ??= 0
      }
      d.contract_value = (lines.lines ?? []).reduce((s, l) => s + l.amount, 0)
      d.billed_total ??= 0
      d.advance_amount ??= 0
    },
    actions: {
      async approve_wo(q, ctx, row) {
        if (!Number(row.contract_value)) throw E.rule('Add work items before approving.')
        await patchRow(q, ctx, 'work_orders', row.id, { status: 'approved' })
        await audit(q, ctx, 'approve', 'work_orders', row.id, `Approved work order ${row.code}`)
        return { message: 'Work order approved.' }
      },
      async complete_wo(q, ctx, row) {
        await patchRow(q, ctx, 'work_orders', row.id, { status: 'completed' })
        return { message: 'Work order marked completed.' }
      },
      async new_ra(q, ctx, row) {
        const draft = (await findWhere(q, ctx, 'ra_bills', { work_order_id: row.id, status: 'draft' }))[0]
        if (draft) return { message: 'A draft bill already exists.', openEntity: 'ra_bills', openId: draft.id }
        const n = (await findWhere(q, ctx, 'ra_bills', { work_order_id: row.id })).length + 1
        const lines = await findWhere(q, ctx, 'wo_lines', { work_order_id: row.id })
        const bill = await insertRow(q, ctx, 'ra_bills', { code: await nextNumber(q, ctx, 'ra_bills'), date: todayISO(), work_order_id: row.id, contractor_id: row.contractor_id, project_id: row.project_id, bill_no: n, status: 'draft' })
        for (const l of lines) await insertRow(q, ctx, 'ra_lines', { ra_bill_id: bill.id, wo_line_id: l.id, description: l.description, unit: l.unit, prev_qty: Number(l.done_qty || 0), this_qty: 0, rate: l.rate, amount: 0 })
        return { message: `Running bill #${n} created. Enter this period's quantities or load them from the measurement book.`, openEntity: 'ra_bills', openId: bill.id }
      }
    }
  })

  registerHooks('measurements', {
    async beforeSave(_q, _ctx, d) {
      const dims = [d.length, d.breadth, d.height].map((x) => (x === null || x === undefined || x === '' ? null : Number(x)))
      if (dims.some((x) => x !== null)) d.qty = Math.round((Number(d.nos) || 1) * dims.reduce<number>((p, x) => p * (x ?? 1), 1) * 1000) / 1000
      if (!d.qty) throw E.validation('Enter a quantity or the dimensions.')
    }
  })

  registerHooks('ra_bills', {
    async beforeSave(q, ctx, d, lines) {
      const wo = await mustFind(q, ctx, 'work_orders', d.work_order_id)
      d.contractor_id = wo.contractor_id
      d.project_id = wo.project_id
      if (!d.bill_no) d.bill_no = (await findWhere(q, ctx, 'ra_bills', { work_order_id: wo.id })).length + 1
      for (const l of lines.lines ?? []) l.amount = mulQty(Number(l.this_qty) || 0, Number(l.rate) || 0)
      d.gross_amount = (lines.lines ?? []).reduce((s, l) => s + l.amount, 0)
      const prev = (await findWhere(q, ctx, 'ra_bills', { work_order_id: wo.id })).filter((b) => b.id !== d.id && ['posted', 'partially_paid', 'paid'].includes(b.status))
      d.previous_amount = prev.reduce((s, b) => s + Number(b.gross_amount || 0), 0)
      const c = computeRaBill({ gross: d.gross_amount, retentionPct: Number(wo.retention_pct) || 0, vatPct: Number(wo.vat_pct) || 0, aitPct: Number(wo.ait_pct) || 0, advanceRecovery: Number(d.advance_recovery) || 0, otherDeduction: Number(d.other_deduction) || 0 })
      d.retention_amount = c.retention
      d.vat_amount = c.vat
      d.ait_amount = c.ait
      d.net_payable = c.net
      d.paid_amount ??= 0
      if (c.net < 0) throw E.validation('Deductions exceed the bill amount.')
    },
    actions: {
      async load_mb(q, ctx, row) {
        const ms = (await findWhere(q, ctx, 'measurements', { work_order_id: row.work_order_id })).filter((m) => !m.ra_bill_id)
        const lines = await findWhere(q, ctx, 'ra_lines', { ra_bill_id: row.id })
        let n = 0
        for (const l of lines) {
          const qty = ms.filter((m) => m.wo_line_id === l.wo_line_id).reduce((s, m) => s + Number(m.qty || 0), 0)
          if (qty) {
            n++
            await patchRow(q, ctx, 'ra_lines', l.id, { this_qty: Math.round(qty * 1000) / 1000, amount: mulQty(qty, Number(l.rate)) })
          }
        }
        for (const m of ms) await patchRow(q, ctx, 'measurements', m.id, { ra_bill_id: row.id })
        // recompute totals
        const { saveEntityInTx, getEntityRecord } = await import('../core/entity-service')
        const rec = await getEntityRecord(ctx, 'ra_bills', row.id, q)
        await saveEntityInTx(q, { ...ctx, system: true }, { entity: 'ra_bills', data: rec.row, lines: { lines: rec.lines.lines } })
        return { message: `Loaded ${ms.length} measurements into ${n} items.` }
      },
      async post(q, ctx, row) {
        await assertApprovedIfRequired(q, ctx, 'ra_bills', row)
        if (!Number(row.gross_amount)) throw E.rule('This bill has no work done.')
        const lines = await findWhere(q, ctx, 'ra_lines', { ra_bill_id: row.id })
        for (const l of lines) {
          if (!l.wo_line_id || !Number(l.this_qty)) continue
          const wl = await mustFind(q, ctx, 'wo_lines', l.wo_line_id)
          await patchRow(q, ctx, 'wo_lines', wl.id, { done_qty: Number(wl.done_qty || 0) + Number(l.this_qty) })
          if (wl.boq_item_id) {
            const boq = await findById(q, ctx, 'boq_items', wl.boq_item_id)
            if (boq) await patchRow(q, ctx, 'boq_items', boq.id, { executed_qty: Number(boq.executed_qty || 0) + Number(l.this_qty), actual_cost: Number(boq.actual_cost || 0) + Number(l.amount) })
          }
        }
        const party = { party_type: 'contractor', party_id: row.contractor_id }
        const vlines: any[] = [{ account: 'wip_contract', debit: Number(row.gross_amount) }]
        if (row.net_payable) vlines.push({ account: 'ap_contractors', credit: Number(row.net_payable), ...party })
        if (row.retention_amount) vlines.push({ account: 'retention_payable', credit: Number(row.retention_amount), ...party })
        if (row.advance_recovery) vlines.push({ account: 'contractor_advance', credit: Number(row.advance_recovery), ...party })
        if (row.vat_amount) vlines.push({ account: 'vat_payable', credit: Number(row.vat_amount), memo: 'VDS on contractor bill' })
        if (row.ait_amount) vlines.push({ account: 'ait_payable', credit: Number(row.ait_amount), memo: 'AIT on contractor bill' })
        if (row.other_deduction) vlines.push({ account: 'other_income', credit: Number(row.other_deduction), memo: 'Deduction / penalty' })
        const voucherId = await postVoucher(q, ctx, { date: row.date, type: 'journal', narration: `Running bill ${row.code} (#${row.bill_no})${row.is_final ? ' — final' : ''}`, project_id: row.project_id, source_entity: 'ra_bills', source_id: row.id, lines: vlines })
        await patchRow(q, ctx, 'ra_bills', row.id, { status: row.net_payable ? 'posted' : 'paid', voucher_id: voucherId })
        const wo = await mustFind(q, ctx, 'work_orders', row.work_order_id)
        await patchRow(q, ctx, 'work_orders', wo.id, { status: row.is_final ? 'completed' : wo.status === 'approved' ? 'in_progress' : wo.status })
        await recomputeWorkOrder(q, ctx, wo.id)
        await audit(q, ctx, 'post', 'ra_bills', row.id, `Posted running bill ${row.code} — ${formatMoney(Number(row.gross_amount))}`)
        return { message: 'Running bill posted.' }
      },
      async pay(q, ctx, row) {
        const due = Number(row.net_payable) - Number(row.paid_amount || 0)
        if (due <= 0) throw E.rule('Nothing due on this bill.')
        const bank = (await findWhere(q, ctx, 'bank_accounts', { is_active: true }))[0]
        const p = await insertRow(q, ctx, 'contractor_payments', { code: await nextNumber(q, ctx, 'contractor_payments'), date: todayISO(), contractor_id: row.contractor_id, kind: 'bill', ra_bill_id: row.id, work_order_id: row.work_order_id, project_id: row.project_id, amount: due, method: 'bank_transfer', bank_account_id: bank?.id, status: 'draft' })
        return { message: 'Payment prepared. Check and post it.', openEntity: 'contractor_payments', openId: p.id }
      },
      async reverse(q, ctx, row) {
        if (Number(row.paid_amount || 0) > 0) throw E.rule('Reverse payments against this bill first.')
        if (row.voucher_id) await reverseVoucher(q, ctx, row.voucher_id, todayISO(), 'Running bill reversal')
        const lines = await findWhere(q, ctx, 'ra_lines', { ra_bill_id: row.id })
        for (const l of lines) {
          if (!l.wo_line_id) continue
          const wl = await findById(q, ctx, 'wo_lines', l.wo_line_id)
          if (wl) await patchRow(q, ctx, 'wo_lines', wl.id, { done_qty: Math.max(0, Number(wl.done_qty || 0) - Number(l.this_qty || 0)) })
        }
        await patchRow(q, ctx, 'ra_bills', row.id, { status: 'cancelled' })
        await recomputeWorkOrder(q, ctx, row.work_order_id)
        return { message: 'Running bill reversed.' }
      }
    }
  })

  registerHooks('contractor_payments', {
    async beforeSave(q, ctx, d) {
      if (d.kind === 'bill' && !d.ra_bill_id) throw E.validation('Choose the running bill being paid.', { ra_bill_id: 'Required' })
      if (d.kind === 'advance' && !d.work_order_id) throw E.validation('Choose the work order for the advance.', { work_order_id: 'Required' })
      if (d.ra_bill_id) {
        const b = await mustFind(q, ctx, 'ra_bills', d.ra_bill_id)
        d.project_id ??= b.project_id
        d.work_order_id ??= b.work_order_id
      }
    },
    actions: {
      async post(q, ctx, row) {
        await assertApprovedIfRequired(q, ctx, 'contractor_payments', row)
        const debitKey = row.kind === 'advance' ? 'contractor_advance' : row.kind === 'retention_release' ? 'retention_payable' : 'ap_contractors'
        if (row.ra_bill_id && row.kind === 'bill') {
          const b = await mustFind(q, ctx, 'ra_bills', row.ra_bill_id)
          const due = Number(b.net_payable) - Number(b.paid_amount || 0)
          if (Number(row.amount) > due) throw E.rule(`Payment exceeds the bill balance of ${formatMoney(due)}.`)
        }
        const voucherId = await postVoucher(q, ctx, {
          date: row.date,
          type: 'payment',
          narration: `Contractor payment ${row.code} (${String(row.kind).replace(/_/g, ' ')})`,
          project_id: row.project_id,
          source_entity: 'contractor_payments',
          source_id: row.id,
          lines: [
            { account: debitKey, debit: Number(row.amount), party_type: 'contractor', party_id: row.contractor_id },
            { account_id: await bankLedger(q, ctx, row.bank_account_id), credit: Number(row.amount) }
          ]
        })
        if (row.ra_bill_id && row.kind === 'bill') {
          const b = await mustFind(q, ctx, 'ra_bills', row.ra_bill_id)
          const paid = Number(b.paid_amount || 0) + Number(row.amount)
          await patchRow(q, ctx, 'ra_bills', b.id, { paid_amount: paid, status: paid >= Number(b.net_payable) ? 'paid' : 'partially_paid' })
        }
        if (row.method === 'cheque' && row.cheque_no) await registerChequeIssued(q, ctx, row, 'contractors', row.contractor_id, 'contractor_payments')
        await patchRow(q, ctx, 'contractor_payments', row.id, { status: 'posted', voucher_id: voucherId })
        if (row.work_order_id) await recomputeWorkOrder(q, ctx, row.work_order_id)
        await audit(q, ctx, 'post', 'contractor_payments', row.id, `Posted contractor payment ${row.code} — ${formatMoney(Number(row.amount))}`)
        return { message: 'Payment posted.' }
      },
      async reverse(q, ctx, row) {
        if (row.voucher_id) await reverseVoucher(q, ctx, row.voucher_id, todayISO(), 'Contractor payment reversal')
        if (row.ra_bill_id && row.kind === 'bill') {
          const b = await mustFind(q, ctx, 'ra_bills', row.ra_bill_id)
          const paid = Math.max(0, Number(b.paid_amount || 0) - Number(row.amount))
          await patchRow(q, ctx, 'ra_bills', b.id, { paid_amount: paid, status: paid === 0 ? 'posted' : 'partially_paid' })
        }
        await patchRow(q, ctx, 'contractor_payments', row.id, { status: 'cancelled' })
        if (row.work_order_id) await recomputeWorkOrder(q, ctx, row.work_order_id)
        return { message: 'Payment reversed.' }
      }
    }
  })

  // ---------------- labour
  registerHooks('labor_attendance', {
    async beforeSave(q, ctx, d) {
      const w = await mustFind(q, ctx, 'workers', d.worker_id)
      const factor = d.status === 'present' ? 1 : d.status === 'half_day' ? 0.5 : 0
      d.wage = Math.round(Number(w.daily_wage || 0) * factor) + mulQty(Number(d.ot_hours) || 0, Number(w.ot_rate || 0))
    }
  })

  registerHooks('labor_advances', {
    async afterSave(q, ctx, row) {
      if (row.voucher_id) return
      const w = await mustFind(q, ctx, 'workers', row.worker_id)
      const vid = await postVoucher(q, ctx, { date: row.date, type: 'payment', narration: `Labour advance to ${w.name}`, project_id: w.project_id, source_entity: 'labor_advances', source_id: row.id, lines: [{ account: 'labor_advance', debit: Number(row.amount), party_type: 'worker', party_id: w.id }, { account_id: await bankLedger(q, ctx, row.bank_account_id), credit: Number(row.amount) }] })
      await patchRow(q, ctx, 'labor_advances', row.id, { voucher_id: vid })
    },
    async beforeSave(_q, _ctx, d, _l, existing) {
      if (existing?.voucher_id && Number(existing.amount) !== Number(d.amount)) throw E.locked('This advance is already posted; reverse its voucher to change the amount.')
    }
  })

  registerHooks('labor_payments', {
    async beforeSave(_q, _ctx, d, lines) {
      for (const l of lines.lines ?? []) l.net = (Number(l.wage) || 0) - (Number(l.advance) || 0)
      d.gross_total = (lines.lines ?? []).reduce((s, l) => s + (Number(l.wage) || 0), 0)
      d.advance_total = (lines.lines ?? []).reduce((s, l) => s + (Number(l.advance) || 0), 0)
      d.net_total = d.gross_total - d.advance_total
      if (d.period_from && d.period_to && daysBetween(d.period_from, d.period_to) < 0) throw E.validation('Period end is before period start.')
    },
    actions: {
      async generate(q, ctx, row) {
        const att = (await q
          .selectFrom('labor_attendance')
          .selectAll()
          .where('company_id', '=', ctx.companyId)
          .where('deleted_at', 'is', null)
          .where('project_id', '=', row.project_id)
          .where('date', '>=', row.period_from)
          .where('date', '<=', row.period_to)
          .where((eb: any) => eb.or([eb('labor_payment_id', 'is', null), eb('labor_payment_id', '=', row.id)]))
          .execute()) as Row[]
        const by = new Map<string, { days: number; ot: number; wage: number }>()
        for (const a of att) {
          const cur = by.get(a.worker_id) ?? { days: 0, ot: 0, wage: 0 }
          cur.days += a.status === 'present' ? 1 : a.status === 'half_day' ? 0.5 : 0
          cur.ot += Number(a.ot_hours || 0)
          cur.wage += Number(a.wage || 0)
          by.set(a.worker_id, cur)
        }
        await hardDeleteWhere(q, ctx, 'labor_payment_lines', { labor_payment_id: row.id })
        let gross = 0
        let adv = 0
        for (const [wid, v] of by) {
          const advances = (await findWhere(q, ctx, 'labor_advances', { worker_id: wid, recovered: false })).reduce((s, a) => s + Number(a.amount), 0)
          const a = Math.min(advances, v.wage)
          gross += v.wage
          adv += a
          await insertRow(q, ctx, 'labor_payment_lines', { labor_payment_id: row.id, worker_id: wid, days: v.days, ot_hours: v.ot, wage: v.wage, advance: a, net: v.wage - a })
        }
        await patchRow(q, ctx, 'labor_payments', row.id, { gross_total: gross, advance_total: adv, net_total: gross - adv })
        return { message: `${by.size} workers, ${att.length} attendance records loaded.` }
      },
      async post(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'labor_payment_lines', { labor_payment_id: row.id })
        if (!lines.length) throw E.rule('Generate the sheet from attendance first.')
        const gross = lines.reduce((s, l) => s + Number(l.wage || 0), 0)
        const adv = lines.reduce((s, l) => s + Number(l.advance || 0), 0)
        const vlines: any[] = [{ account: 'wip_labor', debit: gross }]
        if (adv) vlines.push({ account: 'labor_advance', credit: adv })
        if (gross - adv) vlines.push({ account_id: await bankLedger(q, ctx, row.bank_account_id), credit: gross - adv })
        const vid = await postVoucher(q, ctx, { date: row.period_to, type: 'payment', narration: `Labour wages ${row.code} (${row.period_from} – ${row.period_to})`, project_id: row.project_id, source_entity: 'labor_payments', source_id: row.id, lines: vlines })
        await q
          .updateTable('labor_attendance')
          .set({ labor_payment_id: row.id })
          .where('company_id', '=', ctx.companyId)
          .where('project_id', '=', row.project_id)
          .where('date', '>=', row.period_from)
          .where('date', '<=', row.period_to)
          .where('labor_payment_id', 'is', null)
          .execute()
        for (const l of lines) {
          let left = Number(l.advance || 0)
          if (left <= 0) continue
          for (const a of await findWhere(q, ctx, 'labor_advances', { worker_id: l.worker_id, recovered: false }, { field: 'date' })) {
            if (left <= 0) break
            if (Number(a.amount) <= left) {
              left -= Number(a.amount)
              await patchRow(q, ctx, 'labor_advances', a.id, { recovered: true })
            } else break
          }
        }
        await patchRow(q, ctx, 'labor_payments', row.id, { status: 'posted', voucher_id: vid, gross_total: gross, advance_total: adv, net_total: gross - adv })
        return { message: 'Wage sheet posted.' }
      }
    }
  })

  registerHooks('milestones', {
    async beforeSave(_q, _ctx, d) {
      if (Number(d.progress_pct) >= 100) {
        d.progress_pct = 100
        d.status = 'completed'
      } else if (Number(d.progress_pct) > 0 && d.status === 'not_started') d.status = 'in_progress'
      if (d.status !== 'completed' && d.planned_end && d.planned_end < todayISO() && Number(d.progress_pct) < 100) d.status = 'delayed'
    },
    async afterSave(q, ctx, row, _l, existing) {
      await recomputeProjectProgress(q, ctx, row.project_id)
      if (row.status === 'completed' && existing?.status !== 'completed' && row.triggers_demand && !row.demand_raised) await raiseDemands(q, ctx, row)
    },
    actions: {
      async complete_ms(q, ctx, row) {
        await patchRow(q, ctx, 'milestones', row.id, { status: 'completed', progress_pct: 100, actual_end: todayISO(), actual_start: row.actual_start ?? todayISO() })
        const n = row.triggers_demand ? await raiseDemands(q, ctx, { ...row, actual_end: todayISO() }) : 0
        await recomputeProjectProgress(q, ctx, row.project_id)
        return { message: row.triggers_demand ? `Milestone completed; ${n} customer installments are now due.` : 'Milestone completed.' }
      }
    }
  })

  registerHooks('floor_progress', {
    async beforeSave(_q, _ctx, d) {
      d.updated_on = todayISO()
    }
  })

  registerHooks('equipment_logs', {
    async afterSave(q, ctx, row) {
      if (row.kind === 'maintenance') {
        const eq = await findById(q, ctx, 'equipment', row.equipment_id)
        if (eq) await patchRow(q, ctx, 'equipment', eq.id, { next_service_date: addDays(row.date, 90), status: 'active' })
      }
      if (row.kind === 'breakdown') await patchRow(q, ctx, 'equipment', row.equipment_id, { status: 'maintenance' })
    }
  })

  registerHooks('snags', {
    async beforeSave(_q, _ctx, d) {
      if (['resolved', 'closed'].includes(d.status) && !d.closed_date) d.closed_date = todayISO()
    }
  })
}

/** Milestone-linked installments become due when the milestone completes. */
export async function raiseDemands(q: Q, ctx: Ctx, ms: Row): Promise<number> {
  const lines = (await findWhere(q, ctx, 'installments', { milestone_id: ms.id })).filter((l) => l.status === 'pending_milestone')
  const bookings = new Set<string>()
  for (const l of lines) {
    await patchRow(q, ctx, 'installments', l.id, { status: Number(l.paid || 0) > 0 ? 'partial' : 'due', due_date: ms.actual_end ?? todayISO() })
    bookings.add(l.booking_id)
  }
  for (const b of bookings) {
    const bk = await recomputeBooking(q, ctx, b)
    await notify(q, ctx, { kind: 'installment_due', title: `Milestone demand: ${ms.name} — booking ${bk.code}`, entity: 'bookings', record_id: b, due_date: todayISO(), dedupe_key: `ms:${ms.id}:${b}` })
  }
  await patchRow(q, ctx, 'milestones', ms.id, { demand_raised: true })
  return lines.length
}
