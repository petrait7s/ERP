import { useState } from 'react'
import { Text, Caption1, tokens, Button, makeStyles, Badge } from '@fluentui/react-components'
import { Add20Regular, ArrowClockwise20Regular, Call16Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { Row } from '@shared/ipc'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, Skeleton } from '../components/ui'

const STAGES = ['new', 'contacted', 'site_visit', 'negotiation', 'booked', 'lost']
const COLORS: Record<string, string> = { new: '#3b82c4', contacted: '#0f6c6c', site_visit: '#8a4fc0', negotiation: '#c27c0e', booked: '#2f8f4e', lost: '#7a7f86' }
const useStyles = makeStyles({
  board: { display: 'grid', gridTemplateColumns: 'repeat(6, minmax(220px, 1fr))', gap: '10px', padding: '12px', height: '100%', overflowX: 'auto', background: tokens.colorNeutralBackground2 },
  col: { background: tokens.colorNeutralBackground3, borderRadius: '10px', display: 'flex', flexDirection: 'column', minHeight: 0 },
  card: { background: tokens.colorNeutralBackground1, borderRadius: '8px', padding: '10px', boxShadow: tokens.shadow2, cursor: 'grab', display: 'grid', gap: '4px', ':hover': { boxShadow: tokens.shadow8 } }
})

export default function LeadsKanban(_: { tab: Tab; active: boolean }) {
  const s = useStyles()
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const toast = useToast()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['kanban'], queryFn: () => api('leads.kanban', {}) })
  const [drag, setDrag] = useState<Row | null>(null)
  const move = async (stage: string) => {
    if (!drag || drag.stage === stage) return
    qc.setQueryData(['kanban'], (old: Row[] | undefined) => old?.map((l) => (l.id === drag.id ? { ...l, stage } : l)))
    try {
      await api('leads.move', { id: drag.id, stage })
      qc.invalidateQueries({ queryKey: ['list', 'leads'] })
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
      q.refetch()
    }
  }
  return (
    <Page>
      <PageHeader title={t('nav.kanban')} subtitle={`${q.data?.length ?? 0} leads`} commands={<>
        <Button appearance="primary" icon={<Add20Regular />} onClick={() => ui.openTab({ kind: 'record', entity: 'leads', title: 'New lead' })}>{t('common.new')}</Button>
        <Button appearance="subtle" icon={<ArrowClockwise20Regular />} onClick={() => q.refetch()} />
      </>} />
      <div style={{ flex: 1, minHeight: 0 }}>
        {!q.data ? <Skeleton /> : (
          <div className={s.board}>
            {STAGES.map((st) => {
              const items = q.data.filter((l) => l.stage === st)
              return (
                <div key={st} className={s.col} onDragOver={(e) => e.preventDefault()} onDrop={() => move(st)}>
                  <div style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 8, borderTop: `3px solid ${COLORS[st]}`, borderRadius: '10px 10px 0 0' }}>
                    <Text weight="semibold" style={{ flex: 1 }}>{fmt.enum(st)}</Text>
                    <Badge appearance="tint">{items.length}</Badge>
                  </div>
                  <div style={{ overflowY: 'auto', padding: '0 8px 8px', display: 'grid', gap: 8, alignContent: 'start' }}>
                    {items.slice(0, 200).map((l) => (
                      <div key={l.id} className={s.card} draggable onDragStart={() => setDrag(l)} onDoubleClick={() => ui.openTab({ kind: 'record', entity: 'leads', recordId: l.id, title: l.name })}>
                        <Text weight="semibold">{l.name}</Text>
                        <Caption1 style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Call16Regular />{l.mobile}</Caption1>
                        <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{fmt.enum(l.source)}{l.budget ? ` · ${fmt.money(l.budget)}` : ''}</Caption1>
                        {l.next_followup && <Caption1 style={{ color: l.next_followup < new Date().toISOString().slice(0, 10) ? tokens.colorPaletteRedForeground1 : tokens.colorNeutralForeground3 }}>Follow-up {fmt.date(l.next_followup)}</Caption1>}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Page>
  )
}
