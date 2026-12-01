import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Input, Menu, MenuTrigger, MenuPopover, MenuList, MenuItem, MenuDivider, Popover, PopoverTrigger, PopoverSurface, Dropdown, Option, Tag, TagGroup, Text, Switch, Tooltip, tokens, Caption1 } from '@fluentui/react-components'
import { Add20Regular, Delete20Regular, ArrowClockwise20Regular, ArrowExport20Regular, Filter20Regular, Search20Regular, Eye20Regular, Print20Regular, Dismiss12Regular, ArrowUndo20Regular, Save20Regular, ArrowDownload20Regular } from '@fluentui/react-icons'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { getEntity, storedFields, label as lbl, type FieldDef } from '@shared/schema'
import { hasPerm } from '@shared/permissions'
import type { Filter, Row } from '@shared/ipc'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { DataGrid, ColumnChooser, type GridColumn } from '../components/DataGrid'
import { Page, PageHeader, EmptyState, useConfirm } from '../components/ui'
import { FieldInput } from '../components/fields'
import { Icon } from '../icons'

const PAGE = 300

export function gridColumnsFor(entityName: string, lang: 'en' | 'bn', labels?: Record<string, Record<string, string>>): GridColumn[] {
  const e = getEntity(entityName)
  return storedFields(e)
    .filter((f) => f.list && f.type !== 'json' && f.type !== 'image')
    .map((f) => ({
      key: f.name,
      label: lbl(f.label, lang),
      type: f.name === 'status' || f.name === 'stage' ? 'status' : f.type === 'ref' ? 'ref' : (f.type as GridColumn['type']),
      total: f.type === 'money' && !/rate|premium|price$/.test(f.name) ? true : f.type === 'money' ? false : undefined,
      width: f.type === 'ref' ? 190 : f.name === 'code' ? 130 : undefined,
      render: f.type === 'ref' && labels ? (r: Row) => labels[r.id]?.[f.name] ?? '' : undefined
    }))
}

interface View {
  name: string
  search: string
  filters: Filter[]
  sort: { field: string; dir: 'asc' | 'desc' }[]
}

