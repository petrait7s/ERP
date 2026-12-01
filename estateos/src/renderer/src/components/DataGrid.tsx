/**
 * Virtualised data grid (TanStack Table + Virtual): resize, reorder (drag headers), pin, hide, multi-sort (shift+click),
 * grouping, totals row, row selection, keyboard navigation, copy to clipboard. Column layout persists per storageKey.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useReactTable, getCoreRowModel, getSortedRowModel, getGroupedRowModel, getExpandedRowModel, flexRender, type ColumnDef, type SortingState, type ColumnSizingState, type VisibilityState, type ColumnOrderState, type ColumnPinningState, type GroupingState, type RowSelectionState } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { makeStyles, tokens, Checkbox, Menu, MenuTrigger, MenuPopover, MenuList, MenuItem, MenuDivider, MenuItemCheckbox, Button, Spinner, Text } from '@fluentui/react-components'
import { ArrowSortUp16Regular, ArrowSortDown16Regular, MoreVertical16Regular, ChevronRight16Regular, ChevronDown16Regular, Pin16Regular } from '@fluentui/react-icons'
import type { Row } from '@shared/ipc'
import { useFmt } from '../lib/format'
import { StatusBadge } from './ui'

export interface GridColumn {
  key: string
  label: string
  type?: 'text' | 'money' | 'number' | 'int' | 'percent' | 'date' | 'bool' | 'enum' | 'status' | 'ref'
  width?: number
  total?: boolean
  render?: (row: Row) => ReactNode
  sortable?: boolean
}

const useStyles = makeStyles({
  wrap: { position: 'relative', height: '100%', overflow: 'auto', outline: 'none', background: tokens.colorNeutralBackground1 },
  head: { position: 'sticky', top: 0, zIndex: 3, display: 'flex', background: tokens.colorNeutralBackground2, borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, minWidth: 'fit-content' },
  th: { position: 'relative', display: 'flex', alignItems: 'center', gap: '4px', padding: '0 8px', height: '34px', fontSize: '12px', fontWeight: 600, color: tokens.colorNeutralForeground2, userSelect: 'none', flexShrink: 0, borderRight: `1px solid ${tokens.colorNeutralStroke3}`, background: tokens.colorNeutralBackground2 },
  row: { display: 'flex', position: 'absolute', left: 0, minWidth: '100%', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'default', fontSize: '13px', alignItems: 'center' },
  td: { padding: '0 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0, height: '100%', display: 'flex', alignItems: 'center' },
  focus: { boxShadow: `inset 0 0 0 1px ${tokens.colorBrandStroke1}` },
  foot: { position: 'sticky', bottom: 0, zIndex: 3, display: 'flex', background: tokens.colorNeutralBackground3, borderTop: `1px solid ${tokens.colorNeutralStroke2}`, fontWeight: 600, fontSize: '13px', minWidth: 'fit-content', height: '32px', alignItems: 'center' },
  pinned: { position: 'sticky', left: 0, zIndex: 2, background: 'inherit' }
})

interface Props {
  columns: GridColumn[]
  rows: Row[]
  storageKey?: string
  loading?: boolean
  onOpen?: (row: Row) => void
  selectable?: boolean
  onSelectionChange?: (rows: Row[]) => void
  /** Server-side sorting: grid reports sort changes and does not sort locally. */
  sort?: { field: string; dir: 'asc' | 'desc' }[]
  onSortChange?: (s: { field: string; dir: 'asc' | 'desc' }[]) => void
  onEndReached?: () => void
  fetchingMore?: boolean
  totals?: Row
  showTotals?: boolean
  onDeleteKey?: (rows: Row[]) => void
  emptyContent?: ReactNode
  rowStyle?: (row: Row) => React.CSSProperties | undefined
}

function load<T>(key: string | undefined, sub: string, def: T): T {
  if (!key) return def
  try {
    const v = localStorage.getItem(`grid:${key}:${sub}`)
    return v ? (JSON.parse(v) as T) : def
  } catch {
    return def
  }
}
function store(key: string | undefined, sub: string, v: unknown) {
  if (!key) return
  try {
    localStorage.setItem(`grid:${key}:${sub}`, JSON.stringify(v))
  } catch {}
}

