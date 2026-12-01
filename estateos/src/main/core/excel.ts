/** Excel/CSV export of grids & reports, and the import wizard backend (parse → map → validate → commit). */
import { BrowserWindow, dialog } from 'electron'
import { writeFileSync, readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import type { ImportPreview, ImportResult, ReportColumn, Row } from '@shared/ipc'
import { parseMoney } from '@shared/money'
import { normalizeBdMobile, todayISO } from '@shared/bd'
import { db } from '../db/manager'
import { E } from './errors'
import { newId, findOne, findWhere } from './repo'
import type { Ctx } from './context'
import { saveEntityInTx } from './entity-service'
import { postOpening } from '../modules/accounts'

function win() {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
}

function cellValue(c: ReportColumn, v: unknown): unknown {
  if (v === null || v === undefined) return ''
  if (c.type === 'money') return Number(v) / 100
  if (c.type === 'number' || c.type === 'int' || c.type === 'percent') return Number(v)
  return v
}

export async function exportGrid(title: string, columns: ReportColumn[], rows: Row[], format: 'xlsx' | 'csv'): Promise<{ file: string } | null> {
  const safe = title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'export'
  const r = await dialog.showSaveDialog(win(), { defaultPath: `${safe}.${format}`, filters: [{ name: format.toUpperCase(), extensions: [format] }] })
  if (r.canceled || !r.filePath) return null
  if (format === 'csv') {
    const esc = (s: unknown) => {
      const t = String(s ?? '')
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
    }
    const lines = [columns.map((c) => esc(c.label)).join(','), ...rows.map((row) => columns.map((c) => esc(cellValue(c, row[c.key]))).join(','))]
    writeFileSync(r.filePath, '﻿' + lines.join('\r\n'), 'utf8')
    return { file: r.filePath }
  }
  const wb = new ExcelJS.Workbook()
  wb.creator = 'EstateOS'
  const ws = wb.addWorksheet(safe.slice(0, 31))
  ws.addRow([title]).font = { bold: true, size: 14 }
  ws.addRow([])
  const head = ws.addRow(columns.map((c) => c.label))
  head.font = { bold: true }
  head.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F1F1' } }
    cell.border = { bottom: { style: 'thin' } }
  })
  for (const row of rows) ws.addRow(columns.map((c) => cellValue(c, row[c.key])))
  const totalsNeeded = columns.some((c) => c.total)
  if (totalsNeeded) {
    const tr = ws.addRow(columns.map((c, i) => (i === 0 ? 'Total' : c.total ? rows.reduce((s, x) => s + (Number(cellValue(c, x[c.key])) || 0), 0) : '')))
    tr.font = { bold: true }
  }
  columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1)
    col.width = Math.max(10, Math.min(60, (c.width ?? 120) / 7))
    if (c.type === 'money') col.numFmt = '#,##,##0.00;[Red](#,##,##0.00)'
    if (c.type === 'number') col.numFmt = '#,##0.00'
    if (c.type === 'percent') col.numFmt = '0.0'
  })
  ws.views = [{ state: 'frozen', ySplit: 3 }]
  await wb.xlsx.writeFile(r.filePath)
  return { file: r.filePath }
}

// ------------------------------------------------------------------ import

interface ImportKind {
  id: string
  label: [string, string]
  entity?: string
  fields: { name: string; label: [string, string]; required?: boolean; type?: 'money' | 'number' | 'date' | 'phone' | 'bool' | 'text'; ref?: { entity: string; by: string[] } }[]
}