export default function EntityList({ tab, active }: { tab: Tab; active: boolean }) {
  const entity = tab.entity!
  const e = getEntity(entity)
  const { t } = useTranslation()
  const ui = useUi()
  const toast = useToast()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const perms = ui.session?.permissions ?? []
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [filters, setFilters] = useState<Filter[]>((tab.params?.filters as Filter[]) ?? [])
  const [sort, setSort] = useState<{ field: string; dir: 'asc' | 'desc' }[]>([])
  const [selected, setSelected] = useState<Row[]>([])
  const [showDeleted, setShowDeleted] = useState(false)
  const [layoutKey, setLayoutKey] = useState(0)
  const viewsKey = `views:${ui.session?.userId}:${entity}`
  const [views, setViews] = useState<View[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(viewsKey) || '[]')
    } catch {
      return []
    }
  })

  useEffect(() => {
    const h = window.setTimeout(() => setDebounced(search), 250)
    return () => window.clearTimeout(h)
  }, [search])
  useEffect(() => {
    const h = (ev: Event) => (ev as CustomEvent).detail === `list:${entity}` && setLayoutKey((k) => k + 1)
    window.addEventListener('eos-grid-layout', h)
    return () => window.removeEventListener('eos-grid-layout', h)
  }, [entity])

  const allFilters = useMemo(() => [...filters, ...(showDeleted ? [{ field: 'deleted_at', op: 'notnull' as const }] : [])], [filters, showDeleted])
  const q = useInfiniteQuery({
    queryKey: ['list', entity, debounced, allFilters, sort, showDeleted],
    queryFn: ({ pageParam }) => api('entity.list', { entity, search: debounced || undefined, filters: allFilters, sort: sort.length ? sort : undefined, limit: PAGE, offset: pageParam, includeDeleted: showDeleted }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((s, p) => s + p.rows.length, 0)
      return loaded < last.total ? loaded : undefined
    }
  })
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.rows) ?? [], [q.data])
  const labels = useMemo(() => Object.assign({}, ...(q.data?.pages.map((p) => p.labels) ?? [])), [q.data])
  const total = q.data?.pages[0]?.total ?? 0
  const columns = useMemo(() => gridColumnsFor(entity, ui.lang, labels), [entity, ui.lang, labels])

  const open = (r: Row) => ui.openTab({ kind: 'record', entity, recordId: r.id, title: `${lbl(e.label, ui.lang)} ${r.code ?? r[e.titleField] ?? ''}`.trim() })
  const create = () => ui.openTab({ kind: 'record', entity, title: `${t('common.new')} ${lbl(e.label, ui.lang)}`, params: { defaults: Object.fromEntries(filters.filter((f) => f.op === 'eq').map((f) => [f.field, f.value])) } })
  const refresh = () => qc.invalidateQueries({ queryKey: ['list', entity] })
  const canCreate = !e.readOnly && hasPerm(perms, e.module, 'create')
  const canDelete = !e.readOnly && !e.noDelete && hasPerm(perms, e.module, 'delete')

  const del = async (list: Row[]) => {
    if (!list.length || !canDelete) return
    if (!(await confirm({ body: `${t('common.deleteConfirm')} (${list.length})`, danger: true, confirmLabel: t('common.delete') }))) return
    try {
      const r = await api('entity.delete', { entity, ids: list.map((x) => x.id) })
      refresh()
      toast(`${t('common.deleted')}: ${r.deleted}`, { action: { label: t('common.undo'), onClick: async () => { await api('entity.restore', { entity, ids: list.map((x) => x.id) }); refresh() } } })
    } catch (err) {
      toast((err as Error).message, { intent: 'error' })
    }
  }
  const restore = async () => {
    await api('entity.restore', { entity, ids: selected.map((x) => x.id) })
    refresh()
  }
  const exportAs = async (format: 'xlsx' | 'csv' | 'pdf') => {
    try {
      let all = rows
      if (rows.length < total) {
        const r = await api('entity.list', { entity, search: debounced || undefined, filters: allFilters, sort: sort.length ? sort : undefined, limit: 100000 })
        all = r.rows.map((x) => ({ ...x, ...Object.fromEntries(Object.entries(r.labels[x.id] ?? {})) }))
      } else all = rows.map((x) => ({ ...x, ...Object.fromEntries(Object.entries(labels[x.id] ?? {})) }))
      const res = await api('grid.export', { title: lbl(e.plural, ui.lang), columns: columns.map((c) => ({ key: c.key, label: c.label, type: (c.type === 'status' || c.type === 'ref' || c.type === 'enum' || c.type === 'bool' ? 'text' : c.type) as any, total: c.total })), rows: all, format })
      if (res) toast(`Exported to ${res.file}`)
    } catch (err) {
      toast((err as Error).message, { intent: 'error' })
    }
  }

  useEffect(() => {
    if (!active) return
    const h = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'n' && canCreate) {
        ev.preventDefault()
        create()
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'e') {
        ev.preventDefault()
        exportAs('xlsx')
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'f') {
        ev.preventDefault()
        document.getElementById(`search-${entity}`)?.focus()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  const saveView = () => {
    const name = prompt('View name')
    if (!name) return
    const next = [...views.filter((v) => v.name !== name), { name, search, filters, sort }]
    setViews(next)
    try {
      localStorage.setItem(viewsKey, JSON.stringify(next))
    } catch {}
  }
  const quickFields = storedFields(e).filter((f) => (f.name === 'status' || f.name === 'stage' || f.name === 'project_id' || f.name === 'type' || f.name === 'kind') && f.list !== false).slice(0, 3)
  const fieldLabel = (name: string) => {
    const f = e.fields.find((x) => x.name === name)
    return f ? lbl(f.label, ui.lang) : name
  }

  return (
    <Page>
      <PageHeader
        icon={<Icon name={e.icon} style={{ width: 24, height: 24, color: tokens.colorBrandForeground1 }} />}
        title={lbl(e.plural, ui.lang)}
        subtitle={`${total.toLocaleString()} ${t('common.rows')}${selected.length ? ` · ${selected.length} ${t('common.selected')}` : ''}`}
        commands={
          <>
            {canCreate && <Button appearance="primary" icon={<Add20Regular />} onClick={create}>{t('common.new')}</Button>}
            {canDelete && !showDeleted && <Button appearance="subtle" icon={<Delete20Regular />} disabled={!selected.length} onClick={() => del(selected)}>{t('common.delete')}</Button>}
            {showDeleted && <Button appearance="subtle" icon={<ArrowUndo20Regular />} disabled={!selected.length} onClick={restore}>{t('common.restore')}</Button>}
            <Button appearance="subtle" icon={<ArrowClockwise20Regular />} onClick={refresh}>{t('common.refresh')}</Button>
            <Menu>
              <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<ArrowExport20Regular />}>{t('common.export')}</Button></MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <MenuItem onClick={() => exportAs('xlsx')}>{t('common.excel')} (.xlsx)</MenuItem>
                  <MenuItem onClick={() => exportAs('csv')}>{t('common.csv')}</MenuItem>
                  <MenuItem icon={<Print20Regular />} onClick={() => exportAs('pdf')}>PDF</MenuItem>
                  {hasPerm(perms, 'admin', 'settings') && ['customers', 'units', 'vendors', 'items', 'leads', 'contractors', 'employees'].includes(entity) && (
                    <>
                      <MenuDivider />
                      <MenuItem icon={<ArrowDownload20Regular />} onClick={() => ui.openTab({ kind: 'page', page: 'import', title: t('nav.import'), params: { kind: entity } })}>{t('nav.import')}…</MenuItem>
                    </>
                  )}
                </MenuList>
              </MenuPopover>
            </Menu>
          </>
        }
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, flexWrap: 'wrap' }}>
        <Input id={`search-${entity}`} contentBefore={<Search20Regular />} placeholder={`${t('common.search')}…`} value={search} onChange={(_, d) => setSearch(d.value)} style={{ width: 260 }} size="small" />
        {quickFields.map((f) => (
          <QuickFilter key={f.name} field={f} value={filters.find((x) => x.field === f.name && x.op === 'eq')?.value as string} onChange={(v) => setFilters([...filters.filter((x) => !(x.field === f.name && x.op === 'eq')), ...(v ? [{ field: f.name, op: 'eq' as const, value: v }] : [])])} />
        ))}
        <FilterBuilder entity={entity} onAdd={(f) => setFilters([...filters, f])} />
        <ColumnChooser columns={columns} storageKey={`list:${entity}`} />
        <Menu>
          <MenuTrigger disableButtonEnhancement><Button appearance="subtle" size="small" icon={<Eye20Regular />}>{t('common.views')}</Button></MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem onClick={() => { setSearch(''); setFilters([]); setSort([]) }}>{t('common.all')}</MenuItem>
              {views.map((v) => (
                <MenuItem key={v.name} onClick={() => { setSearch(v.search); setFilters(v.filters); setSort(v.sort) }}>{v.name}</MenuItem>
              ))}
              <MenuDivider />
              <MenuItem icon={<Save20Regular />} onClick={saveView}>{t('common.saveView')}</MenuItem>
              {views.length > 0 && <MenuItem onClick={() => { setViews([]); localStorage.removeItem(viewsKey) }}>Clear saved views</MenuItem>}
            </MenuList>
          </MenuPopover>
        </Menu>
        {canDelete && <Switch label={t('common.deletedRecords')} checked={showDeleted} onChange={(_, d) => setShowDeleted(d.checked)} />}
        {filters.length > 0 && (
          <TagGroup onDismiss={(_, d) => setFilters(filters.filter((_, i) => String(i) !== d.value))}>
            {filters.map((f, i) => (
              <Tag key={i} value={String(i)} size="small" dismissible dismissIcon={<Dismiss12Regular />}>
                {fieldLabel(f.field)} {f.op} {String(f.value ?? '')}
              </Tag>
            ))}
          </TagGroup>
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <DataGrid
          key={layoutKey}
          storageKey={`list:${entity}`}
          columns={columns}
          rows={rows}
          loading={q.isLoading}
          selectable
          onSelectionChange={setSelected}
          onOpen={open}
          sort={sort}
          onSortChange={setSort}
          onEndReached={useCallback(() => { if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage() }, [q])}
          fetchingMore={q.isFetchingNextPage}
          showTotals={false}
          onDeleteKey={del}
          emptyContent={<EmptyState filtered={!!(debounced || filters.length)} onCreate={canCreate ? create : undefined} onClear={() => { setSearch(''); setFilters([]) }} />}
        />
      </div>
      {q.isError && <Text style={{ padding: 12, color: tokens.colorPaletteRedForeground1 }}>{(q.error as Error).message}</Text>}
    </Page>
  )
}

