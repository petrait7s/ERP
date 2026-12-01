const noop = (..._a: unknown[]) => undefined
const log = { info: noop, warn: noop, error: (...a: unknown[]) => console.error(...a), debug: noop, transports: { file: { maxSize: 0, level: 'info', getFile: () => ({ path: '' }) }, console: { level: 'warn' } } }
export default log