export const IMPORT_KINDS: ImportKind[] = [
  {
    id: 'customers',
    entity: 'customers',
    label: ['Customers', 'গ্রাহক'],
    fields: [
      { name: 'code', label: ['Code', 'কোড'] },
      { name: 'name', label: ['Name', 'নাম'], required: true },
      { name: 'name_bn', label: ['Name (Bangla)', 'নাম (বাংলা)'] },
      { name: 'mobile', label: ['Mobile', 'মোবাইল'], required: true, type: 'phone' },
      { name: 'email', label: ['Email', 'ইমেইল'] },
      { name: 'nid', label: ['NID', 'এনআইডি'] },
      { name: 'father_name', label: ["Father's name", 'পিতার নাম'] },
      { name: 'present_address', label: ['Present address', 'বর্তমান ঠিকানা'] },
      { name: 'permanent_address', label: ['Permanent address', 'স্থায়ী ঠিকানা'] },
      { name: 'district', label: ['District', 'জেলা'] },
      { name: 'occupation', label: ['Occupation', 'পেশা'] }
    ]
  },
  {
    id: 'units',
    entity: 'units',
    label: ['Units (flats, shops, parking)', 'ইউনিট'],
    fields: [
      { name: 'project_id', label: ['Project (code or name)', 'প্রকল্প'], required: true, ref: { entity: 'projects', by: ['code', 'name'] } },
      { name: 'building_id', label: ['Building (code or name)', 'ভবন'], required: true, ref: { entity: 'buildings', by: ['code', 'name'] } },
      { name: 'code', label: ['Unit code', 'ইউনিট কোড'], required: true },
      { name: 'floor', label: ['Floor', 'তলা'], required: true, type: 'number' },
      { name: 'type', label: ['Type (flat/shop/parking...)', 'ধরন'] },
      { name: 'size_sft', label: ['Size (sft)', 'আয়তন'], required: true, type: 'number' },
      { name: 'bedrooms', label: ['Bedrooms', 'বেডরুম'], type: 'number' },
      { name: 'bathrooms', label: ['Bathrooms', 'বাথরুম'], type: 'number' },
      { name: 'facing', label: ['Facing', 'মুখী'] },
      { name: 'base_rate', label: ['Rate per sft (Tk)', 'দর / বর্গফুট'], required: true, type: 'money' },
      { name: 'parking_charge', label: ['Parking charge (Tk)', 'পার্কিং'], type: 'money' },
      { name: 'utility_charge', label: ['Utility charge (Tk)', 'ইউটিলিটি'], type: 'money' },
      { name: 'status', label: ['Status', 'অবস্থা'] }
    ]
  },
  {
    id: 'vendors',
    entity: 'vendors',
    label: ['Vendors', 'সরবরাহকারী'],
    fields: [
      { name: 'code', label: ['Code', 'কোড'] },
      { name: 'name', label: ['Name', 'নাম'], required: true },
      { name: 'category', label: ['Category', 'ক্যাটাগরি'] },
      { name: 'contact_person', label: ['Contact person', 'যোগাযোগকারী'] },
      { name: 'mobile', label: ['Mobile', 'মোবাইল'], type: 'phone' },
      { name: 'address', label: ['Address', 'ঠিকানা'] },
      { name: 'tin', label: ['TIN', 'টিআইএন'] },
      { name: 'bin', label: ['BIN', 'বিআইএন'] }
    ]
  },
  {
    id: 'items',
    entity: 'items',
    label: ['Items / materials', 'আইটেম'],
    fields: [
      { name: 'code', label: ['Code', 'কোড'] },
      { name: 'name', label: ['Name', 'নাম'], required: true },
      { name: 'name_bn', label: ['Name (Bangla)', 'নাম (বাংলা)'] },
      { name: 'category_id', label: ['Category', 'ক্যাটাগরি'], ref: { entity: 'item_categories', by: ['name', 'code'] } },
      { name: 'uom', label: ['Unit (bag/kg/cft/nos...)', 'একক'], required: true },
      { name: 'reorder_level', label: ['Reorder level', 'রি-অর্ডার'], type: 'number' },
      { name: 'standard_rate', label: ['Standard rate (Tk)', 'আদর্শ দর'], type: 'money' }
    ]
  },
  {
    id: 'leads',
    entity: 'leads',
    label: ['Leads', 'লিড'],
    fields: [
      { name: 'name', label: ['Name', 'নাম'], required: true },
      { name: 'mobile', label: ['Mobile', 'মোবাইল'], required: true, type: 'phone' },
      { name: 'email', label: ['Email', 'ইমেইল'] },
      { name: 'source', label: ['Source', 'উৎস'] },
      { name: 'budget', label: ['Budget (Tk)', 'বাজেট'], type: 'money' },
      { name: 'notes', label: ['Notes', 'নোট'] }
    ]
  },
  {
    id: 'contractors',
    entity: 'contractors',
    label: ['Contractors', 'ঠিকাদার'],
    fields: [
      { name: 'name', label: ['Name', 'নাম'], required: true },
      { name: 'trade', label: ['Trade', 'কাজের ধরন'] },
      { name: 'mobile', label: ['Mobile', 'মোবাইল'], type: 'phone' },
      { name: 'address', label: ['Address', 'ঠিকানা'] },
      { name: 'tin', label: ['TIN', 'টিআইএন'] }
    ]
  },
  {
    id: 'employees',
    entity: 'employees',
    label: ['Employees', 'কর্মচারী'],
    fields: [
      { name: 'name', label: ['Name', 'নাম'], required: true },
      { name: 'designation', label: ['Designation', 'পদবি'] },
      { name: 'mobile', label: ['Mobile', 'মোবাইল'], type: 'phone' },
      { name: 'join_date', label: ['Joining date', 'যোগদান'], type: 'date' },
      { name: 'basic', label: ['Basic (Tk)', 'মূল বেতন'], required: true, type: 'money' },
      { name: 'house_rent', label: ['House rent (Tk)', 'বাড়ি ভাড়া'], type: 'money' },
      { name: 'medical', label: ['Medical (Tk)', 'চিকিৎসা'], type: 'money' },
      { name: 'conveyance', label: ['Conveyance (Tk)', 'যাতায়াত'], type: 'money' }
    ]
  },
  {
    id: 'opening_balances',
    label: ['Opening balances (by account code)', 'প্রারম্ভিক জের'],
    fields: [
      { name: 'account_code', label: ['Account code', 'হিসাব কোড'], required: true },
      { name: 'debit', label: ['Debit (Tk)', 'ডেবিট'], type: 'money' },
      { name: 'credit', label: ['Credit (Tk)', 'ক্রেডিট'], type: 'money' }
    ]
  },
  {
    id: 'bank_statement',
    label: ['Bank statement (for reconciliation)', 'ব্যাংক স্টেটমেন্ট'],
    fields: [
      { name: 'date', label: ['Date', 'তারিখ'], required: true, type: 'date' },
      { name: 'description', label: ['Description', 'বিবরণ'] },
      { name: 'reference', label: ['Reference / cheque', 'রেফারেন্স'] },
      { name: 'withdrawal', label: ['Withdrawal / debit (Tk)', 'উত্তোলন'], type: 'money' },
      { name: 'deposit', label: ['Deposit / credit (Tk)', 'জমা'], type: 'money' },
      { name: 'balance', label: ['Balance (Tk)', 'জের'], type: 'money' }
    ]
  }
]

