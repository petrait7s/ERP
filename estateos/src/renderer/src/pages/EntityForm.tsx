import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Menu, MenuTrigger, MenuPopover, MenuList, MenuItem, MenuDivider, TabList, Tab as FTab, Text, tokens, MessageBar, MessageBarBody, MessageBarActions, Spinner, Tooltip, Caption1, Input } from '@fluentui/react-components'
import { Save20Regular, Add20Regular, Delete20Regular, Print20Regular, ArrowClockwise20Regular, ChevronDown16Regular, Dismiss20Regular, Add16Regular, Delete16Regular, Calculator20Regular, Copy20Regular } from '@fluentui/react-icons'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { getEntity, storedFields, lineFields, label as lbl, ENTITY_MAP, type EntityDef, type FieldDef } from '@shared/schema'
import { hasPerm } from '@shared/permissions'
import { validateRecord, type FieldErrors } from '@shared/validate'
import { amountInWordsBn, amountInWordsEn, mulQty } from '@shared/money'
import type { Row } from '@shared/ipc'
import { useUi, type Tab } from '../store/ui'
import { api, ApiError } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card, StatusBadge, Skeleton, useConfirm } from '../components/ui'
import { LabeledField, FieldInput } from '../components/fields'
import { PrintDialog, DocumentsPanel, RecordHistory, type PrintRequest } from '../components/record'
import { DataGrid } from '../components/DataGrid'
import { gridColumnsFor } from './EntityList'
import { Icon } from '../icons'

const RELATED: Record<string, { entity: string; field: string }[]> = {
  customers: [{ entity: 'bookings', field: 'customer_id' }, { entity: 'receipts', field: 'customer_id' }],
  projects: [{ entity: 'buildings', field: 'project_id' }, { entity: 'units', field: 'project_id' }, { entity: 'milestones', field: 'project_id' }, { entity: 'permits', field: 'project_id' }],
  buildings: [{ entity: 'units', field: 'building_id' }],
  bookings: [{ entity: 'receipts', field: 'booking_id' }],
  units: [{ entity: 'bookings', field: 'unit_id' }, { entity: 'snags', field: 'unit_id' }],
  vendors: [{ entity: 'purchase_orders', field: 'vendor_id' }, { entity: 'purchase_bills', field: 'vendor_id' }, { entity: 'vendor_payments', field: 'vendor_id' }],
  contractors: [{ entity: 'work_orders', field: 'contractor_id' }, { entity: 'ra_bills', field: 'contractor_id' }, { entity: 'contractor_payments', field: 'contractor_id' }],
  work_orders: [{ entity: 'ra_bills', field: 'work_order_id' }, { entity: 'measurements', field: 'work_order_id' }],
  leads: [{ entity: 'lead_activities', field: 'lead_id' }],
  landowner_agreements: [{ entity: 'landowner_payments', field: 'agreement_id' }, { entity: 'units', field: 'landowner_agreement_id' }],
  purchase_bills: [{ entity: 'vendor_payments', field: 'bill_id' }],
  ra_bills: [{ entity: 'contractor_payments', field: 'ra_bill_id' }],
  employees: [{ entity: 'hr_attendance', field: 'employee_id' }, { entity: 'leaves', field: 'employee_id' }],
  workers: [{ entity: 'labor_attendance', field: 'worker_id' }],
  loans: [{ entity: 'loan_transactions', field: 'loan_id' }],
  equipment: [{ entity: 'equipment_logs', field: 'equipment_id' }],
  bank_accounts: [{ entity: 'bank_statement_lines', field: 'bank_account_id' }]
}

const draftKey = (entity: string, id?: string) => `draft:${entity}:${id ?? 'new'}`

