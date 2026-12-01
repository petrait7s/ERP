import { useMemo, useState } from 'react'
import { Input, Text, Caption1, tokens, makeStyles } from '@fluentui/react-components'
import { Search20Regular, DataBarVertical20Regular } from '@fluentui/react-icons'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { MODULES, label as lbl } from '@shared/schema'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { Page, PageHeader, PageBody, Skeleton } from '../components/ui'

const useStyles = makeStyles({
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '8px' },
  item: { display: 'flex', gap: '10px', alignItems: 'center', padding: '10px 12px', borderRadius: '8px', border: `1px solid ${tokens.colorNeutralStroke2}`, background: tokens.colorNeutralBackground1, cursor: 'pointer', ':hover': { background: tokens.colorSubtleBackgroundHover, borderTopColor: tokens.colorBrandStroke2, borderBottomColor: tokens.colorBrandStroke2, borderLeftColor: tokens.colorBrandStroke2, borderRightColor: tokens.colorBrandStroke2 } }
})

export default function ReportCenter(_: { tab: Tab; active: boolean }) {
  const s = useStyles()
  const { t } = useTranslation()
  const ui = useUi()
  const [q, setQ] = useState('')
  const list = useQuery({ queryKey: ['reports'], queryFn: () => api('reports.list'), staleTime: Infinity })
  const groups = useMemo(() => {
    const needle = q.toLowerCase()
    const m = new Map<string, typeof list.data>()
    for (const r of list.data ?? []) {
      if (needle && !r.title[0].toLowerCase().includes(needle) && !r.title[1].includes(q)) continue
      const mod = MODULES.find((x) => x.id === r.module)
      const k = `${mod ? lbl(mod.label, ui.lang) : r.module} · ${r.group}`
      m.set(k, [...(m.get(k) ?? []), r])
    }
    return [...m.entries()].sort((a, b) => (a[0].includes('Registers') ? 1 : 0) - (b[0].includes('Registers') ? 1 : 0) || a[0].localeCompare(b[0]))
  }, [list.data, q, ui.lang])
  return (
    <Page>
      <PageHeader title={t('rep.title')} subtitle={`${list.data?.length ?? 0} ${t('rep.count')}`} commands={<Input contentBefore={<Search20Regular />} placeholder={t('rep.filter')} value={q} onChange={(_, d) => setQ(d.value)} style={{ width: 300 }} autoFocus />} />
      <PageBody>
        {!list.data && <Skeleton />}
        {groups.map(([g, items]) => (
          <div key={g} style={{ marginBottom: 18 }}>
            <Text weight="semibold" style={{ display: 'block', marginBottom: 8 }}>{g}</Text>
            <div className={s.grid}>
              {items!.map((r) => (
                <div key={r.id} className={s.item} onClick={() => ui.openTab({ kind: 'report', reportId: r.id, title: lbl(r.title, ui.lang) })} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && ui.openTab({ kind: 'report', reportId: r.id, title: lbl(r.title, ui.lang) })}>
                  <DataBarVertical20Regular color={tokens.colorBrandForeground1} />
                  <div style={{ minWidth: 0 }}>
                    <Text block style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lbl(r.title, ui.lang)}</Text>
                    <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{r.params.map((p) => lbl(p.label, ui.lang)).join(' · ') || '—'}</Caption1>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </PageBody>
    </Page>
  )
}
