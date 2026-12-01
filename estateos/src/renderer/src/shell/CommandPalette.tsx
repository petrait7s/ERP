import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog, DialogSurface, Input, makeStyles, tokens, Text, Caption1, Spinner } from '@fluentui/react-components'
import { Search20Regular, Add16Regular } from '@fluentui/react-icons'
import { useTranslation } from 'react-i18next'
import { ENTITY_MAP, label as lbl } from '@shared/schema'
import { hasPerm } from '@shared/permissions'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { Icon } from '../icons'
import { allNavItems } from './nav'

const useStyles = makeStyles({
  surface: { padding: 0, width: '640px', maxWidth: '90vw', borderRadius: '12px', overflow: 'hidden', alignSelf: 'start', marginTop: '10vh' },
  list: { maxHeight: '420px', overflowY: 'auto', padding: '6px' },
  row: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', borderRadius: '6px', cursor: 'pointer' },
  active: { background: tokens.colorSubtleBackgroundSelected },
  section: { padding: '8px 10px 4px', fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', color: tokens.colorNeutralForeground3 }
})

interface Item {
  section: string
  label: string
  sub?: string
  icon?: string
  tab: Omit<Tab, 'id'>
}

export function CommandPalette() {
  const s = useStyles()
  const { t } = useTranslation()
  const ui = useUi()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Item[]>([])
  const [busy, setBusy] = useState(false)
  const [idx, setIdx] = useState(0)
  const timer = useRef<number>()
  const perms = ui.session?.permissions ?? []

  const commands = useMemo<Item[]>(() => {
    const nav = allNavItems(perms).map((n) => ({ section: 'Go to', label: lbl(n.label, ui.lang), icon: n.icon, tab: { ...n.tab, title: lbl(n.label, ui.lang) } }))
    const creates = Object.values(ENTITY_MAP)
      .filter((e) => !e.child && !e.readOnly && !e.navHidden && hasPerm(perms, e.module, 'create'))
      .map((e) => ({ section: 'Create', label: `${t('common.new')}: ${lbl(e.label, ui.lang)}`, icon: e.icon, tab: { kind: 'record' as const, entity: e.name, title: `${t('common.new')} ${lbl(e.label, ui.lang)}` } }))
    return [...nav, ...creates]
  }, [perms, ui.lang, t])

  useEffect(() => {
    if (!ui.paletteOpen) {
      setQ('')
      setResults([])
    }
  }, [ui.paletteOpen])

  useEffect(() => {
    window.clearTimeout(timer.current)
    if (q.trim().length < 2) return setResults([])
    timer.current = window.setTimeout(async () => {
      setBusy(true)
      try {
        const r = await api('search.global', { q })
        setResults(r.map((x) => ({ section: 'Records', label: x.label, sub: x.sub, icon: ENTITY_MAP[x.entity]?.icon, tab: { kind: 'record', entity: x.entity, recordId: x.id, title: x.label } })))
      } catch {
        setResults([])
      } finally {
        setBusy(false)
      }
    }, 220)
  }, [q])

  const needle = q.trim().toLowerCase()
  const filtered = needle ? commands.filter((c) => c.label.toLowerCase().includes(needle)).slice(0, 12) : commands.slice(0, 14)
  const all = [...results, ...filtered]
  useEffect(() => setIdx(0), [q])

  const run = (it: Item) => {
    ui.openTab(it.tab)
    ui.setPalette(false)
  }
  let lastSection = ''
  return (
    <Dialog open={ui.paletteOpen} onOpenChange={(_, d) => ui.setPalette(d.open)}>
      <DialogSurface className={s.surface}>
        <div style={{ padding: 10, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` }}>
          <Input
            autoFocus
            size="large"
            appearance="underline"
            contentBefore={<Search20Regular />}
            contentAfter={busy ? <Spinner size="tiny" /> : undefined}
            placeholder={t('nav.search')}
            value={q}
            onChange={(_, d) => setQ(d.value)}
            style={{ width: '100%' }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setIdx(Math.min(all.length - 1, idx + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setIdx(Math.max(0, idx - 1))
              } else if (e.key === 'Enter' && all[idx]) run(all[idx])
            }}
          />
        </div>
        <div className={s.list}>
          {!all.length && <Text style={{ padding: 12, display: 'block' }}>{t('common.noResults')}</Text>}
          {all.map((it, i) => {
            const head = it.section !== lastSection
            lastSection = it.section
            return (
              <div key={i}>
                {head && <div className={s.section}>{it.section}</div>}
                <div className={`${s.row} ${i === idx ? s.active : ''}`} onMouseEnter={() => setIdx(i)} onClick={() => run(it)}>
                  {it.section === 'Create' ? <Add16Regular /> : <Icon name={it.icon} />}
                  <span style={{ flex: 1 }}>{it.label}</span>
                  {it.sub && <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{it.sub}</Caption1>}
                </div>
              </div>
            )
          })}
        </div>
      </DialogSurface>
    </Dialog>
  )
}
