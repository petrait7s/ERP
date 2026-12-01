import { app, BrowserWindow, dialog, session, shell, screen } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { APP_CONFIG } from '@shared/app-config'
import { log } from './log'
import { openDatabase, closeDatabase, hasDb, loadDbConfig, saveDbConfig, defaultSqliteFile } from './db/manager'
import { registerAllModules } from './modules'
import { registerIpc, emit, autoLockCheck } from './ipc/handlers'
import { getSession, systemCtx } from './core/context'
import { autoBackupTick } from './core/backup'
import { scanAlerts } from './core/notify'
import { getSettings } from './core/settings'
import { setupUpdater } from './core/updater'
import { db } from './db/manager'

app.setName(APP_CONFIG.name)
if (process.env.EOS_USER_DATA) app.setPath('userData', process.env.EOS_USER_DATA)
if (process.platform === 'win32') app.setAppUserModelId('com.estateos.app')

let mainWindow: BrowserWindow | null = null
const isCli = process.argv.includes('--migrate-only') || process.argv.includes('--seed-demo')

if (!isCli && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

process.on('uncaughtException', (e) => {
  log.error('Uncaught exception', e)
})
process.on('unhandledRejection', (e) => {
  log.error('Unhandled rejection', e)
})

interface WinState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}
const stateFile = () => join(app.getPath('userData'), 'window-state.json')
function loadState(): WinState {
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8')) as WinState
    const visible = screen.getAllDisplays().some((d) => s.x !== undefined && s.y !== undefined && s.x >= d.bounds.x - 50 && s.y >= d.bounds.y - 50 && s.x < d.bounds.x + d.bounds.width && s.y < d.bounds.y + d.bounds.height)
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized }
  } catch {
    return { width: 1440, height: 900, maximized: true }
  }
}
function saveState(w: BrowserWindow) {
  try {
    const b = w.getNormalBounds()
    writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: w.isMaximized() }))
  } catch {}
}

function iconPath(): string | undefined {
  const candidates = [join(process.resourcesPath ?? '', 'icon.png'), join(app.getAppPath(), 'build', 'icon.png')]
  return candidates.find((c) => existsSync(c))
}

async function createWindow(): Promise<void> {
  const st = loadState()
  mainWindow = new BrowserWindow({
    x: st.x,
    y: st.y,
    width: Math.max(1100, st.width),
    height: Math.max(700, st.height),
    minWidth: 1024,
    minHeight: 640,
    show: false,
    frame: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    backgroundColor: '#f5f6f8',
    icon: iconPath(),
    title: APP_CONFIG.name,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })
  if (st.maximized) mainWindow.maximize()
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('maximize', () => emit('window:maximized', { maximized: true }))
  mainWindow.on('unmaximize', () => emit('window:maximized', { maximized: false }))
  mainWindow.on('close', () => mainWindow && saveState(mainWindow))
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:') && !url.startsWith(process.env.ELECTRON_RENDERER_URL ?? '__none__')) e.preventDefault()
  })
  mainWindow.webContents.on('render-process-gone', (_e, d) => {
    log.error('Renderer gone', d)
    if (d.reason !== 'clean-exit') mainWindow?.reload()
  })
  registerIpc(mainWindow)
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else await mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

function installCsp(): void {
  const dev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL
  const csp = [
    "default-src 'self'",
    `script-src 'self'${dev ? " 'unsafe-inline' 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? ' ws: http://localhost:*' : ''}`,
    "frame-src 'self' data: blob:",
    "object-src 'self' data: blob:",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ')
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } })
  })
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
}

let timersStarted = false
function startTimers(): void {
  if (timersStarted) return
  timersStarted = true
  const tick = async () => {
    try {
      if (!hasDb()) return
      const companies = (await db().db.selectFrom('companies').select(['id']).where('deleted_at', 'is', null).execute()) as { id: string }[]
      for (const c of companies) {
        await autoBackupTick(c.id)
        await db()
          .db.transaction()
          .execute((q) => scanAlerts(q, systemCtx(c.id)))
      }
      const s = getSession()
      if (s) {
        const n = (await db().db.selectFrom('notifications').select((eb: any) => eb.fn.countAll().as('n')).where('company_id', '=', s.companyId).where('is_read', '=', 0).executeTakeFirst()) as { n: number }
        emit('notifications:changed', { unread: Number(n?.n ?? 0) })
      }
    } catch (e) {
      log.error('Background tick failed', e)
    }
  }
  setTimeout(tick, 15000)
  setInterval(tick, 60 * 60 * 1000)
  setInterval(async () => {
    try {
      const s = getSession()
      if (!s || !hasDb()) return
      const t = await getSettings(db().db, s, ['session.timeoutMin'])
      autoLockCheck(Number(t['session.timeoutMin'] ?? APP_CONFIG.sessionTimeoutMin))
    } catch {}
  }, 30000)
}

async function bootDatabase(): Promise<void> {
  const cfg = loadDbConfig()
  try {
    await openDatabase(cfg)
  } catch (e) {
    log.error('Could not open configured database', e)
    if (cfg.engine !== 'sqlite') {
      const r = await dialog.showMessageBox({
        type: 'error',
        title: APP_CONFIG.name,
        message: 'Cannot connect to the configured database server.',
        detail: `${(e as Error).message}\n\nOpen the local SQLite database instead? You can fix the server settings in Settings → Database.`,
        buttons: ['Use local database', 'Quit'],
        defaultId: 0
      })
      if (r.response === 1) {
        app.quit()
        return
      }
      const local = { engine: 'sqlite' as const, file: defaultSqliteFile() }
      await openDatabase(local)
      saveDbConfig(local)
    } else {
      dialog.showErrorBox(APP_CONFIG.name, `The database could not be opened:\n${(e as Error).message}\n\nA backup is kept in the backups folder. Contact support.`)
      app.quit()
    }
  }
}

app.whenReady().then(async () => {
  registerAllModules()
  if (isCli) {
    await bootDatabase()
    if (process.argv.includes('--seed-demo')) {
      const c = (await db().db.selectFrom('companies').select(['id']).executeTakeFirst()) as { id: string } | undefined
      if (!c) console.log('Run the setup wizard first.')
      else {
        const { loadDemo } = await import('./seed/demo')
        await loadDemo(c.id)
        console.log('Demo data loaded.')
      }
    } else console.log('Migrations are up to date.')
    await closeDatabase()
    app.exit(0)
    return
  }
  installCsp()
  await bootDatabase()
  if (!hasDb()) return
  await createWindow()
  startTimers()
  try {
    const s = getSession()
    const url = s ? ((await getSettings(db().db, s, ['updates.url']))['updates.url'] as string) : null
    if (mainWindow) setupUpdater(mainWindow, url)
  } catch {}
})

app.on('window-all-closed', async () => {
  await closeDatabase().catch(() => undefined)
  app.quit()
})

app.on('before-quit', async () => {
  await closeDatabase().catch(() => undefined)
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