const parsed = new Map<string, { headers: string[]; rows: Row[] }>()

function toText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object' && v && 'text' in (v as any)) return String((v as any).text)
  if (typeof v === 'object' && v && 'result' in (v as any)) return String((v as any).result)
  return String(v).trim()
}

async function readSheet(file: string): Promise<{ headers: string[]; rows: Row[] }> {
  if (file.toLowerCase().endsWith('.csv')) {
    const txt = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    const lines = txt.split(/\r?\n/).filter((l) => l.trim())
    const split = (l: string) => {
      const out: string[] = []
      let cur = ''
      let q = false
      for (let i = 0; i < l.length; i++) {
        const ch = l[i]
        if (q) {
          if (ch === '"' && l[i + 1] === '"') {
            cur += '"'
            i++
          } else if (ch === '"') q = false
          else cur += ch
        } else if (ch === '"') q = true
        else if (ch === ',') {
          out.push(cur)
          cur = ''
        } else cur += ch
      }
      out.push(cur)
      return out.map((x) => x.trim())
    }
    const headers = split(lines[0])
    return { headers, rows: lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [headers[i] ?? `col${i}`, v]))) }
  }
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(file)
  const ws = wb.worksheets[0]
  if (!ws) throw E.validation('The workbook has no sheets.')
  let headerRow = 1
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const vals = (ws.getRow(r).values as unknown[]).slice(1).filter((v) => toText(v))
    if (vals.length >= 2) {
      headerRow = r
      break
    }
  }
  const headers = (ws.getRow(headerRow).values as unknown[]).slice(1).map((v, i) => toText(v) || `Column ${i + 1}`)
  const rows: Row[] = []
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const vals = (ws.getRow(r).values as unknown[]).slice(1)
    if (!vals.some((v) => toText(v))) continue
    rows.push(Object.fromEntries(headers.map((h, i) => [h, toText(vals[i])])))
  }
  return { headers, rows }
}

