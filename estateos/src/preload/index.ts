/** Minimal, typed bridge. The renderer can only call the `rpc` channel (validated in main) and receive events. */
import { contextBridge, ipcRenderer } from 'electron'

const api = {
  call: (method: string, params?: unknown) => ipcRenderer.invoke('rpc', method, params),
  on: (event: string, cb: (payload: unknown) => void) => {
    const listener = (_e: unknown, name: string, payload: unknown) => {
      if (name === event) cb(payload)
    }
    ipcRenderer.on('event', listener)
    return () => ipcRenderer.removeListener('event', listener)
  },
  window: (action: 'minimize' | 'maximize' | 'close' | 'devtools') => ipcRenderer.send('window', action),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized') as Promise<boolean>,
  platform: process.platform
}

contextBridge.exposeInMainWorld('api', api)
