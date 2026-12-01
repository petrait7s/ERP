/** Renders print HTML in a hidden, sandboxed window to PDF or the system printer. */
import { app, BrowserWindow, dialog } from 'electron'
import { writeFileSync, unlinkSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

async function withPage<T>(html: string, fn: (w: BrowserWindow) => Promise<T>): Promise<T> {
  const dir = join(app.getPath('temp'), 'estateos-print')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${randomUUID()}.html`)
  writeFileSync(file, html, 'utf8')
  const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } })
  try {
    await w.loadFile(file)
    await new Promise((r) => setTimeout(r, 150))
    return await fn(w)
  } finally {
    w.destroy()
    try {
      unlinkSync(file)
    } catch {}
  }
}

export async function htmlToPdf(html: string, title: string, landscape = false): Promise<{ file: string } | null> {
  const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const safe = title.replace(/[^\w\- ]+/g, '').slice(0, 80) || 'document'
  const r = await dialog.showSaveDialog(parent, { defaultPath: `${safe}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
  if (r.canceled || !r.filePath) return null
  const pdf = await withPage(html, (w) => w.webContents.printToPDF({ pageSize: 'A4', landscape, printBackground: true, margins: { marginType: 'none' } }))
  writeFileSync(r.filePath, pdf)
  return { file: r.filePath }
}

export async function htmlToPrinter(html: string): Promise<boolean> {
  return withPage(
    html,
    (w) =>
      new Promise<boolean>((resolve) => {
        w.webContents.print({ silent: false, printBackground: true }, (ok) => resolve(ok))
      })
  )
}

/** Write a PDF without a dialog (scheduled report exports). */
export async function htmlToPdfFile(html: string, file: string, landscape = false): Promise<void> {
  const pdf = await withPage(html, (w) => w.webContents.printToPDF({ pageSize: 'A4', landscape, printBackground: true, margins: { marginType: 'none' } }))
  writeFileSync(file, pdf)
}
