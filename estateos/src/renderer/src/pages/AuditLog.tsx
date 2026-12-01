import { useState } from 'react'
import { Input, Button, tokens, MessageBar, MessageBarBody } from '@fluentui/react-components'
import { Search20Regular, ShieldCheckmark20Regular } from '@fluentui/react-icons'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ENTITY_MAP, label as lbl } from '@shared/schema'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { Page, PageHeader } from '../components/ui'
import { DataGrid } from '../components/DataGrid'

export default function AuditLog(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [verify, setVerify] = useState<{ ok: boolean; checked: number } | null>(null)
  const q = useInfiniteQuery({
    queryKey: ['audit', search],
    queryFn: ({ pageParam }) => api('entity.list', { entity: 'audit_log', search: search || undefined, limit: 500, offset: pageParam, sort: [{ field: 'at', dir: 'desc' }] }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (pages.length * 500 < last.total ? pages.length * 500 : undefined)
  })
  const rows = q.data?.pages.flatMap((p) => p.rows) ?? []
  return (
    <Page>
      <PageHeader title={t('nav.audit')} subtitle={`${q.data?.pages[0]?.total ?? 0} entries`} commands={<>
        <Input contentBefore={<Search20Regular />} value={search} onChange={(_, d) => setSearch(d.value)} placeholder={t('common.search')} />
        <Button icon={<ShieldCheckmark20Regular />} onClick={async () => { try { setVerify(await api('audit.verify')) } catch (e) { toast((e as Error).message, { intent: 'error' }) } }}>Verify integrity</Button>
        <Button onClick={() => api('reports.export', { id: 'register_audit_log', params: {}, format: 'xlsx' }).catch(() => api('grid.export', { title: 'Audit log', columns: [{ key: 'at', label: 'Time' }, { key: 'user_name', label: 'User' }, { key: 'action', label: 'Action' }, { key: 'entity', label: 'Record type' }, { key: 'summary', label: 'Summary' }], rows, format: 'xlsx' }))}>{t('common.export')}</Button>
      </>} />
      {verify && <MessageBar intent={verify.ok ? 'success' : 'error'} style={{ margin: 8 }}><MessageBarBody>{verify.ok ? `Hash chain intact — ${verify.checked} entries verified.` : `Tampering detected after ${verify.checked} entries.`}</MessageBarBody></MessageBar>}
      <div style={{ flex: 1, minHeight: 0, borderTop: `1px solid ${tokens.colorNeutralStroke3}` }}>
        <DataGrid storageKey="audit" columns={[{ key: 'at', label: 'Time', width: 170, render: (r) => new Date(r.at).toLocaleString() }, { key: 'user_name', label: 'User' }, { key: 'action', label: 'Action', width: 100 }, { key: 'entity', label: 'Record type', render: (r) => (ENTITY_MAP[r.entity] ? lbl(ENTITY_MAP[r.entity].label, ui.lang) : r.entity) }, { key: 'summary', label: 'Summary', width: 480 }]} rows={rows} loading={q.isLoading} onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()} onOpen={(r) => ENTITY_MAP[r.entity] && !ENTITY_MAP[r.entity].global && r.action !== 'delete' && ui.openTab({ kind: 'record', entity: r.entity, recordId: r.record_id, title: r.summary })} showTotals={false} />
      </div>
    </Page>
  )
}