export default function EntityForm({ tab, active }: { tab: Tab; active: boolean }) {
  const entity = tab.entity!
  const e = getEntity(entity)
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const perms = ui.session?.permissions ?? []
  const [id, setId] = useState<string | undefined>(tab.recordId)
  const [data, setData] = useState<Row>({})
  const [lines, setLines] = useState<Record<string, Row[]>>({})
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [lineLabels, setLineLabels] = useState<Record<string, Record<string, Record<string, string>>>>({})
  const [loaded, setLoaded] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const [loadErr, setLoadErr] = useState('')
  const [conflict, setConflict] = useState(false)
  const [view, setView] = useState('details')
  const [printReq, setPrintReq] = useState<PrintRequest | null>(null)
  const [draftRestored, setDraftRestored] = useState(false)
  const original = useRef<string>('')

  const load = useCallback(async (rid?: string) => {
    setLoaded(false)
    setLoadErr('')
    try {
      if (rid) {
        const r = await api('entity.get', { entity, id: rid })
        setData(r.row)
        setLines(r.lines)
        setLabels(r.labels)
        setLineLabels(r.lineLabels)
        original.current = JSON.stringify([r.row, r.lines])
      } else {
        const d = await api('entity.defaults', { entity, context: (tab.params?.defaults as Row) ?? {} })
        setData(d)
        const ls: Record<string, Row[]> = {}
        for (const lf of lineFields(e)) ls[lf.name] = (tab.params?.lines as Record<string, Row[]>)?.[lf.name] ?? []
        setLines(ls)
        setLabels({})
        original.current = JSON.stringify([d, ls])
      }
      try {
        const dr = localStorage.getItem(draftKey(entity, rid))
        if (dr) {
          const p = JSON.parse(dr)
          if (p && p.data && (!rid || p.data.version === undefined || p.data.version >= 0)) {
            setData(p.data)
            setLines(p.lines ?? {})
            setLabels(p.labels ?? {})
            setDirty(true)
            setDraftRestored(true)
          }
        }
      } catch {}
      setErrors({})
      setLoaded(true)
    } catch (err) {
      setLoadErr((err as Error).message)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity])

  useEffect(() => {
    load(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => ui.updateTab(tab.id, { dirty }), [dirty]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loaded || !dirty) return
    const h = window.setTimeout(() => {
      try {
        localStorage.setItem(draftKey(entity, id), JSON.stringify({ data, lines, labels }))
      } catch {}
    }, 600)
    return () => window.clearTimeout(h)
  }, [data, lines, labels, dirty, loaded, entity, id])

  const locked = !!(id && e.lockedStatuses?.includes(data.status))
  const canEdit = !e.readOnly && hasPerm(perms, e.module, id ? 'edit' : 'create') && !locked
  const set = (name: string, v: unknown, label?: string) => {
    setData((d) => {
      const next = { ...d, [name]: v }
      // clear dependent refs when their filter source changes
      for (const f of e.fields) if (f.refFilter && Object.values(f.refFilter).includes(name) && d[name] !== v) next[f.name] = null
      for (const f of e.fields) if (f.refFrom === name && d[name] !== v) next[f.name] = null
      return next
    })
    if (label !== undefined) setLabels((l) => ({ ...l, [name]: label }))
    setDirty(true)
    if (errors[name]) setErrors((x) => ({ ...x, [name]: '' }))
  }

  const save = async (close = false) => {
    if (!canEdit || busy) return
    const errs = validateRecord(e, data, ui.lang)
    if (Object.values(errs).some(Boolean)) {
      setErrors(errs)
      toast(Object.values(errs).filter(Boolean)[0], { intent: 'error', body: lbl(e.fields.find((f) => f.name === Object.keys(errs)[0])?.label ?? ['', ''], ui.lang) })
      return
    }
    setBusy(true)
    try {
      const r = await api('entity.save', { entity, data, lines })
      try {
        localStorage.removeItem(draftKey(entity, id))
      } catch {}
      setDirty(false)
      setDraftRestored(false)
      qc.invalidateQueries({ queryKey: ['list', entity] })
      toast(t('common.saved'))
      if (close) return ui.closeTab(tab.id)
      if (!id) {
        setId(r.id)
        ui.updateTab(tab.id, { title: `${lbl(e.label, ui.lang)} ${r.row.code ?? r.row[e.titleField] ?? ''}`, recordId: r.id, dirty: false })
      }
      await load(r.id)
    } catch (err) {
      const ae = err as ApiError
      if (ae.code === 'CONFLICT') setConflict(true)
      if (ae.details && typeof ae.details === 'object') setErrors(ae.details as FieldErrors)
      toast(ae.message, { intent: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const runAction = async (actionId: string) => {
    const a = e.actions?.find((x) => x.id === actionId)
    if (!a || !id) return
    if (dirty) {
      toast('Save your changes first.', { intent: 'warning' })
      return
    }
    if (a.confirm && !(await confirm({ title: lbl(a.label, ui.lang), body: lbl(a.confirm, ui.lang) }))) return
    setBusy(true)
    try {
      const r = await api('entity.action', { entity, id, action: actionId })
      toast(r.message ?? lbl(a.label, ui.lang))
      qc.invalidateQueries({ queryKey: ['list'] })
      qc.invalidateQueries({ queryKey: ['approvals'] })
      await load(id)
      if (r.openEntity && r.openId) ui.openTab({ kind: 'record', entity: r.openEntity, recordId: r.openId, title: lbl(ENTITY_MAP[r.openEntity].label, ui.lang) })
    } catch (err) {
      toast((err as Error).message, { intent: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const del = async () => {
    if (!id || !(await confirm({ body: t('common.deleteConfirm'), danger: true, confirmLabel: t('common.delete') }))) return
    try {
      await api('entity.delete', { entity, ids: [id] })
      qc.invalidateQueries({ queryKey: ['list', entity] })
      toast(t('common.deleted'))
      ui.closeTab(tab.id)
    } catch (err) {
      toast((err as Error).message, { intent: 'error' })
    }
  }

  useEffect(() => {
    if (!active) return
    const h = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault()
        save(false)
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
        ev.preventDefault()
        save(true)
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'p' && id) {
        ev.preventDefault()
        setPrintReq({ template: e.prints?.[0]?.id ?? 'generic', entity, id, title: e.prints?.[0]?.label[0] ?? lbl(e.label, ui.lang) })
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  const sections = useMemo(() => {
    const defs = e.sections ?? [{ id: 'main', label: e.label }]
    const fields = storedFields(e).filter((f) => !f.hidden && f.type !== 'json')
    const bySec = new Map<string, FieldDef[]>()
    for (const f of fields) {
      const sec = f.section && defs.some((d) => d.id === f.section) ? f.section : defs[0].id
      bySec.set(sec, [...(bySec.get(sec) ?? []), f])
    }
    return defs.map((d) => ({ ...d, fields: bySec.get(d.id) ?? [], lines: lineFields(e).filter((lf) => (lf.section ?? '__end') === d.id) }))
  }, [e])
  const endLines = lineFields(e).filter((lf) => !lf.section || !sections.some((s) => s.id === lf.section))

  if (loadErr) return <div style={{ padding: 24 }}><MessageBar intent="error"><MessageBarBody>{loadErr}</MessageBarBody></MessageBar></div>
  if (!loaded) return <Skeleton rows={10} />

  const actions = (e.actions ?? []).filter((a) => id && (!a.when || data.status === undefined || a.when.includes(data.status)) && hasPerm(perms, e.module, a.permission ?? 'edit'))
  const primaryActions = actions.filter((a) => a.primary).slice(0, 2)
  const otherActions = actions.filter((a) => !primaryActions.includes(a))
  const title = id ? `${data.code ?? ''} ${e.titleField !== 'code' && data[e.titleField] ? (labels[e.titleField] ?? data[e.titleField]) : ''}`.trim() || lbl(e.label, ui.lang) : `${t('common.new')} ${lbl(e.label, ui.lang)}`
  const amountF = e.amountField ?? (e.fields.some((f) => f.name === 'amount') ? 'amount' : undefined)
  const related = id ? RELATED[entity]?.filter((r) => hasPerm(perms, ENTITY_MAP[r.entity].module, 'view')) ?? [] : []

  return (
    <Page>
      <PageHeader
        icon={<Icon name={e.icon} style={{ width: 24, height: 24, color: tokens.colorBrandForeground1 }} />}
        title={title}
        subtitle={lbl(e.label, ui.lang) + (data.updated_at ? ` · ${new Date(data.updated_at).toLocaleString()}` : '')}
        badge={data.status ? <StatusBadge value={data.status} /> : data.stage ? <StatusBadge value={data.stage} /> : null}
        commands={
          <>
            {canEdit && <Button appearance="primary" icon={busy ? <Spinner size="tiny" /> : <Save20Regular />} onClick={() => save(false)} disabled={busy}>{t('common.save')}</Button>}
            {canEdit && <Tooltip content="Ctrl+Enter" relationship="description"><Button appearance="subtle" onClick={() => save(true)} disabled={busy}>{t('common.saveClose')}</Button></Tooltip>}
            {primaryActions.map((a) => (
              <Button key={a.id} appearance="secondary" icon={a.icon ? <Icon name={a.icon} /> : undefined} onClick={() => runAction(a.id)} disabled={busy || dirty}>{lbl(a.label, ui.lang)}</Button>
            ))}
            {otherActions.length > 0 && (
              <Menu>
                <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<ChevronDown16Regular />} iconPosition="after" disabled={busy}>{t('common.actions')}</Button></MenuTrigger>
                <MenuPopover><MenuList>{otherActions.map((a) => <MenuItem key={a.id} icon={a.icon ? <Icon name={a.icon} /> : undefined} onClick={() => runAction(a.id)}>{lbl(a.label, ui.lang)}</MenuItem>)}</MenuList></MenuPopover>
              </Menu>
            )}
            {id && hasPerm(perms, e.module, 'print') && (
              <Menu>
                <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<Print20Regular />}>{t('common.print')}</Button></MenuTrigger>
                <MenuPopover>
                  <MenuList>
                    {(e.prints ?? []).map((p) => <MenuItem key={p.id} onClick={() => setPrintReq({ template: p.id, entity, id, title: lbl(p.label, ui.lang) })}>{lbl(p.label, ui.lang)}</MenuItem>)}
                    {e.prints?.length ? <MenuDivider /> : null}
                    <MenuItem onClick={() => setPrintReq({ template: 'record', entity, id, title: lbl(e.label, ui.lang) })}>Record printout</MenuItem>
                  </MenuList>
                </MenuPopover>
              </Menu>
            )}
            <Menu>
              <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<ChevronDown16Regular />} iconPosition="after">{t('common.more')}</Button></MenuTrigger>
              <MenuPopover>
                <MenuList>
                  {!e.readOnly && hasPerm(perms, e.module, 'create') && <MenuItem icon={<Add20Regular />} onClick={() => ui.openTab({ kind: 'record', entity, title: `${t('common.new')} ${lbl(e.label, ui.lang)}` })}>{t('common.new')}</MenuItem>}
                  {id && !e.readOnly && hasPerm(perms, e.module, 'create') && (
                    <MenuItem icon={<Copy20Regular />} onClick={() => { const { id: _i, code: _c, status: _s, version: _v, voucher_id: _vv, created_at: _ca, updated_at: _ua, ...rest } = data; ui.openTab({ kind: 'record', entity, title: `${t('common.new')} ${lbl(e.label, ui.lang)}`, params: { defaults: rest, lines: Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v.map(({ id: _x, ...l }) => l)])) } }) }}>Duplicate</MenuItem>
                  )}
                  <MenuItem icon={<ArrowClockwise20Regular />} onClick={async () => { if (!dirty || (await confirm({ body: t('common.discard') + '?' }))) { localStorage.removeItem(draftKey(entity, id)); setDirty(false); setDraftRestored(false); load(id) } }}>{t('common.refresh')}</MenuItem>
                  {id && !e.readOnly && !e.noDelete && hasPerm(perms, e.module, 'delete') && <MenuItem icon={<Delete20Regular />} onClick={del}>{t('common.delete')}</MenuItem>}
                  <MenuItem icon={<Dismiss20Regular />} onClick={async () => { if (!dirty || (await confirm({ body: t('common.unsaved') }))) { localStorage.removeItem(draftKey(entity, id)); ui.closeTab(tab.id) } }}>{t('common.close')}</MenuItem>
                </MenuList>
              </MenuPopover>
            </Menu>
          </>
        }
      />
      {id && (
        <div style={{ padding: '0 12px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
          <TabList selectedValue={view} onTabSelect={(_, d) => setView(d.value as string)} size="small">
            <FTab value="details">{t('common.details')}</FTab>
            <FTab value="documents">{t('common.documents')}</FTab>
            {related.length > 0 && <FTab value="related">{t('common.related')}</FTab>}
            <FTab value="history">{t('common.history')}</FTab>
          </TabList>
        </div>
      )}
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        {draftRestored && (
          <MessageBar intent="info" style={{ marginBottom: 12 }}>
            <MessageBarBody>{t('common.draftRestored')}</MessageBarBody>
            <MessageBarActions><Button size="small" onClick={() => { localStorage.removeItem(draftKey(entity, id)); setDirty(false); setDraftRestored(false); load(id) }}>{t('common.discard')}</Button></MessageBarActions>
          </MessageBar>
        )}
        {conflict && (
          <MessageBar intent="warning" style={{ marginBottom: 12 }}>
            <MessageBarBody>{t('common.conflict')}</MessageBarBody>
            <MessageBarActions><Button size="small" onClick={() => { setConflict(false); localStorage.removeItem(draftKey(entity, id)); setDirty(false); load(id) }}>{t('common.reload')}</Button></MessageBarActions>
          </MessageBar>
        )}
        {locked && (
          <MessageBar intent="info" style={{ marginBottom: 12 }}>
            <MessageBarBody>This document is {fmt.enum(data.status)} and read-only. Use the actions above (e.g. reverse) to change it.</MessageBarBody>
          </MessageBar>
        )}
        {view === 'details' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, maxWidth: 1400 }}>
            {sections.map((sec) => (sec.fields.length || sec.lines.length ? (
              <Card key={sec.id} title={lbl(sec.label, ui.lang)}>
                {sec.fields.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 'var(--eos-gap) 16px' }}>
                    {sec.fields.map((f) => (
                      <LabeledField key={f.name} field={f} value={data[f.name]} record={data} label={labels[f.name]} onChange={(v, x) => set(f.name, v, x?.label)} disabled={!canEdit || (f.name === 'status' && !!e.actions?.length && !!id)} error={errors[f.name]} />
                    ))}
                  </div>
                )}
                {sec.lines.map((lf) => (
                  <LinesEditor key={lf.name} parent={e} field={lf} rows={lines[lf.name] ?? []} labels={lineLabels[lf.name] ?? {}} record={data} disabled={!canEdit} onChange={(rows) => { setLines((l) => ({ ...l, [lf.name]: rows })); setDirty(true) }} />
                ))}
              </Card>
            ) : null))}
            {endLines.map((lf) => (
              <Card key={lf.name} title={lbl(lf.label, ui.lang)}>
                <LinesEditor parent={e} field={lf} rows={lines[lf.name] ?? []} labels={lineLabels[lf.name] ?? {}} record={data} disabled={!canEdit} onChange={(rows) => { setLines((l) => ({ ...l, [lf.name]: rows })); setDirty(true) }} />
              </Card>
            ))}
            {entity === 'bookings' && <SchedulePreview data={data} canEdit={canEdit && (!data.status || data.status === 'draft')} onApply={(rows) => { setLines((l) => ({ ...l, installments: rows })); setDirty(true) }} />}
            {amountF && Number(data[amountF]) > 0 && (
              <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>
                {t('common.inWords')}: {amountInWordsEn(Number(data[amountF]))} · {amountInWordsBn(Number(data[amountF]))}
              </Caption1>
            )}
          </div>
        )}
        {view === 'documents' && id && <Card><DocumentsPanel entity={entity} recordId={id} canEdit={hasPerm(perms, e.module, 'edit')} /></Card>}
        {view === 'history' && id && <Card><RecordHistory entity={entity} recordId={id} /></Card>}
        {view === 'related' && id && (
          <div style={{ display: 'grid', gap: 12 }}>
            {related.map((r) => <RelatedList key={r.entity + r.field} entity={r.entity} field={r.field} value={id} defaults={{ [r.field]: id, ...(data.project_id && entity !== 'projects' ? { project_id: data.project_id } : {}), ...(entity === 'bookings' ? { customer_id: data.customer_id } : {}) }} />)}
          </div>
        )}
      </PageBody>
      <PrintDialog req={printReq} onClose={() => setPrintReq(null)} />
    </Page>
  )
}

function RelatedList({ entity, field, value, defaults }: { entity: string; field: string; value: string; defaults: Row }) {
  const ui = useUi()
  const e = ENTITY_MAP[entity]
  const [rows, setRows] = useState<Row[]>([])
  const [labels, setLabels] = useState<Record<string, Record<string, string>>>({})
  useEffect(() => {
    api('entity.list', { entity, filters: [{ field, op: 'eq', value }], limit: 500 }).then((r) => {
      setRows(r.rows)
      setLabels(r.labels)
    })
  }, [entity, field, value])
  const cols = gridColumnsFor(entity, ui.lang, labels).filter((c) => c.key !== field)
  return (
    <Card title={`${lbl(e.plural, ui.lang)} (${rows.length})`} actions={!e.readOnly && hasPerm(ui.session?.permissions ?? [], e.module, 'create') ? <Button size="small" icon={<Add16Regular />} onClick={() => ui.openTab({ kind: 'record', entity, title: lbl(e.label, ui.lang), params: { defaults } })}>Add</Button> : undefined}>
      <div style={{ height: Math.min(360, 70 + rows.length * 32) }}>
        <DataGrid columns={cols} rows={rows} storageKey={`related:${entity}`} onOpen={(r) => ui.openTab({ kind: 'record', entity, recordId: r.id, title: `${lbl(e.label, ui.lang)} ${r.code ?? ''}` })} />
      </div>
    </Card>
  )
}

function SchedulePreview({ data, canEdit, onApply }: { data: Row; canEdit: boolean; onApply: (rows: Row[]) => void }) {
  const fmt = useFmt()
  const toast = useToast()
  const [rows, setRows] = useState<Row[] | null>(null)
  if (!canEdit) return null
  return (
    <Card title="Installment schedule preview" actions={<Button size="small" icon={<Calculator20Regular />} onClick={async () => { try { setRows(await api('sales.preview', { data })) } catch (e) { toast((e as Error).message, { intent: 'error' }) } }}>Preview from plan</Button>}>
      <Caption1>The schedule is generated automatically when the sale is confirmed. Preview it here, or apply it to edit installments manually (custom plan).</Caption1>
      {rows && (
        <>
          <div style={{ height: Math.min(320, 70 + rows.length * 32), marginTop: 8 }}>
            <DataGrid columns={[{ key: 'seq', label: '#', type: 'int', width: 50 }, { key: 'title', label: 'Description', width: 240 }, { key: 'due_date', label: 'Due', type: 'date' }, { key: 'amount', label: 'Amount', type: 'money', total: true }]} rows={rows.map((r, i) => ({ ...r, id: String(i) }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
            <Text>Total {fmt.money(rows.reduce((s, r) => s + r.amount, 0))}</Text>
            <Button size="small" onClick={() => onApply(rows.map(({ id: _x, ...r }) => r))}>Use as custom schedule</Button>
          </div>
        </>
      )}
    </Card>
  )
}

/** Editable line items (PO lines, voucher entries, BOQ items in work orders, schedule…). */
export function LinesEditor({ parent: _parent, field, rows, labels, record, disabled, onChange }: { parent: EntityDef; field: FieldDef; rows: Row[]; labels: Record<string, Record<string, string>>; record: Row; disabled?: boolean; onChange: (rows: Row[]) => void }) {
  const ui = useUi()
  const fmt = useFmt()
  const ce = getEntity(field.lines!)
  const cols = storedFields(ce).filter((f) => !f.hidden && f.name !== field.parentKey && (f.list || f.required))
  const [lbls, setLbls] = useState<Record<string, Record<string, string>>>(labels)
  useEffect(() => setLbls(labels), [labels])
  const update = (i: number, name: string, v: unknown, label?: string) => {
    const next = rows.map((r, k) => {
      if (k !== i) return r
      const n = { ...r, [name]: v }
      if ('qty' in n || 'this_qty' in n) {
        const qty = Number(n.qty ?? n.this_qty) || 0
        if (n.rate !== undefined) n.amount = mulQty(qty, Number(n.rate) || 0)
        if (n.est_rate !== undefined) n.amount = mulQty(qty, Number(n.est_rate) || 0)
      }
      if (ce.name === 'count_lines') n.difference = (Number(n.counted_qty) || 0) - (Number(n.system_qty) || 0)
      if (ce.name === 'labor_payment_lines' || ce.name === 'payslips') n.net = (Number(n.wage ?? n.gross) || 0) - (Number(n.advance ?? 0) || 0) - (Number(n.absent_deduction ?? 0) + Number(n.advance_deduction ?? 0) + Number(n.pf ?? 0) + Number(n.tax ?? 0) + Number(n.other_deduction ?? 0))
      return n
    })
    if (label !== undefined) {
      const key = rows[i].id ?? `__${i}`
      setLbls((l) => ({ ...l, [key]: { ...(l[key] ?? {}), [name]: label } }))
    }
    onChange(next)
  }
  const add = () => onChange([...rows, Object.fromEntries(cols.filter((c) => c.default !== undefined).map((c) => [c.name, c.default]))])
  const remove = (i: number) => onChange(rows.filter((_, k) => k !== i))
  const totals: Row = {}
  for (const c of cols) if (c.type === 'money' && !/rate/.test(c.name)) totals[c.name] = rows.reduce((s, r) => s + (Number(r[c.name]) || 0), 0)
  const isVoucher = ce.name === 'voucher_lines'
  const width = (f: FieldDef) => (f.type === 'ref' ? 220 : f.type === 'money' ? 130 : f.type === 'number' || f.type === 'int' || f.type === 'percent' ? 90 : f.type === 'bool' ? 60 : f.type === 'date' ? 140 : 170)
  return (
    <div style={{ overflowX: 'auto', marginTop: 4 }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: cols.reduce((s, c) => s + width(c), 80) }}>
        <thead>
          <tr>
            <th style={{ width: 32, fontSize: 12, textAlign: 'left', padding: 4, color: tokens.colorNeutralForeground3 }}>#</th>
            {cols.map((c) => (
              <th key={c.name} style={{ width: width(c), fontSize: 12, fontWeight: 600, textAlign: ['money', 'number', 'int', 'percent'].includes(c.type) ? 'right' : 'left', padding: '4px 6px', color: tokens.colorNeutralForeground2, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` }}>{lbl(c.label, ui.lang)}{c.required ? ' *' : ''}</th>
            ))}
            <th style={{ width: 36 }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i} style={{ borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
              <td style={{ padding: 4, fontSize: 12, color: tokens.colorNeutralForeground3 }}>{i + 1}</td>
              {cols.map((c) => (
                <td key={c.name} style={{ padding: '3px 4px' }}>
                  {c.readonly && c.type === 'money' ? (
                    <div className="money" style={{ padding: '0 6px' }}>{fmt.money(r[c.name], false)}</div>
                  ) : c.readonly && (c.type === 'number' || c.type === 'int') ? (
                    <div className="money" style={{ padding: '0 6px' }}>{fmt.num(r[c.name])}</div>
                  ) : c.readonly && c.name === 'status' ? (
                    <StatusBadge value={r[c.name]} />
                  ) : (
                    <FieldInput bare size="small" field={c} value={r[c.name]} record={{ ...record, ...r }} label={lbls[r.id ?? `__${i}`]?.[c.name]} disabled={disabled || (c.readonly && c.type !== 'enum')} onChange={(v, x) => update(i, c.name, v, x?.label)} />
                  )}
                </td>
              ))}
              <td>{!disabled && <Button size="small" appearance="subtle" icon={<Delete16Regular />} aria-label="Remove line" onClick={() => remove(i)} disabled={Number(r.paid || 0) > 0} />}</td>
            </tr>
          ))}
        </tbody>
        {rows.length > 0 && Object.keys(totals).length > 0 && (
          <tfoot>
            <tr>
              <td />
              {cols.map((c) => (
                <td key={c.name} className="money" style={{ padding: '6px', fontWeight: 600 }}>{totals[c.name] !== undefined ? fmt.money(totals[c.name], false) : ''}</td>
              ))}
              <td />
            </tr>
          </tfoot>
        )}
      </table>
      {!disabled && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
          <Button size="small" icon={<Add16Regular />} onClick={add}>Add line</Button>
          {isVoucher && <Caption1 style={{ color: totals.debit === totals.credit ? tokens.colorPaletteGreenForeground1 : tokens.colorPaletteRedForeground1 }}>Debit {fmt.money(totals.debit ?? 0)} · Credit {fmt.money(totals.credit ?? 0)} {totals.debit === totals.credit ? '✓ balanced' : `· difference ${fmt.money((totals.debit ?? 0) - (totals.credit ?? 0))}`}</Caption1>}
        </div>
      )}
      {rows.length === 0 && disabled && <Caption1>No lines.</Caption1>}
      <Input style={{ display: 'none' }} />
    </div>
  )
}
