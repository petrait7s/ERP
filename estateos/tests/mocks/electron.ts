import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const base = process.env.EOS_TEST_DIR || mkdtempSync(join(tmpdir(), 'eos-test-'))
export const app = {
  getPath: (n: string) => (n === 'temp' ? tmpdir() : base),
  getVersion: () => '1.0.0-test',
  getAppPath: () => process.cwd(),
  isPackaged: false,
  setName: () => undefined,
  relaunch: () => undefined,
  exit: () => undefined
}
export const safeStorage = { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() }
export const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true }), showMessageBox: async () => ({ response: 0 }), showErrorBox: () => undefined }
export class BrowserWindow {
  static getFocusedWindow() {
    return null
  }
  static getAllWindows() {
    return []
  }
}
export const shell = { openPath: async () => '', openExternal: async () => undefined }
export const ipcMain = { handle: () => undefined, on: () => undefined, removeHandler: () => undefined, removeAllListeners: () => undefined }
export const screen = { getAllDisplays: () => [] }
export const session = {}
export default { app, safeStorage, dialog, BrowserWindow, shell, ipcMain, screen, session }
