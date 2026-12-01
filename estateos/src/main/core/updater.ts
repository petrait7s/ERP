/** Auto-update via electron-updater (generic provider). Downloads only on request; installs on quit (rollback-safe NSIS). */
import { app, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'
import { APP_CONFIG } from '@shared/app-config'
import { log } from '../log'

const { autoUpdater } = electronUpdater
let win: BrowserWindow | null = null
let configured = false

function send(payload: unknown) {
  win?.webContents.send('event', 'updater:status', payload)
}

export function setupUpdater(w: BrowserWindow, url?: string | null): void {
  win = w
  if (!app.isPackaged) return
  autoUpdater.logger = log
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowDowngrade = false
  autoUpdater.setFeedURL({ provider: 'generic', url: url || APP_CONFIG.updateUrl })
  if (configured) return
  configured = true
  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }))
  autoUpdater.on('update-available', (i) => send({ state: 'available', version: i.version, notes: typeof i.releaseNotes === 'string' ? i.releaseNotes : '' }))
  autoUpdater.on('update-not-available', () => send({ state: 'none' }))
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (i) => send({ state: 'downloaded', version: i.version }))
  autoUpdater.on('error', (e) => send({ state: 'error', error: e?.message ?? String(e) }))
}

export async function checkForUpdates(): Promise<{ available: boolean; version?: string; notes?: string; error?: string }> {
  if (!app.isPackaged) return { available: false, error: 'Updates are checked only in the installed app.' }
  try {
    const r = await autoUpdater.checkForUpdates()
    const v = r?.updateInfo?.version
    return { available: !!v && v !== app.getVersion(), version: v, notes: typeof r?.updateInfo?.releaseNotes === 'string' ? r.updateInfo.releaseNotes : '' }
  } catch (e) {
    return { available: false, error: (e as Error).message }
  }
}

export async function downloadUpdate(): Promise<boolean> {
  await autoUpdater.downloadUpdate()
  return true
}

export function installUpdate(): boolean {
  setImmediate(() => autoUpdater.quitAndInstall(false, true))
  return true
}
