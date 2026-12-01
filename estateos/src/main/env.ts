import { app } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

/** Folder with bundled resources (fonts, geo data). Packaged: <resources>/resources; dev: <project>/resources. */
export function resourcesDir(): string {
  const packaged = join(process.resourcesPath ?? '', 'resources')
  if (app.isPackaged && existsSync(packaged)) return packaged
  return join(app.getAppPath(), 'resources')
}

export const isDev = !app.isPackaged
