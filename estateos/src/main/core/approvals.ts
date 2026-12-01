/** Configurable multi-level approval engine. */
import type { Row } from '@shared/ipc'
import { getEntity } from '@shared/schema'
import { E } from './errors'
import { findWhere, findById, insertRow, patchRow, mustFind, type Q } from './repo'
import { nowIso, type Ctx } from './context'
import { audit } from './audit'
import { notify } from './notify'

export async function findRule(q: Q, ctx: Ctx, entity: string, amount: number): Promise<Row | null> {
  const rules = (await findWhere(q, ctx, 'approval_rules', { entity, is_active: true })).filter((r) => Number(r.min_amount || 0) <= amount)
  rules.sort((a, b) => Number(b.min_amount || 0) - Number(a.min_amount || 0))
  return rules[0] ?? null
}

function amountOf(entity: string, row: Row): number {
  const e = getEntity(entity)
  return Math.abs(Number(e.amountField ? row[e.amountField] : row.amount ?? row.total ?? 0) || 0)
}

export async function requiresApproval(q: Q, ctx: Ctx, entity: string, row: Row): Promise<boolean> {
  if (row.status === 'approved') return false
  return !!(await findRule(q, ctx, entity, amountOf(entity, row)))
}

export async function assertApprovedIfRequired(q: Q, ctx: Ctx, entity: string, row: Row): Promise<void> {
  if (ctx.system) return
  if (await requiresApproval(q, ctx, entity, row))
    throw E.rule('This document needs approval before it can be posted. Use "Submit for approval".')
}

function levelsOf(rule: Row): string[] {
  return [rule.level1_role_id, rule.level2_role_id, rule.level3_role_id].filter(Boolean)
}

export async function submitForApproval(q: Q, ctx: Ctx, entity: string, row: Row): Promise<{ status: string; message: string }> {
  const e = getEntity(entity)
  const amount = amountOf(entity, row)
  const rule = await findRule(q, ctx, entity, amount)
  if (!rule) {
    await patchRow(q, ctx, entity, row.id, { status: 'approved' })
    await audit(q, ctx, 'approve', entity, row.id, `Auto-approved ${e.label[0]} ${row.code ?? ''} (no approval rule applies)`)
    return { status: 'approved', message: 'No approval rule applies — approved automatically.' }
  }
  const pending = await findWhere(q, ctx, 'approval_requests', { entity, record_id: row.id, status: 'pending' })
  for (const p of pending) await patchRow(q, ctx, 'approval_requests', p.id, { status: 'cancelled' })
  const levels = levelsOf(rule)
  const req = await insertRow(q, ctx, 'approval_requests', {
    entity,
    record_id: row.id,
    title: `${e.label[0]} ${row.code ?? row[e.titleField] ?? ''}`,
    amount,
    status: 'pending',
    current_level: 1,
    total_levels: levels.length,
    rule_id: rule.id,
    requested_by_name: ctx.userName,
    history: [{ at: nowIso(), by: ctx.userName, action: 'submitted' }]
  })
  await patchRow(q, ctx, entity, row.id, { status: 'pending_approval' })
  await notifyRole(q, ctx, levels[0], `Approval needed: ${req.title}`, entity, row.id)
  await audit(q, ctx, 'submit', entity, row.id, `Submitted ${e.label[0]} ${row.code ?? ''} for approval`)
  return { status: 'pending_approval', message: `Sent for approval (${levels.length} level${levels.length > 1 ? 's' : ''}).` }
}

async function notifyRole(q: Q, ctx: Ctx, roleId: string | undefined, title: string, entity: string, recordId: string) {
  if (!roleId) return
  const users = await q.selectFrom('users').select(['id']).where('role_id', '=', roleId).where('deleted_at', 'is', null).execute()
  for (const u of users as Row[]) await notify(q, ctx, { user_id: u.id, kind: 'approval', title, entity, record_id: recordId, dedupe_key: `approval:${recordId}:${u.id}:${title}` })
}

export async function actOnApproval(q: Q, ctx: Ctx, id: string, decision: 'approve' | 'reject', comment?: string): Promise<void> {
  const req = await mustFind(q, ctx, 'approval_requests', id)
  if (req.status !== 'pending') throw E.rule('This request is no longer pending.')
  const rule = req.rule_id ? await findById(q, ctx, 'approval_rules', req.rule_id) : null
  const levels = rule ? levelsOf(rule) : []
  const needRole = levels[Number(req.current_level) - 1]
  const me = (await q.selectFrom('users').select(['role_id']).where('id', '=', ctx.userId).executeTakeFirst()) as Row | undefined
  const isOwner = ctx.permissions.includes('*')
  if (!ctx.system && !isOwner && me?.role_id !== needRole && req.delegated_to !== ctx.userId)
    throw E.forbidden('This approval is assigned to another role.')
  const history = [...(Array.isArray(req.history) ? req.history : []), { at: nowIso(), by: ctx.userName, action: decision, level: req.current_level, comment: comment ?? '' }]
  const record = await findById(q, ctx, req.entity, req.record_id)
  if (decision === 'reject') {
    await patchRow(q, ctx, 'approval_requests', id, { status: 'rejected', history })
    if (record) await patchRow(q, ctx, req.entity, record.id, { status: 'rejected' })
    await audit(q, ctx, 'reject', req.entity, req.record_id, `Rejected ${req.title}${comment ? ': ' + comment : ''}`)
    return
  }
  if (Number(req.current_level) < Number(req.total_levels)) {
    const next = Number(req.current_level) + 1
    await patchRow(q, ctx, 'approval_requests', id, { current_level: next, history, delegated_to: null })
    await notifyRole(q, ctx, levels[next - 1], `Approval needed (level ${next}): ${req.title}`, req.entity, req.record_id)
    await audit(q, ctx, 'approve', req.entity, req.record_id, `Approved level ${req.current_level} of ${req.title}`)
    return
  }
  await patchRow(q, ctx, 'approval_requests', id, { status: 'approved', history })
  if (record) await patchRow(q, ctx, req.entity, record.id, { status: 'approved' })
  await audit(q, ctx, 'approve', req.entity, req.record_id, `Final approval of ${req.title}`)
}
