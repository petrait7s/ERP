export interface PreloadApi {
  call: (method: string, params?: unknown) => Promise<{ ok: true; data: unknown } | { ok: false; error: { code: string; message: string; details?: unknown } }>
  on: (event: string, cb: (payload: unknown) => void) => () => void
  window: (action: 'minimize' | 'maximize' | 'close' | 'devtools') => void
  isMaximized: () => Promise<boolean>
  platform: string
}

declare global {
  interface Window {
    api: PreloadApi
  }
}
