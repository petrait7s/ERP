import { useEffect, useState } from 'react'
import { Button, Field, Input, RadioGroup, Radio, Text, Caption1, tokens, MessageBar, MessageBarBody, Spinner, Link } from '@fluentui/react-components'
import { CheckmarkCircle20Filled, Circle20Regular } from '@fluentui/react-icons'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { hasPerm } from '@shared/permissions'
import { isValidBdMobile, isValidNid, todayISO, addDays } from '@shared/bd'
import { mulQty, amountInWordsEn, amountInWordsBn } from '@shared/money'
import type { Row, SchedulePreviewLine } from '@shared/ipc'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card } from '../components/ui'
import { RefPicker, MoneyInput, NumberInput } from '../components/fields'
import { DataGrid } from '../components/DataGrid'
import { PrintDialog, type PrintRequest } from '../components/record'

export default function BookingWizard({ tab }: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const toast = useToast()
  const qc = useQueryClient()
  const perms = ui.session?.permissions ?? []
  const [step, setStep] = useState(0)
  const [projectId, setProjectId] = useState<string | null>((tab.params?.projectId as string) ?? null)
  const [unit, setUnit] = useState<Row | null>(null)
  const [mode, setMode] = useState<'existing' | 'new'>('existing')
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [customerLabel, setCustomerLabel] = useState('')
  const [cust, setCust] = useState<Row>({ name: '', mobile: '', nid: '', father_name: '', present_address: '', email: '' })
  const [dups, setDups] = useState<Row[]>([])
  const [b, setB] = useState<Row>({ booking_date: todayISO(), discount: 0 })
  const [planLabel, setPlanLabel] = useState('')
  const [preview, setPreview] = useState<SchedulePreviewLine[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const [printReq, setPrintReq] = useState<PrintRequest | null>(null)

  const loadUnit = async (id: string) => {
    const r = await api('entity.get', { entity: 'units', id })
    setUnit(r.row)
    setProjectId(r.row.project_id)
    setB((x) => ({ ...x, unit_price: mulQty(Number(r.row.size_sft), Number(r.row.effective_rate || r.row.base_rate)), parking_charge: r.row.parking_charge ?? 0, utility_charge: r.row.utility_charge ?? 0, other_charge: r.row.other_charge ?? 0 }))
  }
  useEffect(() => {
    if (tab.params?.unitId) loadUnit(tab.params.unitId as string)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (mode !== 'new' || !isValidBdMobile(cust.mobile)) return setDups([])
    api('leads.checkDuplicate', { mobile: cust.mobile }).then(setDups).catch(() => setDups([]))
  }, [cust.mobile, mode])

  const net = (Number(b.unit_price) || 0) + (Number(b.parking_charge) || 0) + (Number(b.utility_charge) || 0) + (Number(b.other_charge) || 0) - (Number(b.discount) || 0)
  const doPreview = async () => {
    try {
      setErr('')
      setPreview(await api('sales.preview', { data: { ...b, project_id: projectId, unit_id: unit?.id } }))
    } catch (e) {
      setPreview(null)
      setErr((e as Error).message)
    }
  }
  const valid = [
    !!unit && ['available', 'hold'].includes(unit.status),
    mode === 'existing' ? !!customerId : cust.name.trim().length > 1 && isValidBdMobile(cust.mobile) && (!cust.nid || isValidNid(cust.nid)),
    net > 0 && !!b.payment_plan_id,
    true
  ]
  const steps = [t('wiz.unit'), t('wiz.customer'), t('wiz.price'), t('wiz.review')]

  const submit = async (activate: boolean) => {
    setBusy(true)
    setErr('')
    try {
      const r = await api('sales.quickBook', { booking: { ...b, project_id: projectId, unit_id: unit!.id, customer_id: mode === 'existing' ? customerId : undefined }, customer: mode === 'new' ? Object.fromEntries(Object.entries(cust).filter(([, v]) => v)) : undefined, activate })
      setDone(r.bookingId)
      qc.invalidateQueries()
      toast(activate ? t('wiz.done') : t('common.saved'))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <Page>
        <PageHeader title={t('nav.bookingWizard')} />
        <PageBody>
          <Card style={{ maxWidth: 640 }}>
            <div style={{ display: 'grid', gap: 12 }}>
              <CheckmarkCircle20Filled color={tokens.colorPaletteGreenForeground1} />
              <Text size={500} weight="semibold">{t('wiz.done')}</Text>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button appearance="primary" onClick={() => ui.openTab({ kind: 'record', entity: 'bookings', recordId: done, title: 'Booking' })}>Open booking</Button>
                <Button onClick={() => setPrintReq({ template: 'booking_form', entity: 'bookings', id: done, title: 'Booking form' })}>Booking form</Button>
                <Button onClick={() => setPrintReq({ template: 'sale_agreement', entity: 'bookings', id: done, title: 'Sale agreement' })}>Sale agreement</Button>
                <Button onClick={() => setPrintReq({ template: 'allotment_letter', entity: 'bookings', id: done, title: 'Allotment letter' })}>Allotment letter</Button>
                <Button onClick={() => setPrintReq({ template: 'payment_schedule', entity: 'bookings', id: done, title: 'Payment schedule' })}>Payment schedule</Button>
                <Button onClick={async () => { const d = await api('entity.defaults', { entity: 'receipts', context: { booking_id: done } }); ui.openTab({ kind: 'record', entity: 'receipts', title: 'Money receipt', params: { defaults: d } }) }}>Collect booking money</Button>
              </div>
              <Link onClick={() => { setDone(null); setStep(0); setUnit(null); setCustomerId(null); setPreview(null); setB({ booking_date: todayISO(), discount: 0 }) }}>Start another sale</Link>
            </div>
          </Card>
        </PageBody>
        <PrintDialog req={printReq} onClose={() => setPrintReq(null)} />
      </Page>
    )

  const money = (k: string, label: string) => (
    <Field label={label}><MoneyInput value={b[k] as number} onChange={(v) => { setB({ ...b, [k]: v ?? 0 }); setPreview(null) }} /></Field>
  )
  return (
    <Page>
      <PageHeader title={t('nav.bookingWizard')} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(0, 900px)', gap: 16 }}>
          <Card>
            <div style={{ display: 'grid', gap: 12 }}>
              {steps.map((x, i) => (
                <div key={x} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: i === step ? 600 : 400, cursor: i < step ? 'pointer' : 'default' }} onClick={() => i < step && setStep(i)}>
                  {i < step ? <CheckmarkCircle20Filled color={tokens.colorBrandForeground1} /> : <Circle20Regular />}{x}
                </div>
              ))}
            </div>
          </Card>
          <Card title={steps[step]}>
            <div style={{ display: 'grid', gap: 12 }} className="fade-in" key={step}>
              {err && <MessageBar intent="error"><MessageBarBody>{err}</MessageBarBody></MessageBar>}
              {step === 0 && (
                <>
                  <Field label="Project"><RefPicker entity="projects" value={projectId} onChange={(id) => { setProjectId(id); setUnit(null) }} /></Field>
                  <Field label="Unit (available or on hold)">
                    <RefPicker entity="units" value={unit?.id ?? null} label={unit?.code} filters={[...(projectId ? [{ field: 'project_id', op: 'eq' as const, value: projectId }] : []), { field: 'status', op: 'in' as const, value: ['available', 'hold'] }]} onChange={(id) => (id ? loadUnit(id) : setUnit(null))} />
                  </Field>
                  {unit && (
                    <Caption1>{fmt.enum(unit.type)} · floor {unit.floor} · {fmt.num(unit.size_sft, 0)} sft · {fmt.money(unit.effective_rate)}/sft · list price {fmt.money(unit.total_price)} · {fmt.enum(unit.status)}</Caption1>
                  )}
                  <Link onClick={() => ui.openTab({ kind: 'page', page: 'stack', title: t('nav.stack'), params: { projectId } })}>Pick from the availability chart</Link>
                </>
              )}
              {step === 1 && (
                <>
                  <RadioGroup layout="horizontal" value={mode} onChange={(_, d) => setMode(d.value as 'existing' | 'new')}>
                    <Radio value="existing" label={t('wiz.existing')} />
                    <Radio value="new" label={t('wiz.newCustomer')} />
                  </RadioGroup>
                  {mode === 'existing' ? (
                    <Field label="Customer (name, mobile, NID)"><RefPicker entity="customers" value={customerId} label={customerLabel} onChange={(id, it) => { setCustomerId(id); setCustomerLabel(it?.label ?? '') }} /></Field>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <Field label="Name" required><Input value={cust.name} onChange={(_, d) => setCust({ ...cust, name: d.value })} /></Field>
                      <Field label="Mobile" required validationMessage={cust.mobile && !isValidBdMobile(cust.mobile) ? 'Enter a valid mobile (01XXXXXXXXX)' : undefined}><Input value={cust.mobile} onChange={(_, d) => setCust({ ...cust, mobile: d.value })} placeholder="01XXXXXXXXX" /></Field>
                      <Field label="NID" validationMessage={cust.nid && !isValidNid(cust.nid) ? '10, 13 or 17 digits' : undefined}><Input value={cust.nid} onChange={(_, d) => setCust({ ...cust, nid: d.value })} /></Field>
                      <Field label="Father's name"><Input value={cust.father_name} onChange={(_, d) => setCust({ ...cust, father_name: d.value })} /></Field>
                      <Field label="Email"><Input value={cust.email} onChange={(_, d) => setCust({ ...cust, email: d.value })} /></Field>
                      <Field label="Present address"><Input value={cust.present_address} onChange={(_, d) => setCust({ ...cust, present_address: d.value })} /></Field>
                      {dups.length > 0 && (
                        <MessageBar intent="warning" style={{ gridColumn: 'span 2' }}>
                          <MessageBarBody>{t('wiz.duplicate')} {dups.map((d) => <Link key={d.id} onClick={() => d.entity === 'customers' ? (setMode('existing'), setCustomerId(d.id), setCustomerLabel(d.label)) : ui.openTab({ kind: 'record', entity: d.entity, recordId: d.id, title: d.label })} style={{ marginLeft: 6 }}>{d.label}</Link>)}</MessageBarBody>
                        </MessageBar>
                      )}
                    </div>
                  )}
                </>
              )}
              {step === 2 && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                    <Field label="Booking date"><Input type="date" value={b.booking_date} onChange={(_, d) => setB({ ...b, booking_date: d.value, down_payment_date: addDays(d.value, 30) })} /></Field>
                    {money('unit_price', 'Unit price')}
                    {money('parking_charge', 'Parking')}
                    {money('utility_charge', 'Utility & connection')}
                    {money('other_charge', 'Other charges')}
                    {money('discount', 'Discount')}
                  </div>
                  <Text size={400} weight="semibold">Net price: {fmt.money(net)}</Text>
                  <Caption1>{ui.lang === 'bn' ? amountInWordsBn(net) : amountInWordsEn(net)}</Caption1>
                  {Number(b.unit_price) > 0 && Number(b.discount) * 100 / Number(b.unit_price) > 3 && !hasPerm(perms, 'sales', 'approve') && <MessageBar intent="warning"><MessageBarBody>The discount is above the approval limit — the booking will be saved as draft for approval.</MessageBarBody></MessageBar>}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                    <Field label="Payment plan" required style={{ gridColumn: 'span 2' }}><RefPicker entity="payment_plans" value={b.payment_plan_id ?? null} label={planLabel} onChange={(id, it) => { setB({ ...b, payment_plan_id: id, booking_money: undefined, down_payment: undefined }); setPlanLabel(it?.label ?? ''); setPreview(null) }} /></Field>
                    <Field label="Down payment due"><Input type="date" value={b.down_payment_date ?? addDays(b.booking_date, 30)} onChange={(_, d) => setB({ ...b, down_payment_date: d.value })} /></Field>
                    <Field label="Late fee % / month"><NumberInput value={b.late_fee_pct ?? 2} onChange={(v) => setB({ ...b, late_fee_pct: v })} /></Field>
                  </div>
                  <div><Button onClick={doPreview} disabled={!b.payment_plan_id || net <= 0}>Preview installment schedule</Button></div>
                  {preview && (
                    <div style={{ height: Math.min(340, 70 + preview.length * 32) }}>
                      <DataGrid columns={[{ key: 'seq', label: '#', type: 'int', width: 50 }, { key: 'title', label: 'Description', width: 260 }, { key: 'due_date', label: 'Due date', type: 'date' }, { key: 'amount', label: 'Amount', type: 'money', total: true }]} rows={preview.map((r, i) => ({ ...r, id: String(i) }))} />
                    </div>
                  )}
                </>
              )}
              {step === 3 && (
                <div style={{ display: 'grid', gap: 6 }}>
                  <Text><b>Unit:</b> {unit?.code} · {fmt.num(unit?.size_sft, 0)} sft</Text>
                  <Text><b>Customer:</b> {mode === 'existing' ? customerLabel : `${cust.name} (${cust.mobile})`}</Text>
                  <Text><b>Net price:</b> {fmt.money(net)} · <b>Plan:</b> {planLabel}</Text>
                  <Text><b>Booking date:</b> {fmt.date(b.booking_date)}</Text>
                  {busy && <Spinner label="Saving…" />}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                {step > 0 && <Button onClick={() => setStep(step - 1)} disabled={busy}>{t('common.back')}</Button>}
                {step < 3 && <Button appearance="primary" disabled={!valid[step]} onClick={() => { setErr(''); setStep(step + 1); if (step === 1 && !preview) setPreview(null) }}>{t('common.next')}</Button>}
                {step === 3 && (
                  <>
                    <Button onClick={() => submit(false)} disabled={busy}>{t('wiz.saveDraft')}</Button>
                    {hasPerm(perms, 'sales', 'approve') && <Button appearance="primary" onClick={() => submit(true)} disabled={busy}>{t('wiz.confirm')}</Button>}
                  </>
                )}
              </div>
            </div>
          </Card>
        </div>
      </PageBody>
    </Page>
  )
}
