import { useEffect, useMemo, useState } from 'react'
import { Button, Field, Input, Dropdown, Option, Menu, MenuTrigger, MenuPopover, MenuList, MenuItem, MenuDivider, Text, tokens, MessageBar, MessageBarBody, Spinner, Switch } from '@fluentui/react-components'
import { Play20Regular, ArrowExport20Regular, Print20Regular, Save20Regular, DataBarVertical20Regular } from '@fluentui/react-icons'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { label as lbl, ENTITY_MAP } from '@shared/schema'
import { PARTY_ENTITY } from '@shared/schema/accounts'
import type { ReportParamDef, ReportResult, Row } from '@shared/ipc'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, Card } from '../components/ui'
import { DataGrid, type GridColumn } from '../components/DataGrid'
import { RefPicker } from '../components/fields'
import { PrintDialog, type PrintRequest } from '../components/record'
import { Chart } from './Dashboard'

export default function ReportView({ tab, active }: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const toast = useToast()
  const list = useQuery({ queryKey: ['reports'], queryFn: () => api('reports.list'), staleTime: Infinity })
  const def = list.data?.find((r) => r.id === tab.reportId)
  const [params, setParams] = useState<Row>({})
  const [res, setRes] = useState<ReportResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [chart, setChart] = useState(true)
  const [printReq, setPrintReq] = useState<PrintRequest | null>(null)
  const presetKey = `report-presets:${ui.session?.userId}:${tab.reportId}`
  const [presets, setPresets] = useState<{ name: string; params: Row }[]>(() => { try { return JSON.parse(localStorage.getItem(presetKey) || '[]') } catch { return [] } })

  useEffect(() => {
    if (!def) return
    const p: Row = {}
    for (const d of def.params) p[d.name] = d.default ?? null
    Object.assign(p, tab.params ?? {})
    setParams(p)
    if (def.params.every((d) => !d.required || p[d.name] !== null)) run(p)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def?.id])

  const run = async (p = params) => {
    setBusy(true)
    setErr('')
    try {
      setRes(await api('reports.run', { id: tab.reportId!, params: p }))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const exportAs = async (format: 'xlsx' | 'csv' | 'pdf') => {
    try {
      const r = await api('reports.export', { id: tab.reportId!, params, format })
      if (r) toast(`Saved ${r.file}`)
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  useEffect(() => {
    if (!active) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); run() }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); setPrintReq({ template: 'report', params: { reportId: tab.reportId, reportParams: params }, title: res?.title }) }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  const columns = useMemo<GridColumn[]>(() => (res?.columns ?? []).map((c) => {
    const g: GridColumn = { key: c.key, label: c.label, type: c.type as GridColumn['type'], width: c.width, total: c.total }
    return { ...g, render: (r: Row) => (r._group ? <b>{defaultCell(g, r, fmt)}</b> : defaultCell(g, r, fmt)) }
  }), [res, fmt])
  const rows = useMemo(() => (res?.rows ?? []).map((r, i) => ({ ...r, id: r.id && !res?.drill ? r.id : r.id ?? `r${i}`, __key: i })), [res])

  const param = (d: ReportParamDef) => {
    const v = params[d.name]
    const set = (x: unknown) => setParams({ ...params, [d.name]: x })
    if (d.type === 'date') return <Input type="date" value={(v as string) ?? ''} onChange={(_, x) => set(x.value)} />
    if (d.type === 'int') return <Input type="number" value={v === null || v === undefined ? '' : String(v)} onChange={(_, x) => set(Number(x.value))} style={{ width: 90 }} />
    if (d.type === 'enum')
      return (
        <Dropdown value={v ? fmt.enum(v as string) : t('common.all')} onOptionSelect={(_, x) => set(x.optionValue === '__all' ? null : x.optionValue)} style={{ minWidth: 150 }}>
          <Option value="__all">{t('common.all')}</Option>
          {(d.options ?? []).map((o) => <Option key={o} value={o}>{fmt.enum(o)}</Option>)}
        </Dropdown>
      )
    if (d.type === 'ref') {
      const target = d.name === 'party_id' ? PARTY_ENTITY[(params.party_type as string) || 'customer'] : d.ref!
      return <div style={{ width: 240 }}><RefPicker entity={target} value={v as string} onChange={(id) => set(id)} /></div>
    }
    return <Input value={(v as string) ?? ''} onChange={(_, x) => set(x.value)} />
  }

  return (
    <Page>
      <PageHeader
        icon={<DataBarVertical20Regular style={{ width: 24, height: 24, color: tokens.colorBrandForeground1 }} />}
        title={def ? lbl(def.title, ui.lang) : tab.title}
        subtitle={res?.subtitle}
        commands={
          <>
            <Button appearance="primary" icon={busy ? <Spinner size="tiny" /> : <Play20Regular />} onClick={() => run()} disabled={busy}>{t('common.run')}</Button>
            <Menu>
              <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<ArrowExport20Regular />}>{t('common.export')}</Button></MenuTrigger>
              <MenuPopover><MenuList>
                <MenuItem onClick={() => exportAs('xlsx')}>Excel (.xlsx)</MenuItem>
                <MenuItem onClick={() => exportAs('csv')}>CSV</MenuItem>
                <MenuItem onClick={() => exportAs('pdf')}>PDF</MenuItem>
              </MenuList></MenuPopover>
            </Menu>
            <Button appearance="subtle" icon={<Print20Regular />} disabled={!res} onClick={() => setPrintReq({ template: 'report', params: { reportId: tab.reportId, reportParams: params }, title: res?.title })}>{t('common.print')}</Button>
            <Menu>
              <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<Save20Regular />}>{t('rep.presets')}</Button></MenuTrigger>
              <MenuPopover><MenuList>
                {presets.map((p) => <MenuItem key={p.name} onClick={() => { setParams(p.params); run(p.params) }}>{p.name}</MenuItem>)}
                {presets.length > 0 && <MenuDivider />}
                <MenuItem onClick={() => { const name = prompt('Preset name'); if (!name) return; const next = [...presets.filter((x) => x.name !== name), { name, params }]; setPresets(next); localStorage.setItem(presetKey, JSON.stringify(next)) }}>{t('rep.savePreset')}</MenuItem>
              </MenuList></MenuPopover>
            </Menu>
          </>
        }
      />
      {def && def.params.length > 0 && (
        <div style={{ display: 'flex', gap: 12, padding: '8px 16px', flexWrap: 'wrap', alignItems: 'flex-end', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
          {def.params.map((d) => <Field key={d.name} label={lbl(d.label, ui.lang)} required={d.required} size="small">{param(d)}</Field>)}
          {res?.chart && <Switch label={t('rep.chart')} checked={chart} onChange={(_, d) => setChart(d.checked)} />}
        </div>
      )}
      {err && <MessageBar intent="error" style={{ margin: 12 }}><MessageBarBody>{err}</MessageBarBody></MessageBar>}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {res?.chart && chart && res.rows.length > 0 && (
          <div style={{ padding: 12, paddingBottom: 0 }}>
            <Card><div style={{ height: 220 }}><Chart type={res.chart.type} data={res.rows.filter((r) => !r._group).slice(0, 40)} x={res.chart.x} series={res.chart.series} format={res.columns.find((c) => c.key === res.chart!.series[0].key)?.type === 'money' ? 'money' : undefined} /></div></Card>
          </div>
        )}
        <div style={{ flex: 1, minHeight: 0 }}>
          {res && (
            <DataGrid
              key={tab.reportId + String(res.columns.length)}
              storageKey={`report:${tab.reportId}`}
              columns={columns}
              rows={rows}
              totals={res.totals}
              showTotals={!!res.totals}
              loading={busy}
              rowStyle={(r) => (r._group ? { fontWeight: 600, background: tokens.colorNeutralBackground2 } : undefined)}
              onOpen={res.drill ? (r) => { const id = r[res.drill!.idField]; if (id && ENTITY_MAP[res.drill!.entity]) ui.openTab({ kind: 'record', entity: res.drill!.entity, recordId: id, title: String(r.code ?? r.name ?? '') }) } : undefined}
              emptyContent={<Text style={{ padding: 24, display: 'block', color: tokens.colorNeutralForeground3 }}>No rows for these parameters.</Text>}
            />
          )}
        </div>
      </div>
      <PrintDialog req={printReq} onClose={() => setPrintReq(null)} />
    </Page>
  )
}

function defaultCell(c: GridColumn, r: Row, fmt: ReturnType<typeof useFmt>) {
  const v = r[c.key]
  if (v === null || v === undefined || v === '') return ''
  if (c.type === 'money') return fmt.money(Number(v), false)
  if (c.type === 'number') return fmt.num(Number(v))
  if (c.type === 'int') return fmt.int(Number(v))
  if (c.type === 'percent') return fmt.pct(Number(v))
  if (c.type === 'date') return fmt.date(String(v))
  return typeof v === 'string' && /^[a-z]+(_[a-z]+)*$/.test(v) ? fmt.enum(v) : String(v)
}