function QuickFilter({ field, value, onChange }: { field: FieldDef; value?: string; onChange: (v: string | null) => void }) {
  const lang = useUi((s) => s.lang)
  if (field.type === 'enum')
    return (
      <Dropdown size="small" placeholder={lbl(field.label, lang)} value={value ? `${lbl(field.label, lang)}: ${value.replace(/_/g, ' ')}` : ''} selectedOptions={value ? [value] : []} onOptionSelect={(_, d) => onChange(d.optionValue === '__all' ? null : d.optionValue ?? null)} style={{ minWidth: 150 }}>
        <Option value="__all">All</Option>
        {(field.options ?? []).map((o) => (
          <Option key={o} value={o}>{o.replace(/_/g, ' ')}</Option>
        ))}
      </Dropdown>
    )
  return (
    <div style={{ width: 210 }}>
      <FieldInput bare size="small" field={field} value={value ?? null} record={{}} onChange={(v) => onChange((v as string) ?? null)} />
    </div>
  )
}

const OPS: { op: Filter['op']; label: string }[] = [
  { op: 'eq', label: '=' }, { op: 'ne', label: '≠' }, { op: 'like', label: 'contains' }, { op: 'gt', label: '>' }, { op: 'gte', label: '≥' }, { op: 'lt', label: '<' }, { op: 'lte', label: '≤' }, { op: 'null', label: 'is empty' }, { op: 'notnull', label: 'is not empty' }
]

