/** Typed RPC client over the preload bridge. Throws ApiError with the server's error code and message. */
import type { ApiMethod, ApiParams, ApiResult } from '@shared/ipc'

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message)
  }
}

type Listener = (e: ApiError) => void
const authListeners = new Set<Listener>()
export function onAuthError(l: Listener): () => void {
  authListeners.add(l)
  return () => authListeners.delete(l)
}

export async function api<M extends ApiMethod>(method: M, ...args: ApiParams<M> extends void ? [] : [ApiParams<M>]): Promise<ApiResult<M>> {
  const res = await window.api.call(method, args[0])
  if (res.ok) return res.data as ApiResult<M>
  const err = new ApiError(res.error.code, res.error.message, res.error.details)
  if (err.code === 'AUTH' && method !== 'auth.login' && method !== 'auth.unlock' && method !== 'auth.activity') authListeners.forEach((l) => l(err))
  throw err
}

export function onEvent<T = unknown>(name: string, cb: (payload: T) => void): () => void {
  return window.api.on(name, cb as (p: unknown) => void)
}