export function DataGrid({ columns, rows, storageKey, loading, onOpen, selectable, onSelectionChange, sort, onSortChange, onEndReached, fetchingMore, totals, showTotals = true, onDeleteKey, emptyContent, rowStyle }: Props) {
  const s = useStyles()
  const fmt = useFmt()
  const parentRef = useRef<HTMLDivElement>(null)
  const [sorting, setSorting] = useState<SortingState>(() => (sort ? sort.map((x) => ({ id: x.field, desc: x.dir === 'desc' })) : load(storageKey, 'sort', [])))
  const [sizing, setSizing] = useState<ColumnSizingState>(() => load(storageKey, 'sizing', {}))
  const [visibility, setVisibility] = useState<VisibilityState>(() => load(storageKey, 'visibility', {}))
  const [order, setOrder] = useState<ColumnOrderState>(() => load(storageKey, 'order', []))
  const [pinning, setPinning] = useState<ColumnPinningState>(() => load(storageKey, 'pinning', { left: [] }))
  const [grouping, setGrouping] = useState<GroupingState>(() => load(storageKey, 'grouping', []))
  const [selection, setSelection] = useState<RowSelectionState>({})
  const [focusIdx, setFocusIdx] = useState(0)
  const [dragCol, setDragCol] = useState<string | null>(null)
  const anchor = useRef<number | null>(null)

  useEffect(() => store(storageKey, 'sizing', sizing), [sizing, storageKey])
  useEffect(() => store(storageKey, 'visibility', visibility), [visibility, storageKey])
  useEffect(() => store(storageKey, 'order', order), [order, storageKey])
  useEffect(() => store(storageKey, 'pinning', pinning), [pinning, storageKey])
  useEffect(() => store(storageKey, 'grouping', grouping), [grouping, storageKey])
  useEffect(() => {
    if (!onSortChange) store(storageKey, 'sort', sorting)
  }, [sorting, storageKey, onSortChange])

  const display = (c: GridColumn, r: Row): ReactNode => {
    if (c.render) return c.render(r)
    const v = r[c.key]
    if (v === null || v === undefined || v === '') return ''
    switch (c.type) {
      case 'money':
        return fmt.money(Number(v), false)
      case 'number':
        return fmt.num(Number(v))
      case 'int':
        return fmt.int(Number(v))
      case 'percent':
        return fmt.pct(Number(v))
      case 'date':
        return fmt.date(String(v))
      case 'bool':
        return v ? '✓' : ''
      case 'status':
        return <StatusBadge value={String(v)} />
      case 'enum':
        return fmt.enum(String(v))
      default:
        return typeof v === 'string' && /^[a-z]+(_[a-z]+)+$/.test(v) ? fmt.enum(v) : String(v)
    }
  }
  const isNum = (c: GridColumn) => ['money', 'number', 'int', 'percent'].includes(c.type ?? '')

  const defs = useMemo<ColumnDef<Row>[]>(() => {
    const d: ColumnDef<Row>[] = columns.map((c) => ({
      id: c.key,
      accessorFn: (r: Row) => r[c.key],
      header: c.label,
      size: c.width ?? (isNum(c) ? 130 : c.type === 'date' ? 105 : c.type === 'status' ? 120 : 170),
      minSize: 50,
      enableSorting: c.sortable !== false,
      meta: c,
      aggregationFn: isNum(c) ? 'sum' : undefined,
      cell: (ctx) => display(c, ctx.row.original),
      aggregatedCell: (ctx) => (isNum(c) ? <b>{display(c, { [c.key]: ctx.getValue() })}</b> : null)
    }))
    if (selectable)
      d.unshift({
        id: '__sel',
        size: 36,
        enableResizing: false,
        enableSorting: false,
        header: ({ table }) => <Checkbox aria-label="Select all" checked={table.getIsAllRowsSelected() ? true : table.getIsSomeRowsSelected() ? 'mixed' : false} onChange={() => table.toggleAllRowsSelected()} />,
        cell: ({ row }) => <Checkbox aria-label="Select row" checked={row.getIsSelected()} onClick={(e) => e.stopPropagation()} onChange={() => row.toggleSelected()} />
      })
    return d
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, selectable, fmt.lang])

  const table = useReactTable({
    data: rows,
    columns: defs,
    state: { sorting, columnSizing: sizing, columnVisibility: visibility, columnOrder: order, columnPinning: pinning, grouping, rowSelection: selection },
    getRowId: (r, i) => String(r.id ?? i),
    columnResizeMode: 'onChange',
    enableMultiSort: true,
    manualSorting: !!onSortChange,
    onSortingChange: (u) => {
      const next = typeof u === 'function' ? u(sorting) : u
      setSorting(next)
      onSortChange?.(next.map((x) => ({ field: x.id, dir: x.desc ? 'desc' : 'asc' })))
    },
    onColumnSizingChange: setSizing,
    onColumnVisibilityChange: setVisibility,
    onColumnOrderChange: setOrder,
    onColumnPinningChange: setPinning,
    onGroupingChange: setGrouping,
    onRowSelectionChange: setSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getGroupedRowModel: getGroupedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    autoResetExpanded: false
  })

  useEffect(() => {
    onSelectionChange?.(table.getSelectedRowModel().rows.map((r) => r.original))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection])
  useEffect(() => setSelection({}), [rows])

  const flat = table.getRowModel().rows
  const rowH = getComputedStyle(document.documentElement).getPropertyValue('--eos-row-h') ? 32 : 32
  const virt = useVirtualizer({ count: flat.length, getScrollElement: () => parentRef.current, estimateSize: () => rowH, overscan: 14 })
  const items = virt.getVirtualItems()
  useEffect(() => {
    const last = items[items.length - 1]
    if (last && onEndReached && last.index >= flat.length - 20) onEndReached()
  }, [items, flat.length, onEndReached])

  const leafCols = table.getVisibleLeafColumns()
  const width = table.getTotalSize()
  const pinnedLeft = pinning.left ?? []
  const leftOffset = (id: string) => {
    let x = 0
    for (const c of leafCols) {
      if (c.id === id) break
      if (pinnedLeft.includes(c.id) || c.id === '__sel') x += c.getSize()
    }
    return x
  }

  const copySelection = () => {
    const sel = table.getSelectedRowModel().rows
    const src = sel.length ? sel : flat[focusIdx] ? [flat[focusIdx]] : []
    const cols = leafCols.filter((c) => c.id !== '__sel')
    const txt = [cols.map((c) => String(c.columnDef.header)).join('\t'), ...src.map((r) => cols.map((c) => { const m = c.columnDef.meta as GridColumn; const v = r.original[c.id]; return m?.type === 'money' && v !== null && v !== undefined ? (Number(v) / 100).toFixed(2) : v ?? '' }).join('\t'))].join('\n')
    navigator.clipboard.writeText(txt)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const n = Math.min(flat.length - 1, focusIdx + 1)
      setFocusIdx(n)
      virt.scrollToIndex(n)
      if (e.shiftKey && selectable) flat[n]?.toggleSelected(true)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const n = Math.max(0, focusIdx - 1)
      setFocusIdx(n)
      virt.scrollToIndex(n)
      if (e.shiftKey && selectable) flat[n]?.toggleSelected(true)
    } else if (e.key === 'PageDown') {
      const n = Math.min(flat.length - 1, focusIdx + 15)
      setFocusIdx(n)
      virt.scrollToIndex(n)
    } else if (e.key === 'PageUp') {
      const n = Math.max(0, focusIdx - 15)
      setFocusIdx(n)
      virt.scrollToIndex(n)
    } else if (e.key === 'Enter' && flat[focusIdx] && !flat[focusIdx].getIsGrouped()) onOpen?.(flat[focusIdx].original)
    else if (e.key === ' ' && selectable && flat[focusIdx]) {
      e.preventDefault()
      flat[focusIdx].toggleSelected()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') copySelection()
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && selectable) {
      e.preventDefault()
      table.toggleAllRowsSelected(true)
    } else if (e.key === 'Delete' && onDeleteKey) {
      const sel = table.getSelectedRowModel().rows.map((r) => r.original)
      onDeleteKey(sel.length ? sel : flat[focusIdx] ? [flat[focusIdx].original] : [])
    }
  }

  const computedTotals = useMemo(() => {
    if (totals) return totals
    const t: Row = {}
    for (const c of columns) if (c.total || (c.type === 'money' && c.total !== false)) t[c.key] = rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0)
    return t
  }, [columns, rows, totals])
  const hasTotals = showTotals && Object.keys(computedTotals).length > 0 && rows.length > 0

  return (
    <div ref={parentRef} className={s.wrap} tabIndex={0} onKeyDown={onKey} role="grid" aria-rowcount={flat.length}>
      <div className={s.head} style={{ width }}>
        {table.getHeaderGroups()[0].headers.map((h) => {
          const meta = h.column.columnDef.meta as GridColumn | undefined
          const pinned = h.column.id === '__sel' || pinnedLeft.includes(h.column.id)
          const sorted = h.column.getIsSorted()
          return (
            <div
              key={h.id}
              className={s.th}
              style={{ width: h.getSize(), justifyContent: meta && isNum(meta) ? 'flex-end' : undefined, ...(pinned ? { position: 'sticky', left: leftOffset(h.column.id), zIndex: 4 } : {}) }}
              draggable={h.column.id !== '__sel'}
              onDragStart={() => setDragCol(h.column.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (!dragCol || dragCol === h.column.id) return
                const ids = table.getAllLeafColumns().map((c) => c.id)
                const cur = order.length ? order.filter((x) => ids.includes(x)).concat(ids.filter((x) => !order.includes(x))) : ids
                const from = cur.indexOf(dragCol)
                const to = cur.indexOf(h.column.id)
                const next = [...cur]
                next.splice(from, 1)
                next.splice(to, 0, dragCol)
                setOrder(next)
              }}
            >
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', cursor: h.column.getCanSort() ? 'pointer' : 'default', textAlign: meta && isNum(meta) ? 'right' : undefined }} onClick={h.column.getCanSort() ? (e) => h.column.toggleSorting(undefined, e.shiftKey) : undefined}>
                {flexRender(h.column.columnDef.header, h.getContext())}
              </span>
              {sorted === 'asc' && <ArrowSortUp16Regular />}
              {sorted === 'desc' && <ArrowSortDown16Regular />}
              {pinnedLeft.includes(h.column.id) && <Pin16Regular />}
              {h.column.id !== '__sel' && (
                <Menu>
                  <MenuTrigger disableButtonEnhancement>
                    <Button size="small" appearance="transparent" icon={<MoreVertical16Regular />} style={{ minWidth: 18, width: 18, height: 22 }} aria-label="Column options" />
                  </MenuTrigger>
                  <MenuPopover>
                    <MenuList>
                      <MenuItem onClick={() => h.column.toggleSorting(false)}>Sort ascending</MenuItem>
                      <MenuItem onClick={() => h.column.toggleSorting(true)}>Sort descending</MenuItem>
                      <MenuItem onClick={() => h.column.clearSorting()}>Clear sort</MenuItem>
                      <MenuDivider />
                      <MenuItem onClick={() => setPinning({ left: pinnedLeft.includes(h.column.id) ? pinnedLeft.filter((x) => x !== h.column.id) : [...pinnedLeft, h.column.id] })}>{pinnedLeft.includes(h.column.id) ? 'Unpin' : 'Pin left'}</MenuItem>
                      <MenuItem onClick={() => setGrouping(grouping.includes(h.column.id) ? grouping.filter((x) => x !== h.column.id) : [...grouping, h.column.id])}>{grouping.includes(h.column.id) ? 'Remove grouping' : 'Group by this column'}</MenuItem>
                      <MenuItem onClick={() => h.column.toggleVisibility(false)}>Hide column</MenuItem>
                      <MenuDivider />
                      <MenuItem onClick={() => { setSizing({}); setOrder([]); setVisibility({}); setPinning({ left: [] }); setGrouping([]) }}>Reset layout</MenuItem>
                    </MenuList>
                  </MenuPopover>
                </Menu>
              )}
              {h.column.getCanResize() && <div onMouseDown={h.getResizeHandler()} onDoubleClick={() => h.column.resetSize()} className={`eos-resizer ${h.column.getIsResizing() ? 'active' : ''}`} />}
            </div>
          )
        })}
      </div>
      {loading && !rows.length ? (
        <div style={{ padding: 16 }}>
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="skeleton" style={{ height: 20, margin: '10px 0', width: `${95 - (i % 4) * 8}%` }} />
          ))}
        </div>
      ) : !rows.length ? (
        emptyContent
      ) : (
        <div style={{ height: virt.getTotalSize(), position: 'relative', width }}>
          {items.map((vi) => {
            const r = flat[vi.index]
            const grouped = r.getIsGrouped()
            return (
              <div
                key={r.id}
                className={`${s.row} eos-grid-row ${r.getIsSelected() ? 'selected' : ''} ${vi.index === focusIdx ? s.focus : ''}`}
                style={{ top: vi.start, height: vi.size, width, background: grouped ? tokens.colorNeutralBackground2 : undefined, ...(rowStyle?.(r.original) ?? {}) }}
                onClick={(e) => {
                  setFocusIdx(vi.index)
                  if (grouped) return r.toggleExpanded()
                  if (selectable && (e.ctrlKey || e.metaKey)) r.toggleSelected()
                  else if (selectable && e.shiftKey && anchor.current !== null) {
                    const [a, b] = [Math.min(anchor.current, vi.index), Math.max(anchor.current, vi.index)]
                    for (let i = a; i <= b; i++) flat[i]?.toggleSelected(true)
                  }
                  anchor.current = vi.index
                }}
                onDoubleClick={() => !grouped && onOpen?.(r.original)}
                role="row"
              >
                {r.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta as GridColumn | undefined
                  const pinned = cell.column.id === '__sel' || pinnedLeft.includes(cell.column.id)
                  return (
                    <div key={cell.id} className={s.td} role="gridcell" style={{ width: cell.column.getSize(), justifyContent: meta && isNum(meta) ? 'flex-end' : undefined, fontVariantNumeric: meta && isNum(meta) ? 'tabular-nums' : undefined, ...(pinned ? { position: 'sticky', left: leftOffset(cell.column.id), zIndex: 1, background: tokens.colorNeutralBackground1 } : {}) }}>
                      {cell.getIsGrouped() ? (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 600 }}>
                          {r.getIsExpanded() ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                          {meta ? display(meta, r.original) || '—' : null} <Text size={200}>({r.subRows.length})</Text>
                        </span>
                      ) : cell.getIsAggregated() ? (
                        flexRender(cell.column.columnDef.aggregatedCell ?? cell.column.columnDef.cell, cell.getContext())
                      ) : cell.getIsPlaceholder() ? null : (
                        flexRender(cell.column.columnDef.cell, cell.getContext())
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
      {fetchingMore && (
        <div style={{ position: 'sticky', bottom: 34, display: 'flex', justifyContent: 'center' }}>
          <Spinner size="tiny" />
        </div>
      )}
      {hasTotals && (
        <div className={s.foot} style={{ width }}>
          {leafCols.map((c, i) => {
            const meta = c.columnDef.meta as GridColumn | undefined
            const v = computedTotals[c.id]
            return (
              <div key={c.id} className={s.td} style={{ width: c.getSize(), justifyContent: meta && isNum(meta) ? 'flex-end' : undefined, fontVariantNumeric: 'tabular-nums' }}>
                {i === (selectable ? 1 : 0) ? 'Total' : v !== undefined && meta ? display(meta, { [c.id]: v }) : ''}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ColumnChooser({ columns, storageKey }: { columns: GridColumn[]; storageKey: string }) {
  const [vis, setVis] = useState<VisibilityState>(() => load(storageKey, 'visibility', {}))
  const checked = columns.filter((c) => vis[c.key] !== false).map((c) => c.key)
  return (
    <Menu checkedValues={{ cols: checked }} onCheckedValueChange={(_, d) => {
      const next: VisibilityState = {}
      for (const c of columns) next[c.key] = d.checkedItems.includes(c.key)
      setVis(next)
      store(storageKey, 'visibility', next)
      window.dispatchEvent(new CustomEvent('eos-grid-layout', { detail: storageKey }))
    }}>
      <MenuTrigger disableButtonEnhancement>
        <Button appearance="subtle" size="small">Columns</Button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList style={{ maxHeight: 380, overflowY: 'auto' }}>
          {columns.map((c) => (
            <MenuItemCheckbox key={c.key} name="cols" value={c.key}>
              {c.label}
            </MenuItemCheckbox>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  )
}
