/** Multi-store inventory: stock ledger, weighted-average valuation, issue/transfer/adjustment/count postings. */
import type { Row } from '@shared/ipc'
import { mulQty } from '@shared/money'
import { E } from '../core/errors'
import { findWhere, insertRow, mustFind, patchRow, type Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { registerHooks, runHookAction } from '../core/entity-service'
import { postVoucher } from './ledger'
import { audit } from '../core/audit'

export async function stockBalance(q: Q, ctx: Ctx, itemId: string, storeId?: string | null): Promise<{ qty: number; value: number }> {
  let qb: any = q
    .selectFrom('stock_moves')
    .select((eb: any) => [eb.fn.sum('qty_in').as('qi'), eb.fn.sum('qty_out').as('qo'), eb.fn.sum('value').as('v')])
    .where('company_id', '=', ctx.companyId)
    .where('deleted_at', 'is', null)
    .where('item_id', '=', itemId)
  if (storeId) qb = qb.where('store_id', '=', storeId)
  const r = await qb.executeTakeFirst()
  const qty = Math.round((Number(r?.qi ?? 0) - Number(r?.qo ?? 0)) * 10000) / 10000
  return { qty, value: Number(r?.v ?? 0) }
}

/** Weighted average cost per unit (paisa) in a store; falls back to the item's standard rate. */
export async function avgCost(q: Q, ctx: Ctx, itemId: string, storeId: string): Promise<number> {
  const b = await stockBalance(q, ctx, itemId, storeId)
  if (b.qty > 0 && b.value > 0) return Math.round(b.value / b.qty)
  const it = await mustFind(q, ctx, 'items', itemId)
  return Number(it.standard_rate || 0)
}

export interface Move {
  date: string
  item_id: string
  store_id: string
  project_id?: string | null
  qty_in?: number
  qty_out?: number
  rate: number
  source_entity: string
  source_id: string
  source_code?: string
  floor?: number | null
}

export async function addMove(q: Q, ctx: Ctx, m: Move): Promise<number> {
  const qin = m.qty_in ?? 0
  const qout = m.qty_out ?? 0
  const value = qin > 0 ? mulQty(qin, m.rate) : -mulQty(qout, m.rate)
  await insertRow(q, ctx, 'stock_moves', { ...m, qty_in: qin, qty_out: qout, value })
  return Math.abs(value)
}

async function requireQty(q: Q, ctx: Ctx, itemId: string, storeId: string, qty: number): Promise<void> {
  const b = await stockBalance(q, ctx, itemId, storeId)
  if (b.qty + 1e-9 < qty) {
    const it = await mustFind(q, ctx, 'items', itemId)
    throw E.rule(`Not enough stock of ${it.name}: available ${b.qty} ${it.uom}, required ${qty}.`)
  }
}

function sumLines(lines: Row[], field = 'amount'): number {
  return lines.reduce((s, l) => s + Number(l[field] || 0), 0)
}

export function registerInventory(): void {
  // ---------------- material issue
  registerHooks('material_issues', {
    async beforeSave(q, ctx, d, lines) {
      for (const l of lines.lines ?? []) {
        l.rate = d.store_id && l.item_id ? await avgCost(q, ctx, l.item_id, d.store_id) : 0
        l.amount = mulQty(Number(l.qty) || 0, l.rate)
      }
      d.total = sumLines(lines.lines ?? [])
    },
    actions: {
      async post(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'issue_lines', { issue_id: row.id })
        if (!lines.length) throw E.rule('Add at least one item before posting.')
        let total = 0
        for (const l of lines) {
          await requireQty(q, ctx, l.item_id, row.store_id, Number(l.qty))
          const rate = await avgCost(q, ctx, l.item_id, row.store_id)
          const v = await addMove(q, ctx, { date: row.date, item_id: l.item_id, store_id: row.store_id, project_id: row.project_id, qty_out: Number(l.qty), rate, source_entity: 'material_issues', source_id: row.id, source_code: row.code, floor: row.floor })
          await patchRow(q, ctx, 'issue_lines', l.id, { rate, amount: v })
          total += v
          if (row.boq_item_id) {
            const boq = await mustFind(q, ctx, 'boq_items', row.boq_item_id)
            await patchRow(q, ctx, 'boq_items', boq.id, { actual_cost: Number(boq.actual_cost || 0) + v })
          }
        }
        let voucherId: string | null = null
        if (total > 0)
          voucherId = await postVoucher(q, ctx, {
            date: row.date,
            type: 'journal',
            narration: `Material issue ${row.code} to site${row.floor !== null && row.floor !== undefined ? ` (floor ${row.floor})` : ''}`,
            project_id: row.project_id,
            source_entity: 'material_issues',
            source_id: row.id,
            lines: [
              { account: 'wip_material', debit: total },
              { account: 'inventory', credit: total }
            ]
          })
        await patchRow(q, ctx, 'material_issues', row.id, { status: 'posted', total, voucher_id: voucherId })
        await audit(q, ctx, 'post', 'material_issues', row.id, `Posted material issue ${row.code}`)
        return { message: 'Issue posted and stock reduced.' }
      }
    }
  })

  // ---------------- store transfer (no GL impact; value moves between stores at average cost)
  registerHooks('stock_transfers', {
    async beforeSave(_q, _ctx, d) {
      if (d.from_store_id && d.from_store_id === d.to_store_id) throw E.validation('From and To store must be different.')
    },
    actions: {
      async post(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'transfer_lines', { transfer_id: row.id })
        if (!lines.length) throw E.rule('Add at least one item before posting.')
        const toStore = await mustFind(q, ctx, 'stores', row.to_store_id)
        const fromStore = await mustFind(q, ctx, 'stores', row.from_store_id)
        for (const l of lines) {
          await requireQty(q, ctx, l.item_id, row.from_store_id, Number(l.qty))
          const rate = await avgCost(q, ctx, l.item_id, row.from_store_id)
          await addMove(q, ctx, { date: row.date, item_id: l.item_id, store_id: row.from_store_id, project_id: fromStore.project_id, qty_out: Number(l.qty), rate, source_entity: 'stock_transfers', source_id: row.id, source_code: row.code })
          await addMove(q, ctx, { date: row.date, item_id: l.item_id, store_id: row.to_store_id, project_id: toStore.project_id, qty_in: Number(l.qty), rate, source_entity: 'stock_transfers', source_id: row.id, source_code: row.code })
        }
        await patchRow(q, ctx, 'stock_transfers', row.id, { status: 'posted' })
        await audit(q, ctx, 'post', 'stock_transfers', row.id, `Posted store transfer ${row.code}`)
        return { message: 'Transfer posted.' }
      }
    }
  })

  // ---------------- adjustment / wastage / opening stock
  registerHooks('stock_adjustments', {
    async beforeSave(q, ctx, d, lines) {
      for (const l of lines.lines ?? []) {
        const qty = Number(l.qty) || 0
        if (qty < 0 && d.store_id && l.item_id) l.rate = await avgCost(q, ctx, l.item_id, d.store_id)
        l.amount = mulQty(Math.abs(qty), Number(l.rate) || 0) * Math.sign(qty)
      }
      d.total = sumLines(lines.lines ?? [])
    },
    actions: {
      async post(q, ctx, row) {
        const lines = await findWhere(q, ctx, 'adjustment_lines', { adjustment_id: row.id })
        if (!lines.length) throw E.rule('Add at least one item before posting.')
        let plus = 0
        let minus = 0
        for (const l of lines) {
          const qty = Number(l.qty)
          if (qty < 0) {
            await requireQty(q, ctx, l.item_id, row.store_id, -qty)
            const rate = await avgCost(q, ctx, l.item_id, row.store_id)
            minus += await addMove(q, ctx, { date: row.date, item_id: l.item_id, store_id: row.store_id, project_id: row.project_id, qty_out: -qty, rate, source_entity: 'stock_adjustments', source_id: row.id, source_code: row.code })
          } else if (qty > 0) {
            const rate = Number(l.rate) || (await avgCost(q, ctx, l.item_id, row.store_id))
            plus += await addMove(q, ctx, { date: row.date, item_id: l.item_id, store_id: row.store_id, project_id: row.project_id, qty_in: qty, rate, source_entity: 'stock_adjustments', source_id: row.id, source_code: row.code })
          }
        }
        const contra = row.reason === 'opening' ? 'opening_equity' : row.reason === 'site_return' ? 'wip_material' : 'wastage'
        const vlines = []
        if (plus) vlines.push({ account: 'inventory', debit: plus }, { account: contra, credit: plus })
        if (minus) vlines.push({ account: contra, debit: minus }, { account: 'inventory', credit: minus })
        const voucherId = vlines.length
          ? await postVoucher(q, ctx, { date: row.date, type: row.reason === 'opening' ? 'opening' : 'journal', narration: `Stock adjustment ${row.code} (${String(row.reason).replace(/_/g, ' ')})`, project_id: row.project_id, source_entity: 'stock_adjustments', source_id: row.id, lines: vlines })
          : null
        await patchRow(q, ctx, 'stock_adjustments', row.id, { status: 'posted', total: plus - minus, voucher_id: voucherId })
        await audit(q, ctx, 'post', 'stock_adjustments', row.id, `Posted stock adjustment ${row.code}`)
        return { message: 'Adjustment posted.' }
      }
    }
  })

  // ---------------- physical count
  registerHooks('stock_counts', {
    async beforeSave(_q, _ctx, _d, lines) {
      for (const l of lines.lines ?? []) l.difference = Math.round(((Number(l.counted_qty) || 0) - (Number(l.system_qty) || 0)) * 10000) / 10000
    },
    actions: {
      async load(q, ctx, row) {
        const moves = (await q
          .selectFrom('stock_moves')
          .select((eb: any) => ['item_id', eb.fn.sum('qty_in').as('qi'), eb.fn.sum('qty_out').as('qo')])
          .where('company_id', '=', ctx.companyId)
          .where('deleted_at', 'is', null)
          .where('store_id', '=', row.store_id)
          .groupBy('item_id')
          .execute()) as Row[]
        await q.deleteFrom('count_lines').where('count_id', '=', row.id).execute()
        for (const m of moves) {
          const sys = Math.round((Number(m.qi) - Number(m.qo)) * 10000) / 10000
          if (sys === 0) continue
          await insertRow(q, ctx, 'count_lines', { count_id: row.id, item_id: m.item_id, system_qty: sys, counted_qty: sys, difference: 0 })
        }
        return { message: `Loaded ${moves.length} items. Enter counted quantities and post.` }
      },
      async post(q, ctx, row) {
        const lines = (await findWhere(q, ctx, 'count_lines', { count_id: row.id })).filter((l) => Number(l.difference) !== 0)
        const adj = await insertRow(q, ctx, 'stock_adjustments', { code: `${row.code}-ADJ`, date: row.date, store_id: row.store_id, reason: 'count_difference', status: 'draft', notes: `From physical count ${row.code}` })
        for (const l of lines) {
          const rate = await avgCost(q, ctx, l.item_id, row.store_id)
          await insertRow(q, ctx, 'adjustment_lines', { adjustment_id: adj.id, item_id: l.item_id, qty: Number(l.difference), rate, amount: mulQty(Math.abs(Number(l.difference)), rate) * Math.sign(Number(l.difference)) })
        }
        await patchRow(q, ctx, 'stock_counts', row.id, { status: 'posted' })
        if (lines.length) {
          await runHookAction(q, ctx, 'stock_adjustments', adj.id, 'post')
        }
        return { message: lines.length ? `${lines.length} differences posted as adjustment ${adj.code}.` : 'No differences — count closed.' }
      }
    }
  })
}
