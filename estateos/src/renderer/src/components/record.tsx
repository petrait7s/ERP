import { useEffect, useState } from 'react'
import { Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, DialogActions, Button, Spinner, Dropdown, Option, Text, Caption1, tokens, Link, Input, Field, MessageBar, MessageBarBody } from '@fluentui/react-components'
import { Print20Regular, DocumentPdf20Regular, Attach20Regular, Open20Regular, Delete20Regular, ArrowDownload20Regular, Document20Regular, Image20Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { Row } from '@shared/ipc'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useUi } from '../store/ui'
import { relTime, useFmt } from '../lib/format'
import { useConfirm } from './ui'

export interface PrintRequest {
  template: string
  entity?: string
  id?: string
  params?: Row
  title?: string
}

export function PrintDialog({ req, onClose }: { req: PrintRequest | null; onClose: () => void }) {
  const { t } = useTranslation()
  const ui = useUi()
  const toast = useToast()
  const [lang, setLang] = useState<'en' | 'bn'>(ui.lang)
  const [html, setHtml] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!req) return
    setHtml(null)
    setErr('')
    api('print.html', { ...req, lang } as any)
      .then((r) => setHtml(r.html))
      .catch((e) => setErr((e as Error).message))
  }, [req, lang])
  const pdf = async () => {
    try {
      const r = await api('print.pdf', { ...req!, lang } as any)
      if (r) toast(`Saved ${r.file}`)
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  const print = async () => {
    try {
      await api('print.print', { ...req!, lang } as any)
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  return (
    <Dialog open={!!req} onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 1000, width: '92vw' }}>
        <DialogBody>
          <DialogTitle>{t('common.preview')}: {req?.title ?? req?.template}</DialogTitle>
          <DialogContent>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
              <Dropdown value={lang === 'bn' ? 'বাংলা' : 'English'} selectedOptions={[lang]} onOptionSelect={(_, d) => setLang(d.optionValue as 'en' | 'bn')} style={{ minWidth: 120 }}>
                <Option value="en">English</Option>
                <Option value="bn">বাংলা</Option>
              </Dropdown>
              <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>A4 · letterhead</Caption1>
            </div>
            {err && (
              <MessageBar intent="error">
                <MessageBarBody>{err}</MessageBarBody>
              </MessageBar>
            )}
            {!html && !err && <Spinner />}
            {html && <iframe title="print preview" sandbox="" srcDoc={html} style={{ width: '100%', height: '68vh', border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: 6, background: 'white' }} />}
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>{t('common.close')}</Button>
            <Button icon={<DocumentPdf20Regular />} onClick={pdf} disabled={!html}>{t('common.pdf')}</Button>
            <Button appearance="primary" icon={<Print20Regular />} onClick={print} disabled={!html}>{t('common.printer')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}

const CATS = ['agreement', 'deed', 'kyc', 'photo', 'drawing', 'permit', 'invoice', 'receipt', 'contract', 'report', 'other']

export function DocumentsPanel({ entity, recordId, canEdit }: { entity: string; recordId: string; canEdit: boolean }) {
  const { t } = useTranslation()
  const fmt = useFmt()
  const ui = useUi()
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const [cat, setCat] = useState('other')
  const [caption, setCaption] = useState('')
  const [preview, setPreview] = useState<{ dataUrl: string; mime: string; title: string } | null>(null)
  const q = useQuery({ queryKey: ['docs', entity, recordId], queryFn: () => api('documents.list', { entity, recordId }) })
  const refresh = () => qc.invalidateQueries({ queryKey: ['docs', entity, recordId] })
  const attach = async (groupId?: string) => {
    try {
      const r = await api('documents.attach', { entity, recordId, category: cat, caption: caption || undefined, groupId })
      if (r.length) {
        toast(`${r.length} file(s) attached`)
        setCaption('')
        refresh()
      }
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  const groups = new Map<string, Row[]>()
  for (const d of q.data ?? []) groups.set(d.group_id, [...(groups.get(d.group_id) ?? []), d])
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {canEdit && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Field label="Category">
            <Dropdown value={fmt.enum(cat)} selectedOptions={[cat]} onOptionSelect={(_, d) => setCat(d.optionValue!)} style={{ minWidth: 150 }}>
              {CATS.map((c) => (
                <Option key={c} value={c}>{fmt.enum(c)}</Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Caption"><Input value={caption} onChange={(_, d) => setCaption(d.value)} style={{ width: 260 }} /></Field>
          <Button appearance="primary" icon={<Attach20Regular />} onClick={() => attach()}>{t('common.attach')}…</Button>
        </div>
      )}
      {q.data?.length === 0 && <Text style={{ color: tokens.colorNeutralForeground3 }}>No documents attached yet.</Text>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
        {[...groups.values()].map((vers) => {
          const d = [...vers].sort((a, b) => b.doc_version - a.doc_version)[0]
          const isImg = String(d.mime).startsWith('image/')
          return (
            <div key={d.id} style={{ border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: 8, padding: 10, display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {isImg ? <Image20Regular /> : <Document20Regular />}
                <Link onClick={async () => { if (isImg || d.mime === 'application/pdf') { const p = await api('documents.preview', { id: d.id }); if (p && isImg) return setPreview({ ...p, title: d.title }) } await api('documents.open', { id: d.id }) }} style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.title}</Link>
              </div>
              <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{fmt.enum(d.category)} · v{d.doc_version} · {Math.round(d.size / 1024)} KB · {relTime(d.created_at, ui.lang)}</Caption1>
              {d.caption && <Text size={200}>{d.caption}</Text>}
              <div style={{ display: 'flex', gap: 4 }}>
                <Button size="small" appearance="subtle" icon={<Open20Regular />} onClick={() => api('documents.open', { id: d.id }).catch((e) => toast(e.message, { intent: 'error' }))} />
                <Button size="small" appearance="subtle" icon={<ArrowDownload20Regular />} onClick={() => api('documents.saveAs', { id: d.id })} />
                {canEdit && <Button size="small" appearance="subtle" onClick={() => attach(d.group_id)}>New version</Button>}
                {canEdit && <Button size="small" appearance="subtle" icon={<Delete20Regular />} onClick={async () => { if (await confirm({ body: `Remove ${d.title}?`, danger: true })) { await api('documents.delete', { id: d.id }); refresh() } }} />}
              </div>
              {vers.length > 1 && <Caption1>{vers.length} versions</Caption1>}
            </div>
          )
        })}
      </div>
      <Dialog open={!!preview} onOpenChange={(_, d) => !d.open && setPreview(null)}>
        <DialogSurface style={{ maxWidth: 1000 }}>
          <DialogBody>
            <DialogTitle>{preview?.title}</DialogTitle>
            <DialogContent>{preview && <img src={preview.dataUrl} style={{ maxWidth: '100%', maxHeight: '70vh', display: 'block', margin: '0 auto' }} />}</DialogContent>
            <DialogActions><Button onClick={() => setPreview(null)}>{t('common.close')}</Button></DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  )
}

export function RecordHistory({ entity, recordId }: { entity: string; recordId: string }) {
  const ui = useUi()
  const q = useQuery({ queryKey: ['history', entity, recordId], queryFn: () => api('entity.list', { entity: 'audit_log', filters: [{ field: 'record_id', op: 'eq', value: recordId }], sort: [{ field: 'at', dir: 'desc' }], limit: 200 }) })
  if (q.error) return <Text>History requires the “view audit log” permission.</Text>
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      {q.data?.rows.length === 0 && <Text>No history yet.</Text>}
      {q.data?.rows.map((h) => (
        <div key={h.id} style={{ padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
          <Text weight="semibold">{h.summary}</Text>
          <Caption1 block style={{ color: tokens.colorNeutralForeground3 }}>{h.user_name} · {new Date(h.at).toLocaleString()} ({relTime(h.at, ui.lang)})</Caption1>
          {h.changes && typeof h.changes === 'object' && (
            <div style={{ fontSize: 12, marginTop: 4, display: 'grid', gap: 2 }}>
              {Object.entries(h.changes as Record<string, [unknown, unknown]>).slice(0, 15).map(([k, [a, b]]) => (
                <span key={k}><b>{k}</b>: <span style={{ textDecoration: 'line-through', opacity: 0.6 }}>{String(a ?? '—').slice(0, 60)}</span> → {String(b ?? '—').slice(0, 60)}</span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