function FilterBuilder({ entity, onAdd }: { entity: string; onAdd: (f: Filter) => void }) {
  const lang = useUi((s) => s.lang)
  const e = getEntity(entity)
  const fields = storedFields(e).filter((f) => !f.hidden && f.type !== 'json' && f.type !== 'image' && f.type !== 'longtext')
  const [field, setField] = useState<FieldDef | null>(null)
  const [op, setOp] = useState<Filter['op']>('eq')
  const [value, setValue] = useState<unknown>(null)
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={(_, d) => setOpen(d.open)} trapFocus>
      <PopoverTrigger disableButtonEnhancement>
        <Button appearance="subtle" size="small" icon={<Filter20Regular />}>Filter</Button>
      </PopoverTrigger>
      <PopoverSurface style={{ display: 'grid', gap: 8, width: 320 }}>
        <Caption1>Add a condition</Caption1>
        <Dropdown placeholder="Field" value={field ? lbl(field.label, lang) : ''} onOptionSelect={(_, d) => { setField(fields.find((f) => f.name === d.optionValue) ?? null); setValue(null) }}>
          {fields.map((f) => (
            <Option key={f.name} value={f.name}>{lbl(f.label, lang)}</Option>
          ))}
        </Dropdown>
        <Dropdown value={OPS.find((o) => o.op === op)?.label} onOptionSelect={(_, d) => setOp(d.optionValue as Filter['op'])}>
          {OPS.map((o) => (
            <Option key={o.op} value={o.op}>{o.label}</Option>
          ))}
        </Dropdown>
        {field && op !== 'null' && op !== 'notnull' && (op === 'like' ? <Input value={(value as string) ?? ''} onChange={(_, d) => setValue(d.value)} /> : <FieldInput bare field={{ ...field, readonly: false }} value={value} record={{}} onChange={setValue} />)}
        <Tooltip content="Add" relationship="label">
          <Button appearance="primary" disabled={!field} onClick={() => { onAdd({ field: field!.name, op, value }); setOpen(false); setField(null); setValue(null) }}>Apply</Button>
        </Tooltip>
      </PopoverSurface>
    </Popover>
  )
}