export async function parseImport(kind: string): Promise<ImportPreview | null> {
  if (!IMPORT_KINDS.some((k) => k.id === kind)) throw E.validation('Unknown import type')
  const r = await dialog.showOpenDialog(win(), { properties: ['openFile'], filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv'] }] })
  if (r.canceled || !r.filePaths[0]) return null
  const data = await readSheet(r.filePaths[0])
  const token = newId()
  parsed.set(token, data)
  return { headers: data.headers, sample: data.rows.slice(0, 20), totalRows: data.rows.length, token }
}

function parseDate(v: string): string | null {
  if (!v) return null
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3]
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  const n = Number(v)
  if (Number.isFinite(n) && n > 20000 && n < 80000) return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10)
  return null
}

export async function commitImport(ctx: Ctx, kind: string, token: string, mapping: Record<string, string>, dryRun = false): Promise<ImportResult> {
  const k = IMPORT_KINDS.find((x) => x.id === kind)
  const data = parsed.get(token)
  if (!k || !data) throw E.validation('Import session expired. Choose the file again.')
  const res: ImportResult = { inserted: 0, updated: 0, errors: [] }
  const ROLLBACK = new Error('__dry_run__')
  try {
    await db()
      .db.transaction()
      .execute(async (q) => {
        const refCache = new Map<string, string | null>()
        const resolveRef = async (entity: string, by: string[], value: string) => {
          const key = `${entity}:${value.toLowerCase()}`
          if (refCache.has(key)) return refCache.get(key)!
          let found: string | null = null
          for (const f of by) {
            const rows = await findWhere(q, ctx, entity, {})
            const hit = rows.find((r) => String(r[f] ?? '').toLowerCase() === value.toLowerCase())
            if (hit) {
              found = hit.id
              break
            }
          }
          refCache.set(key, found)
          return found
        }
        const openingLines: { account_id: string; amount: number }[] = []
        for (let i = 0; i < data.rows.length; i++) {
          const src = data.rows[i]
          const rec: Row = {}
          try {
            for (const f of k.fields) {
              const col = mapping[f.name]
              const raw = col ? String(src[col] ?? '').trim() : ''
              if (!raw) {
                if (f.required) throw new Error(`${f.label[0]} is empty`)
                continue
              }
              let v: unknown = raw
              if (f.type === 'money') {
                v = parseMoney(raw)
                if (v === null) throw new Error(`${f.label[0]}: "${raw}" is not an amount`)
              } else if (f.type === 'number') {
                v = Number(raw.replace(/,/g, ''))
                if (!Number.isFinite(v as number)) throw new Error(`${f.label[0]}: "${raw}" is not a number`)
              } else if (f.type === 'date') {
                v = parseDate(raw)
                if (!v) throw new Error(`${f.label[0]}: "${raw}" is not a date`)
              } else if (f.type === 'phone') {
                v = normalizeBdMobile(raw) ?? raw
              }
              if (f.ref) {
                const id = await resolveRef(f.ref.entity, f.ref.by, raw)
                if (!id) throw new Error(`${f.label[0]} "${raw}" not found`)
                v = id
              }
              if (typeof v === 'string' && !f.ref && ['type', 'status', 'source', 'category', 'trade', 'uom', 'facing'].includes(f.name)) v = v.toLowerCase().replace(/[ -]/g, '_')
              rec[f.name] = v
            }
            if (kind === 'opening_balances') {
              const acc = await findOne(q, ctx, 'accounts', { code: rec.account_code })
              if (!acc) throw new Error(`Account code ${rec.account_code} not found`)
              openingLines.push({ account_id: acc.id, amount: Number(rec.debit || 0) - Number(rec.credit || 0) })
              res.inserted++
              continue
            }
            if (kind === 'bank_statement') {
              const bankId = mapping.__bank_account_id
              if (!bankId) throw new Error('Choose the bank account')
              await saveEntityInTx(q, ctx, { entity: 'bank_statement_lines', data: { ...rec, bank_account_id: bankId, match_status: 'unmatched' } })
              res.inserted++
              continue
            }
            const entity = k.entity!
            let existing: Row | null = null
            if (rec.code) existing = await findOne(q, ctx, entity, kind === 'units' ? { code: rec.code, project_id: rec.project_id } : { code: rec.code })
            else if (rec.mobile && (entity === 'customers' || entity === 'leads')) existing = await findOne(q, ctx, entity, { mobile: rec.mobile })
            await saveEntityInTx(q, ctx, { entity, data: existing ? { ...existing, ...rec, version: existing.version } : rec })
            if (existing) res.updated++
            else res.inserted++
          } catch (e) {
            res.errors.push({ row: i + 2, message: (e as Error).message })
          }
        }
        if (openingLines.length && !res.errors.length) await postOpening(q, ctx, mapping.__date || todayISO(), openingLines)
        if (dryRun || res.errors.length) throw ROLLBACK
      })
  } catch (e) {
    if (e !== ROLLBACK) throw e
    if (!dryRun && res.errors.length) {
      res.inserted = 0
      res.updated = 0
    }
  }
  if (!dryRun && !res.errors.length) parsed.delete(token)
  return res
}

