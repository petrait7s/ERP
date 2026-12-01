/** Notifications and the alert scanner (installments due, overdue, permit expiry, low stock, cheques, holds). */
import type { Row } from '@shared/ipc'
import { addDays, todayISO } from '@shared/bd'
import { formatMoney } from '@shared/money'
import { insertRow, type Q } from './repo'
import type { Ctx } from './context'
import { getSettings } from './settings'

export async function notify(q: Q, ctx: Ctx, n: { user_id?: string | null; kind: string; title: string; body?: string; entity?: string; record_id?: string; due_date?: string; dedupe_key?: string }): Promise<boolean> {
  if (n.dedupe_key) {
    const ex = await q.selectFrom('notifications').select(['id']).where('company_id', '=', ctx.companyId).where('dedupe_key', '=', n.dedupe_key).executeTakeFirst()
    if (ex) return false
  }
  await insertRow(q, ctx, 'notifications', { ...n, is_read: false })
  return true
}

export async function scanAlerts(q: Q, ctx: Ctx): Promise<number> {
  const s = await getSettings(q, ctx, ['alerts.dueDays', 'alerts.permitDays'])
  const today = todayISO()
  const soon = addDays(today, Number(s['alerts.dueDays'] ?? 7))
  let created = 0
  const cid = ctx.companyId

  // Installments due soon / overdue (active bookings only)
  const inst = (await q
    .selectFrom('installments as i')
    .innerJoin('bookings as b', 'b.id', 'i.booking_id')
    .innerJoin('customers as c', 'c.id', 'b.customer_id')
    .select(['i.id', 'i.title', 'i.due_date', 'i.amount', 'i.paid', 'i.waived', 'b.id as booking_id', 'b.code as booking_code', 'c.name as customer'])
    .where('i.company_id', '=', cid)
    .where('i.deleted_at', 'is', null)
    .where('b.deleted_at', 'is', null)
    .where('b.status', '=', 'active')
    .where('i.status', 'in', ['due', 'partial'])
    .where('i.due_date', '<=', soon)
    .execute()) as Row[]
  for (const r of inst) {
    const out = Number(r.amount) - Number(r.paid) - Number(r.waived)
    if (out <= 0) continue
    const overdue = r.due_date < today
    const ok = await notify(q, ctx, {
      kind: overdue ? 'overdue' : 'installment_due',
      title: `${overdue ? 'Overdue' : 'Due'}: ${r.customer} — ${formatMoney(out)}`,
      body: `${r.booking_code} · ${r.title} · due ${r.due_date}`,
      entity: 'bookings',
      record_id: r.booking_id,
      due_date: r.due_date,
      dedupe_key: `${overdue ? 'od' : 'due'}:${r.id}:${overdue ? today.slice(0, 7) : r.due_date}`
    })
    if (ok) created++
  }

  // Permits expiring
  const permitSoon = addDays(today, Number(s['alerts.permitDays'] ?? 30))
  const permits = (await q.selectFrom('permits').select(['id', 'permit_type', 'expiry_date', 'authority']).where('company_id', '=', cid).where('deleted_at', 'is', null).where('expiry_date', 'is not', null).where('expiry_date', '<=', permitSoon).where('status', '<>', 'expired').execute()) as Row[]
  for (const p of permits) {
    if (await notify(q, ctx, { kind: 'permit_expiry', title: `Permit expiring: ${p.permit_type}`, body: `${String(p.authority).toUpperCase()} · expires ${p.expiry_date}`, entity: 'permits', record_id: p.id, due_date: p.expiry_date, dedupe_key: `permit:${p.id}:${p.expiry_date}` })) created++
  }

  // Document expiry
  const docs = (await q.selectFrom('documents').select(['id', 'title', 'expiry_date', 'entity', 'record_id']).where('company_id', '=', cid).where('deleted_at', 'is', null).where('expiry_date', 'is not', null).where('expiry_date', '<=', permitSoon).execute()) as Row[]
  for (const d of docs) {
    if (await notify(q, ctx, { kind: 'document_expiry', title: `Document expiring: ${d.title}`, body: `Expires ${d.expiry_date}`, entity: d.entity, record_id: d.record_id, due_date: d.expiry_date, dedupe_key: `doc:${d.id}:${d.expiry_date}` })) created++
  }

  // Low stock
  const stock = (await q
    .selectFrom('stock_moves as m')
    .innerJoin('items as it', 'it.id', 'm.item_id')
    .select((eb: any) => ['it.id', 'it.name', 'it.reorder_level', 'it.uom', eb.fn.sum('m.qty_in').as('qin'), eb.fn.sum('m.qty_out').as('qout')])
    .where('m.company_id', '=', cid)
    .where('m.deleted_at', 'is', null)
    .where('it.reorder_level', '>', 0)
    .groupBy(['it.id', 'it.name', 'it.reorder_level', 'it.uom'])
    .execute()) as Row[]
  for (const r of stock) {
    const bal = Number(r.qin) - Number(r.qout)
    if (bal <= Number(r.reorder_level)) {
      if (await notify(q, ctx, { kind: 'low_stock', title: `Low stock: ${r.name}`, body: `Balance ${bal} ${r.uom} (reorder level ${r.reorder_level})`, entity: 'items', record_id: r.id, dedupe_key: `low:${r.id}:${today}` })) created++
    }
  }

  // Post-dated cheques maturing
  const cheques = (await q.selectFrom('cheques').select(['id', 'cheque_no', 'cheque_date', 'amount', 'party_name', 'direction']).where('company_id', '=', cid).where('deleted_at', 'is', null).where('status', 'in', ['in_hand', 'deposited']).where('cheque_date', '<=', soon).execute()) as Row[]
  for (const c of cheques) {
    if (await notify(q, ctx, { kind: 'cheque_due', title: `Cheque ${c.direction === 'received' ? 'to deposit' : 'to be presented'}: ${c.cheque_no}`, body: `${c.party_name ?? ''} · ${formatMoney(Number(c.amount))} · ${c.cheque_date}`, entity: 'cheques', record_id: c.id, due_date: c.cheque_date, dedupe_key: `chq:${c.id}` })) created++
  }

  // Unit holds expiring → release automatically
  const holds = (await q.selectFrom('units').select(['id', 'code', 'hold_until']).where('company_id', '=', cid).where('deleted_at', 'is', null).where('status', '=', 'hold').where('hold_until', '<', today).execute()) as Row[]
  for (const h of holds) {
    await q.updateTable('units').set({ status: 'available', hold_until: null, hold_for: null, updated_at: new Date().toISOString() }).where('id', '=', h.id).execute()
    if (await notify(q, ctx, { kind: 'hold_expiry', title: `Hold expired, unit released: ${h.code}`, entity: 'units', record_id: h.id, dedupe_key: `hold:${h.id}:${h.hold_until}` })) created++
  }

  // Reminders due
  const rem = (await q.selectFrom('reminders').select(['id', 'title', 'due_date', 'user_id', 'entity', 'record_id']).where('company_id', '=', cid).where('deleted_at', 'is', null).where('is_done', '=', 0).where('due_date', '<=', today).execute()) as Row[]
  for (const r of rem) {
    if (await notify(q, ctx, { user_id: r.user_id, kind: 'reminder', title: `Reminder: ${r.title}`, entity: r.entity ?? 'reminders', record_id: r.record_id ?? r.id, due_date: r.due_date, dedupe_key: `rem:${r.id}` })) created++
  }
  return created
}
