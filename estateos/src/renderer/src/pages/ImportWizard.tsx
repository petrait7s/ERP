import { useEffect, useState } from 'react'
import { Button, Dropdown, Option, Field, Text, Caption1, tokens, MessageBar, MessageBarBody, Input } from '@fluentui/react-components'
import { DocumentArrowUp20Regular, ArrowDownload20Regular, Play20Regular, CheckmarkCircle20Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { todayISO } from '@shared/bd'
import type { ImportPreview, ImportResult } from '@shared/ipc'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { Page, PageHeader, PageBody, Card } from '../components/ui'
import { RefPicker } from '../components/fields'
import { DataGrid } from '../components/DataGrid'

export default function ImportWizard({ tab }: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const toast = useToast()
  const qc = useQueryClient()
  const kinds = useQuery({ queryKey: ['import-kinds'], queryFn: () => api('import.kinds'), staleTime: Infinity })
  const [kind, setKind] = useState<string>((tab.params?.kind as string) ?? 'customers')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [result, setResult] = useState<ImportResult | null>(null)
  const [bank, setBank] = useState<string | null>((tab.params?.bankAccountId as string) ?? null)
  const [date, setDate] = useState(todayISO())
  const k = kinds.data?.find((x) => x.id === kind)
  useEffect(() => {
    setPreview(null)
    setResult(null)
  }, [kind])
  const choose = async () => {
    try {
      const p = await api('import.parse', { kind })
      if (!p) return
      setPreview(p)
      setResult(null)
      const m: Record<string, string> = {}
      for (const f of k?.fields ?? []) {
        const n = f.label[0].toLowerCase().replace(/[^a-z]/g, '')
        const hit = p.headers.find((h) => { const x = h.toLowerCase().replace(/[^a-z]/g, ''); return x === n || x === f.name.replace(/_/g, '') || n.startsWith(x) || x.startsWith(n.slice(0, 6)) })
        if (hit) m[f.name] = hit
      }
      setMapping(m)
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  const commit = async (dryRun: boolean) => {
    try {
      const r = await api('import.commit', { kind, token: preview!.token, mapping: { ...mapping, ...(bank ? { __bank_account_id: bank } : {}), __date: date }, dryRun })
      setResult(r)
      if (!dryRun && !r.errors.length) {
        toast(`Imported: ${r.inserted} new, ${r.updated} updated`)
        qc.invalidateQueries()
      }
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  return (
    <Page>
      <PageHeader title={t('nav.import')} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        <div style={{ display: 'grid', gap: 12, maxWidth: 1100 }}>
          <Card title="1. What do you want to import?">
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <Field label="Data type">
                <Dropdown value={k ? (ui.lang === 'bn' ? k.label[1] : k.label[0]) : ''} onOptionSelect={(_, d) => setKind(d.optionValue!)} style={{ minWidth: 280 }}>
                  {(kinds.data ?? []).map((x) => <Option key={x.id} value={x.id}>{ui.lang === 'bn' ? x.label[1] : x.label[0]}</Option>)}
                </Dropdown>
              </Field>
              {kind === 'bank_statement' && <Field label="Bank account" required><div style={{ width: 260 }}><RefPicker entity="bank_accounts" value={bank} onChange={setBank} /></div></Field>}
              {kind === 'opening_balances' && <Field label="As on"><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field>}
              <Button icon={<ArrowDownload20Regular />} onClick={() => api('import.template', { kind })}>Download template</Button>
              <Button appearance="primary" icon={<DocumentArrowUp20Regular />} onClick={choose}>Choose Excel / CSV file…</Button>
            </div>
          </Card>
          {preview && k && (
            <Card title={`2. Map columns (${preview.totalRows} rows found)`}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {k.fields.map((f) => (
                  <Field key={f.name} label={ui.lang === 'bn' ? f.label[1] : f.label[0]} required={f.required}>
                    <Dropdown value={mapping[f.name] ?? ''} placeholder="— not imported —" onOptionSelect={(_, d) => setMapping({ ...mapping, [f.name]: d.optionValue === '__none' ? '' : d.optionValue! })}>
                      <Option value="__none">— not imported —</Option>
                      {preview.headers.map((h) => <Option key={h} value={h}>{h}</Option>)}
                    </Dropdown>
                  </Field>
                ))}
              </div>
              <div style={{ height: 220, marginTop: 12 }}>
                <DataGrid columns={preview.headers.map((h) => ({ key: h, label: h }))} rows={preview.sample.map((r, i) => ({ ...r, id: String(i) }))} showTotals={false} />
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <Button icon={<CheckmarkCircle20Regular />} onClick={() => commit(true)} disabled={k.fields.some((f) => f.required && !mapping[f.name])}>Validate (no changes)</Button>
                <Button appearance="primary" icon={<Play20Regular />} onClick={() => commit(false)} disabled={k.fields.some((f) => f.required && !mapping[f.name]) || (kind === 'bank_statement' && !bank)}>Import</Button>
              </div>
            </Card>
          )}
          {result && (
            <Card title="3. Result">
              <MessageBar intent={result.errors.length ? 'warning' : 'success'}><MessageBarBody>{result.errors.length ? `${result.errors.length} row(s) have problems — nothing was imported. Fix the file and try again.` : `OK: ${result.inserted} new, ${result.updated} updated.`}</MessageBarBody></MessageBar>
              {result.errors.length > 0 && (
                <div style={{ height: 240, marginTop: 8 }}>
                  <DataGrid columns={[{ key: 'row', label: 'Row', type: 'int', width: 70 }, { key: 'message', label: 'Problem', width: 600 }]} rows={result.errors.map((e, i) => ({ ...e, id: String(i) }))} showTotals={false} />
                </div>
              )}
            </Card>
          )}
          <Caption1>Tip: export any list to Excel to see the expected columns. Mobile numbers are normalised to +8801…; amounts are in taka.</Caption1>
          <Text />
        </div>
      </PageBody>
    </Page>
  )
}
