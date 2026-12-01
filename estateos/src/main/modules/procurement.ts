/** Procurement: requisition → RFQ/CS → PO → GRN → bill → payment, with approvals and 3-way match. */
import type { Row } from '@shared/ipc'
import { mulQty, percentOf } from '@shared/money'
import { computeBill } from '@shared/tax'
import { todayISO, addDays } from '@shared/bd'
import { E } from '../core/errors'
import { findWhere, insertRow, mustFind, patchRow, findById, type Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { registerHooks } from '../core/entity-service'
import { nextNumber } from '../core/series'
import { assertApprovedIfRequired } from '../core/approvals'
import { audit } from '../core/audit'
import { postVoucher, reverseVoucher, bankLedger } from './ledger'
import { addMove } from './inventory'
import { registerChequeIssued } from './cheques'

export function registerProcurement(): void {
  registerHooks('requisitions', {
    async beforeSave(_q, _ctx, d, lines) {
      for (const l of lines.lines ?? []) l.amount = mulQty(Number(l.qty) || 0, Number(l.est_rate) || 0)
      d.est_total = (lines.lines ?? []).reduce((s, l) => s + (l.amount || 0), 0)
    },
    actions: {
      async to_po(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'requisition_lines', { requisition_id: row.id })
        const vendor = (await findWhere(q, ctx, 'vendors', { is_active: true }))[0]
        if (!vendor) throw E.rule('Create a vendor first.')
        const store = row.store_id ?? (await findWhere(q, ctx, 'stores', { project_id: row.project_id }))[0]?.id ?? (await findWhere(q, ctx, 'stores', {}))[0]?.id
        if (!store) throw E.rule('Create a store first.')
        const po = await insertRow(q, ctx, 'purchase_orders', {
          code: await nextNumber(q, ctx, 'purchase_orders'),
          date: todayISO(),
          vendor_id: vendor.id,
          project_id: row.project_id,
          store_id: store,
          requisition_id: row.id,
          delivery_date: row.required_by,
          status: 'draft',
          terms: 'Delivery at site. Payment within 30 days of bill. Goods subject to inspection.'
        })
        let sub = 0
        for (const l of lines) {
          const amount = mulQty(Number(l.qty), Number(l.est_rate) || 0)
          sub += amount
          await insertRow(q, ctx, 'po_lines', { po_id: po.id, item_id: l.item_id, qty: l.qty, rate: l.est_rate || 0, vat_pct: 0, amount, received_qty: 0, billed_qty: 0 })
        }
        await patchRow(q, ctx, 'purchase_orders', po.id, { subtotal: sub, vat_amount: 0, total: sub })
        await patchRow(q, ctx, 'requisitions', row.id, { status: 'ordered' })
        return { message: `Purchase order ${po.code} created. Choose the vendor and confirm rates.`, openEntity: 'purchase_orders', openId: po.id }
      },
      async to_rfq(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'requisition_lines', { requisition_id: row.id })
        const vendors = (await findWhere(q, ctx, 'vendors', { is_active: true, category: 'material' })).slice(0, 3)
        const cs = await insertRow(q, ctx, 'quotations', { code: await nextNumber(q, ctx, 'quotations'), date: todayISO(), title: `Quotations for ${row.code}`, project_id: row.project_id, requisition_id: row.id, status: 'open' })
        for (const v of vendors.length ? vendors : [null]) {
          for (const l of lines) {
            if (!v) continue
            await insertRow(q, ctx, 'quotation_lines', { quotation_id: cs.id, vendor_id: v.id, item_id: l.item_id, qty: l.qty, rate: l.est_rate || 0, amount: mulQty(Number(l.qty), Number(l.est_rate) || 0), delivery_days: 7, selected: false })
          }
        }
        return { message: `Comparative statement ${cs.code} created. Enter each vendor's rate.`, openEntity: 'quotations', openId: cs.id }
      }
    }
  })

  registerHooks('quotations', {
    async beforeSave(_q, _ctx, _d, lines) {
      for (const l of lines.lines ?? []) l.amount = mulQty(Number(l.qty) || 0, Number(l.rate) || 0)
    },
    actions: {
      async auto_select(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'quotation_lines', { quotation_id: row.id })
        const best = new Map<string, Row>()
        for (const l of lines) {
          const b = best.get(l.item_id)
          if (!b || Number(l.rate) < Number(b.rate)) best.set(l.item_id, l)
        }
        for (const l of lines) await patchRow(q, ctx, 'quotation_lines', l.id, { selected: best.get(l.item_id)?.id === l.id })
        await patchRow(q, ctx, 'quotations', row.id, { status: 'evaluated' })
        return { message: 'Lowest rate selected for each item.' }
      },
      async to_po(q, ctx, row) {
        const lines = (await findWhere(q, ctx, 'quotation_lines', { quotation_id: row.id })).filter((l) => l.selected)
        if (!lines.length) throw E.rule('Tick at least one selected quote (or use "Select lowest rates").')
        const req = row.requisition_id ? await findById(q, ctx, 'requisitions', row.requisition_id) : null
        const store = req?.store_id ?? (await findWhere(q, ctx, 'stores', { project_id: row.project_id }))[0]?.id ?? (await findWhere(q, ctx, 'stores', {}))[0]?.id
        if (!store) throw E.rule('Create a store first.')
        const byVendor = new Map<string, Row[]>()
        for (const l of lines) byVendor.set(l.vendor_id, [...(byVendor.get(l.vendor_id) ?? []), l])
        const codes: string[] = []
        let firstId = ''
        for (const [vendorId, vl] of byVendor) {
          const po = await insertRow(q, ctx, 'purchase_orders', { code: await nextNumber(q, ctx, 'purchase_orders'), date: todayISO(), vendor_id: vendorId, project_id: row.project_id ?? req?.project_id, store_id: store, requisition_id: row.requisition_id, quotation_id: row.id, delivery_date: addDays(todayISO(), Math.max(...vl.map((x) => Number(x.delivery_days) || 7))), status: 'draft', terms: 'As per comparative statement ' + row.code })
          let sub = 0
          for (const l of vl) {
            sub += l.amount
            await insertRow(q, ctx, 'po_lines', { po_id: po.id, item_id: l.item_id, qty: l.qty, rate: l.rate, vat_pct: 0, amount: l.amount, received_qty: 0, billed_qty: 0 })
          }
          await patchRow(q, ctx, 'purchase_orders', po.id, { subtotal: sub, vat_amount: 0, total: sub })
          codes.push(po.code)
          firstId ||= po.id
        }
        await patchRow(q, ctx, 'quotations', row.id, { status: 'closed' })
        if (req) await patchRow(q, ctx, 'requisitions', req.id, { status: 'ordered' })
        return { message: `Created ${codes.join(', ')}.`, openEntity: 'purchase_orders', openId: firstId }
      }
    }
  })

  registerHooks('purchase_orders', {
    async beforeSave(_q, _ctx, d, lines) {
      let sub = 0
      let vat = 0
      for (const l of lines.lines ?? []) {
        l.amount = mulQty(Number(l.qty) || 0, Number(l.rate) || 0)
        sub += l.amount
        vat += percentOf(l.amount, Number(l.vat_pct) || 0)
        l.received_qty ??= 0
        l.billed_qty ??= 0
      }
      d.subtotal = sub
      d.vat_amount = vat
      d.total = sub + vat - (Number(d.discount) || 0)
    },
    actions: {
      async approve_direct(q, ctx, row) {
        await assertApprovedIfRequired(q, ctx, 'purchase_orders', row)
        await patchRow(q, ctx, 'purchase_orders', row.id, { status: 'approved' })
        await audit(q, ctx, 'approve', 'purchase_orders', row.id, `Approved PO ${row.code}`)
        return { message: 'Purchase order approved.' }
      },
      async to_grn(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'po_lines', { po_id: row.id })
        const open = lines.filter((l) => Number(l.qty) - Number(l.received_qty || 0) > 0)
        if (!open.length) throw E.rule('Everything on this PO has already been received.')
        const grn = await insertRow(q, ctx, 'grns', { code: await nextNumber(q, ctx, 'grns'), date: todayISO(), po_id: row.id, vendor_id: row.vendor_id, project_id: row.project_id, store_id: row.store_id, status: 'draft' })
        let total = 0
        for (const l of open) {
          const qty = Math.round((Number(l.qty) - Number(l.received_qty || 0)) * 10000) / 10000
          const amount = mulQty(qty, Number(l.rate))
          total += amount
          await insertRow(q, ctx, 'grn_lines', { grn_id: grn.id, po_line_id: l.id, item_id: l.item_id, qty, rate: l.rate, amount })
        }
        await patchRow(q, ctx, 'grns', grn.id, { total })
        return { message: `GRN ${grn.code} prepared with the pending quantities. Adjust and post.`, openEntity: 'grns', openId: grn.id }
      },
      async close(q, ctx, row) {
        await patchRow(q, ctx, 'purchase_orders', row.id, { status: 'closed' })
        return { message: 'PO closed.' }
      }
    }
  })

  registerHooks('grns', {
    async beforeSave(_q, _ctx, d, lines) {
      for (const l of lines.lines ?? []) l.amount = mulQty(Number(l.qty) || 0, Number(l.rate) || 0)
      d.total = (lines.lines ?? []).reduce((s, l) => s + (l.amount || 0), 0)
    },
    actions: {
      async post(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'grn_lines', { grn_id: row.id })
        if (!lines.length) throw E.rule('Add received items before posting.')
        let total = 0
        for (const l of lines) {
          if (Number(l.qty) <= 0) continue
          if (l.po_line_id) {
            const pl = await mustFind(q, ctx, 'po_lines', l.po_line_id)
            const after = Number(pl.received_qty || 0) + Number(l.qty)
            if (after > Number(pl.qty) * 1.05 + 1e-9) {
              const it = await mustFind(q, ctx, 'items', l.item_id)
              throw E.rule(`Received quantity of ${it.name} exceeds the PO quantity by more than 5%.`)
            }
            await patchRow(q, ctx, 'po_lines', pl.id, { received_qty: after })
          }
          total += await addMove(q, ctx, { date: row.date, item_id: l.item_id, store_id: row.store_id, project_id: row.project_id, qty_in: Number(l.qty), rate: Number(l.rate), source_entity: 'grns', source_id: row.id, source_code: row.code })
        }
        const voucherId = total
          ? await postVoucher(q, ctx, { date: row.date, type: 'journal', narration: `Goods received ${row.code}`, project_id: row.project_id, source_entity: 'grns', source_id: row.id, lines: [{ account: 'inventory', debit: total }, { account: 'grni', credit: total, party_type: 'vendor', party_id: row.vendor_id }] })
          : null
        await patchRow(q, ctx, 'grns', row.id, { status: 'posted', total, voucher_id: voucherId })
        if (row.po_id) {
          const pls = await findWhere(q, ctx, 'po_lines', { po_id: row.po_id })
          const full = pls.every((p) => Number(p.received_qty || 0) + 1e-9 >= Number(p.qty))
          await patchRow(q, ctx, 'purchase_orders', row.po_id, { status: full ? 'received' : 'partially_received' })
        }
        await audit(q, ctx, 'post', 'grns', row.id, `Posted GRN ${row.code}`)
        return { message: 'Goods received into stock.' }
      },
      async to_bill(q, ctx, row) {
        if (row.billed) throw E.rule('A bill already exists for this GRN.')
        const lines = await findWhere(q, ctx, 'grn_lines', { grn_id: row.id })
        const vendor = await mustFind(q, ctx, 'vendors', row.vendor_id)
        const bill = await insertRow(q, ctx, 'purchase_bills', { code: await nextNumber(q, ctx, 'purchase_bills'), date: todayISO(), vendor_id: row.vendor_id, project_id: row.project_id, po_id: row.po_id, grn_id: row.id, due_date: addDays(todayISO(), Number(vendor.payment_terms_days || 30)), status: 'draft', vds_pct: 0, ait_pct: 0 })
        let sub = 0
        for (const l of lines) {
          const pl = l.po_line_id ? await findById(q, ctx, 'po_lines', l.po_line_id) : null
          sub += l.amount
          await insertRow(q, ctx, 'bill_lines', { bill_id: bill.id, item_id: l.item_id, grn_line_id: l.id, qty: l.qty, rate: l.rate, vat_pct: pl?.vat_pct ?? 0, amount: l.amount })
        }
        const c = computeBill(lines.map((l) => ({ qty: l.qty, rate: l.rate, vat_pct: 0 })))
        await patchRow(q, ctx, 'purchase_bills', bill.id, { subtotal: c.subtotal, vat_amount: c.vat, total: c.total, payable: c.payable, paid_amount: 0, match_status: 'Matched' })
        await patchRow(q, ctx, 'grns', row.id, { billed: true })
        void sub
        return { message: `Bill ${bill.code} created from GRN. Enter the vendor bill number and taxes.`, openEntity: 'purchase_bills', openId: bill.id }
      }
    }
  })

  registerHooks('purchase_bills', {
    async beforeSave(q, ctx, d, lines) {
      for (const l of lines.lines ?? []) l.amount = mulQty(Number(l.qty) || 0, Number(l.rate) || 0)
      const c = computeBill((lines.lines ?? []).map((l) => ({ qty: Number(l.qty) || 0, rate: Number(l.rate) || 0, vat_pct: Number(l.vat_pct) || 0 })), Number(d.vds_pct) || 0, Number(d.ait_pct) || 0)
      d.subtotal = c.subtotal
      d.vat_amount = c.vat
      d.total = c.total
      d.vds_amount = c.vds
      d.ait_amount = c.ait
      d.payable = c.payable
      d.paid_amount ??= 0
      d.match_status = await matchStatus(q, ctx, lines.lines ?? [])
    },
    actions: {
      async post(q, ctx, row) {
        await assertApprovedIfRequired(q, ctx, 'purchase_bills', row)
        const lines = await findWhere(q, ctx, 'bill_lines', { bill_id: row.id })
        if (!lines.length) throw E.rule('Add bill lines before posting.')
        const ms = await matchStatus(q, ctx, lines)
        if (ms.startsWith('Over')) throw E.rule(`3-way match failed: ${ms}. Billed quantity is more than received.`)
        const vlines: any[] = []
        for (const l of lines) {
          const vat = percentOf(l.amount, Number(l.vat_pct) || 0)
          const gross = l.amount + vat
          if (l.grn_line_id) {
            vlines.push({ account: 'grni', debit: l.amount, party_type: 'vendor', party_id: row.vendor_id, memo: l.description })
            if (vat) vlines.push({ account: 'wip_material', debit: vat, memo: 'VAT on purchase (non-creditable)' })
            const gl = await findById(q, ctx, 'grn_lines', l.grn_line_id)
            if (gl?.po_line_id) {
              const pl = await mustFind(q, ctx, 'po_lines', gl.po_line_id)
              await patchRow(q, ctx, 'po_lines', pl.id, { billed_qty: Number(pl.billed_qty || 0) + Number(l.qty) })
            }
          } else if (l.account_id) vlines.push({ account_id: l.account_id, debit: gross, memo: l.description })
          else vlines.push({ account: 'wip_material', debit: gross, memo: l.description ?? 'Direct site purchase' })
        }
        vlines.push({ account: 'ap_vendors', credit: row.payable, party_type: 'vendor', party_id: row.vendor_id })
        if (row.vds_amount) vlines.push({ account: 'vat_payable', credit: row.vds_amount, memo: 'VAT deducted at source' })
        if (row.ait_amount) vlines.push({ account: 'ait_payable', credit: row.ait_amount, memo: 'AIT deducted at source' })
        const voucherId = await postVoucher(q, ctx, { date: row.date, type: 'purchase', narration: `Purchase bill ${row.code}${row.bill_no ? ' (vendor bill ' + row.bill_no + ')' : ''}`, project_id: row.project_id, source_entity: 'purchase_bills', source_id: row.id, lines: vlines })
        await patchRow(q, ctx, 'purchase_bills', row.id, { status: 'posted', voucher_id: voucherId, match_status: ms })
        await audit(q, ctx, 'post', 'purchase_bills', row.id, `Posted purchase bill ${row.code}`)
        return { message: 'Bill posted to the ledger.' }
      },
      async pay(q, ctx, row) {
        const due = Number(row.payable) - Number(row.paid_amount || 0)
        if (due <= 0) throw E.rule('This bill is already fully paid.')
        const bank = (await findWhere(q, ctx, 'bank_accounts', { is_active: true }))[0]
        const p = await insertRow(q, ctx, 'vendor_payments', { code: await nextNumber(q, ctx, 'vendor_payments'), date: todayISO(), vendor_id: row.vendor_id, bill_id: row.id, project_id: row.project_id, amount: due, method: 'bank_transfer', bank_account_id: bank?.id, status: 'draft' })
        return { message: 'Payment prepared. Check the details and post it.', openEntity: 'vendor_payments', openId: p.id }
      },
      async reverse(q, ctx, row) {
        if (Number(row.paid_amount || 0) > 0) throw E.rule('Reverse the payments against this bill first.')
        if (row.voucher_id) await reverseVoucher(q, ctx, row.voucher_id, todayISO(), 'Bill reversal')
        await patchRow(q, ctx, 'purchase_bills', row.id, { status: 'cancelled' })
        return { message: 'Bill reversed.' }
      }
    }
  })

  registerHooks('vendor_payments', {
    async beforeSave(q, ctx, d) {
      if (d.bill_id) {
        const b = await findById(q, ctx, 'purchase_bills', d.bill_id)
        if (b && b.vendor_id !== d.vendor_id) throw E.validation('The selected bill belongs to another vendor.')
      }
    },
    actions: {
      async post(q, ctx, row) {
        await assertApprovedIfRequired(q, ctx, 'vendor_payments', row)
        if (row.bill_id) {
          const b = await mustFind(q, ctx, 'purchase_bills', row.bill_id)
          const due = Number(b.payable) - Number(b.paid_amount || 0)
          if (row.amount > due) throw E.rule(`Payment exceeds the bill balance (${due / 100}).`)
        }
        const voucherId = await postVoucher(q, ctx, {
          date: row.date,
          type: 'payment',
          narration: `Payment to vendor ${row.code}${row.reference ? ' · ' + row.reference : ''}`,
          project_id: row.project_id,
          source_entity: 'vendor_payments',
          source_id: row.id,
          lines: [
            { account: 'ap_vendors', debit: row.amount, party_type: 'vendor', party_id: row.vendor_id },
            { account_id: await bankLedger(q, ctx, row.bank_account_id), credit: row.amount }
          ]
        })
        if (row.bill_id) {
          const b = await mustFind(q, ctx, 'purchase_bills', row.bill_id)
          const paid = Number(b.paid_amount || 0) + row.amount
          await patchRow(q, ctx, 'purchase_bills', b.id, { paid_amount: paid, status: paid >= Number(b.payable) ? 'paid' : 'partially_paid' })
        }
        if (row.method === 'cheque' && row.cheque_no) await registerChequeIssued(q, ctx, row, 'vendors', row.vendor_id, 'vendor_payments')
        await patchRow(q, ctx, 'vendor_payments', row.id, { status: 'posted', voucher_id: voucherId })
        await audit(q, ctx, 'post', 'vendor_payments', row.id, `Posted vendor payment ${row.code}`)
        return { message: 'Payment posted.' }
      },
      async reverse(q, ctx, row) {
        if (row.voucher_id) await reverseVoucher(q, ctx, row.voucher_id, todayISO(), 'Payment reversal')
        if (row.bill_id) {
          const b = await mustFind(q, ctx, 'purchase_bills', row.bill_id)
          const paid = Math.max(0, Number(b.paid_amount || 0) - row.amount)
          await patchRow(q, ctx, 'purchase_bills', b.id, { paid_amount: paid, status: paid === 0 ? 'posted' : 'partially_paid' })
        }
        await patchRow(q, ctx, 'vendor_payments', row.id, { status: 'cancelled' })
        return { message: 'Payment reversed.' }
      }
    }
  })

  registerHooks('purchase_returns', {
    async beforeSave(_q, _ctx, d, lines) {
      for (const l of lines.lines ?? []) l.amount = mulQty(Number(l.qty) || 0, Number(l.rate) || 0)
      d.total = (lines.lines ?? []).reduce((s, l) => s + (l.amount || 0), 0)
    },
    actions: {
      async post(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'purchase_return_lines', { return_id: row.id })
        let total = 0
        const { stockBalance } = await import('./inventory')
        for (const l of lines) {
          const b = await stockBalance(q, ctx, l.item_id, row.store_id)
          if (b.qty + 1e-9 < Number(l.qty)) throw E.rule('Not enough stock to return.')
          total += await addMove(q, ctx, { date: row.date, item_id: l.item_id, store_id: row.store_id, project_id: row.project_id, qty_out: Number(l.qty), rate: Number(l.rate), source_entity: 'purchase_returns', source_id: row.id, source_code: row.code })
        }
        const voucherId = total
          ? await postVoucher(q, ctx, { date: row.date, type: 'debit_note', narration: `Purchase return ${row.code}`, project_id: row.project_id, source_entity: 'purchase_returns', source_id: row.id, lines: [{ account: 'ap_vendors', debit: total, party_type: 'vendor', party_id: row.vendor_id }, { account: 'inventory', credit: total }] })
          : null
        await patchRow(q, ctx, 'purchase_returns', row.id, { status: 'posted', total, voucher_id: voucherId })
        return { message: 'Return posted (debit note to vendor).' }
      }
    }
  })
}

async function matchStatus(q: Q, ctx: Ctx, lines: Row[]): Promise<string> {
  let linked = 0
  for (const l of lines) {
    if (!l.grn_line_id) continue
    linked++
    const gl = await findById(q, ctx, 'grn_lines', l.grn_line_id)
    if (gl && Number(l.qty) > Number(gl.qty) + 1e-9) return `Over-billed: ${l.qty} > ${gl.qty} received`
    if (gl && Number(l.rate) !== Number(gl.rate)) return 'Rate differs from PO/GRN'
  }
  return linked ? 'Matched' : 'No GRN (direct bill)'
}
