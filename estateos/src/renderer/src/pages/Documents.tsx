import { useState } from 'react'
import { Input, tokens } from '@fluentui/react-components'
import { Search20Regular } from '@fluentui/react-icons'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ENTITY_MAP, label as lbl } from '@shared/schema'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { Page, PageHeader } from '../components/ui'
import { DataGrid } from '../components/DataGrid'

export default function Documents(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const [search, setSearch] = useState('')
  const q = useQuery({ queryKey: ['documents-all', search], queryFn: () => api('entity.list', { entity: 'documents', search: search || undefined, limit: 5000 }) })
  return (
    <Page>
      <PageHeader title={t('nav.documents')} subtitle={`${q.data?.total ?? 0} files`} commands={<Input contentBefore={<Search20Regular />} value={search} onChange={(_, d) => setSearch(d.value)} placeholder={t('common.search')} />} />
      <div style={{ flex: 1, minHeight: 0, borderTop: `1px solid ${tokens.colorNeutralStroke3}` }}>
        <DataGrid storageKey="documents" columns={[{ key: 'title', label: 'Title', width: 260 }, { key: 'category', label: 'Category', type: 'enum' }, { key: 'entity', label: 'Attached to', render: (r) => (ENTITY_MAP[r.entity] ? lbl(ENTITY_MAP[r.entity].label, ui.lang) : r.entity) }, { key: 'file_name', label: 'File', width: 220 }, { key: 'doc_version', label: 'Ver', type: 'int', width: 60 }, { key: 'size', label: 'KB', type: 'int', render: (r) => Math.round(r.size / 1024) }, { key: 'expiry_date', label: 'Expiry', type: 'date' }, { key: 'created_at', label: 'Added', render: (r) => new Date(r.created_at).toLocaleDateString() }]} rows={q.data?.rows ?? []} loading={q.isLoading} onOpen={(r) => (ENTITY_MAP[r.entity] ? ui.openTab({ kind: 'record', entity: r.entity, recordId: r.record_id, title: r.title }) : api('documents.open', { id: r.id }))} showTotals={false} />
      </div>
    </Page>
  )
}
