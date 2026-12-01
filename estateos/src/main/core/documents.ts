/** Document vault: files attached to any record, stored under userData/vault with checksum and version history. */
import { app, BrowserWindow, dialog, shell } from 'electron'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Row } from '@shared/ipc'
import { db } from '../db/manager'
import { E } from './errors'
import { findWhere, insertRow, mustFind, newId, softDelete } from './repo'
import type { Ctx } from './context'
import { audit } from './audit'

const MIME: Record<string, string> = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.txt': 'text/plain', '.csv': 'text/csv', '.dwg': 'application/acad', '.zip': 'application/zip'
}

export function vaultDir(companyId: string): string {
  const d = join(app.getPath('userData'), 'vault', companyId)
  mkdirSync(d, { recursive: true })
  return d
}

export function storedPath(ctx: Ctx, doc: Row): string {
  return join(vaultDir(ctx.companyId), doc.stored_name)
}

export async function storeFile(ctx: Ctx, src: string | { name: string; data: Buffer }, meta: { entity: string; recordId: string; category: string; title?: string; caption?: string; groupId?: string; expiry_date?: string }): Promise<Row> {
  const name = typeof src === 'string' ? basename(src) : src.name
  const ext = extname(name).toLowerCase()
  const stored = `${newId()}${ext}`
  const dest = join(vaultDir(ctx.companyId), stored)
  if (typeof src === 'string') copyFileSync(src, dest)
  else writeFileSync(dest, src.data)
  const buf = readFileSync(dest)
  const sha = createHash('sha256').update(buf).digest('hex')
  const q = db().db
  let version = 1
  let groupId = meta.groupId ?? newId()
  if (meta.groupId) {
    const prev = await findWhere(q, ctx, 'documents', { group_id: meta.groupId })
    version = Math.max(0, ...prev.map((p) => Number(p.doc_version || 1))) + 1
  }
  const row = await insertRow(q, ctx, 'documents', {
    title: meta.title || name,
    category: meta.category || 'other',
    entity: meta.entity,
    record_id: meta.recordId,
    file_name: name,
    stored_name: stored,
    mime: MIME[ext] ?? 'application/octet-stream',
    size: statSync(dest).size,
    doc_version: version,
    group_id: groupId,
    sha256: sha,
    caption: meta.caption ?? null,
    expiry_date: meta.expiry_date ?? null
  })
  groupId = row.group_id
  await audit(q, ctx, 'attach', meta.entity, meta.recordId, `Attached ${name}${version > 1 ? ` (v${version})` : ''}`)
  return row
}

export async function attachViaDialog(ctx: Ctx, p: { entity: string; recordId: string; category: string; title?: string; caption?: string; groupId?: string }): Promise<Row[]> {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const r = await dialog.showOpenDialog(win, { properties: p.groupId ? ['openFile'] : ['openFile', 'multiSelections'], filters: [{ name: 'Documents & images', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'csv', 'dwg', 'zip'] }, { name: 'All files', extensions: ['*'] }] })
  if (r.canceled || !r.filePaths.length) return []
  const out: Row[] = []
  for (const f of r.filePaths) {
    if (statSync(f).size > 200 * 1024 * 1024) throw E.validation(`${basename(f)} is larger than 200 MB.`)
    out.push(await storeFile(ctx, f, { ...p, title: r.filePaths.length > 1 ? undefined : p.title }))
  }
  return out
}

export async function documentDataUrl(doc: Row, ctx?: Ctx): Promise<string | null> {
  const companyId = ctx?.companyId ?? doc.company_id
  const p = join(vaultDir(companyId), doc.stored_name)
  if (!existsSync(p)) return null
  if (statSync(p).size > 25 * 1024 * 1024) return null
  return `data:${doc.mime};base64,${readFileSync(p).toString('base64')}`
}

export async function openDocument(ctx: Ctx, id: string): Promise<void> {
  const doc = await mustFind(db().db, ctx, 'documents', id)
  const p = storedPath(ctx, doc)
  if (!existsSync(p)) throw E.notFound('File')
  const err = await shell.openPath(p)
  if (err) throw E.rule(err)
}

export async function saveDocumentAs(ctx: Ctx, id: string): Promise<boolean> {
  const doc = await mustFind(db().db, ctx, 'documents', id)
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const r = await dialog.showSaveDialog(win, { defaultPath: doc.file_name })
  if (r.canceled || !r.filePath) return false
  copyFileSync(storedPath(ctx, doc), r.filePath)
  return true
}

export async function deleteDocument(ctx: Ctx, id: string): Promise<void> {
  const q = db().db
  const doc = await mustFind(q, ctx, 'documents', id)
  await softDelete(q, ctx, 'documents', id)
  await audit(q, ctx, 'detach', doc.entity, doc.record_id, `Removed attachment ${doc.file_name}`)
}

/** Pick an image (logo/photo) and return it as a data URL stored on the record itself. */
export async function pickImage(): Promise<string | null> {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }] })
  if (r.canceled || !r.filePaths[0]) return null
  const f = r.filePaths[0]
  if (statSync(f).size > 2 * 1024 * 1024) throw E.validation('Image must be smaller than 2 MB.')
  const ext = extname(f).toLowerCase()
  return `data:${MIME[ext] ?? 'image/png'};base64,${readFileSync(f).toString('base64')}`
}
