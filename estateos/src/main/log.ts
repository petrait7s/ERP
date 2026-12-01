import log from 'electron-log/main'

log.transports.file.maxSize = 5 * 1024 * 1024
log.transports.file.level = 'info'
log.transports.console.level = process.env.NODE_ENV === 'development' ? 'debug' : 'warn'

const SECRET_KEYS = /pass(word)?|pin|secret|token|key|hash/i

/** Remove sensitive values before anything is logged. */
export function redact(v: unknown, depth = 0): unknown {
  if (depth > 4 || v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    out[k] = SECRET_KEYS.test(k) ? '***' : redact(val, depth + 1)
  }
  return out
}

export { log }