export async function importTemplate(kind: string): Promise<{ file: string } | null> {
  const k = IMPORT_KINDS.find((x) => x.id === kind)
  if (!k) throw E.validation('Unknown import type')
  return exportGrid(`${k.label[0]} import template`, k.fields.map((f) => ({ key: f.name, label: f.label[0], type: 'text' })), [], 'xlsx')
}

// ------------------------------------------------------------------ BOQ
export async function exportBoq(ctx: Ctx, projectId: string) {
  const rows = await findWhere(db().db, ctx, 'boq_items', { project_id: projectId }, { field: 'sort_key' })
  return exportGrid('BOQ', [{ key: 'code', label: 'Item no.' }, { key: 'description', label: 'Description', width: 400 }, { key: 'unit', label: 'Unit' }, { key: 'quantity', label: 'Quantity', type: 'number' }, { key: 'material_rate', label: 'Material rate', type: 'money' }, { key: 'labor_rate', label: 'Labour rate', type: 'money' }, { key: 'equipment_rate', label: 'Equipment rate', type: 'money' }, { key: 'rate', label: 'Rate', type: 'money' }, { key: 'amount', label: 'Amount', type: 'money', total: true }, { key: 'is_group', label: 'Group (1/0)' }], rows.map((r) => ({ ...r, is_group: r.is_group ? 1 : 0 })), 'xlsx')
}

export async function importBoq(ctx: Ctx, projectId: string): Promise<ImportResult | null> {
  const r = await dialog.showOpenDialog(win(), { properties: ['openFile'], filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv'] }] })
  if (r.canceled || !r.filePaths[0]) return null
  const data = await readSheet(r.filePaths[0])
  const pick = (row: Row, ...names: string[]) => {
    for (const n of names) {
      const k = Object.keys(row).find((h) => h.toLowerCase().replace(/[^a-z]/g, '').startsWith(n))
      if (k && row[k] !== '') return row[k]
    }
    return ''
  }
  const res: ImportResult = { inserted: 0, updated: 0, errors: [] }
  const sorted = data.rows.map((row, i) => ({ row, i })).sort((a, b) => String(pick(a.row, 'item', 'code', 'no')).split('.').length - String(pick(b.row, 'item', 'code', 'no')).split('.').length)
  await db()
    .db.transaction()
    .execute(async (q) => {
      for (const { row, i } of sorted) {
        try {
          const code = String(pick(row, 'item', 'code', 'no', 'sl'))
          const description = String(pick(row, 'desc', 'particular', 'work'))
          if (!code || !description) throw new Error('Item no. and description are required')
          const toP = (v: string) => (v ? parseMoney(v) ?? 0 : 0)
          const rec: Row = { project_id: projectId, code, description, unit: String(pick(row, 'unit', 'uom')), quantity: Number(String(pick(row, 'qty', 'quantity')).replace(/,/g, '')) || 0, material_rate: toP(String(pick(row, 'material'))), labor_rate: toP(String(pick(row, 'labour', 'labor'))), equipment_rate: toP(String(pick(row, 'equipment'))), rate: toP(String(pick(row, 'rate'))), is_group: ['1', 'yes', 'true', 'y'].includes(String(pick(row, 'group')).toLowerCase()) }
          const existing = await findOne(q, ctx, 'boq_items', { project_id: projectId, code })
          await saveEntityInTx(q, ctx, { entity: 'boq_items', data: existing ? { ...existing, ...rec, version: existing.version, revision: Number(existing.revision || 0) + 1 } : rec })
          if (existing) res.updated++
          else res.inserted++
        } catch (e) {
          res.errors.push({ row: i + 2, message: (e as Error).message })
        }
      }
    })
  return res
}
