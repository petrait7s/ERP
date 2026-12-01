import { Toast, ToastTitle, ToastBody, useToastController, Toaster, type ToastIntent, Link } from '@fluentui/react-components'
import { createContext, useContext, type ReactNode } from 'react'

export const TOASTER_ID = 'eos-toaster'
type Notify = (title: string, opts?: { intent?: ToastIntent; body?: string; action?: { label: string; onClick: () => void } }) => void
const Ctx = createContext<Notify>(() => undefined)

export function ToastProvider({ children }: { children: ReactNode }) {
  const { dispatchToast } = useToastController(TOASTER_ID)
  const notify: Notify = (title, opts = {}) =>
    dispatchToast(
      <Toast>
        <ToastTitle action={opts.action ? <Link onClick={opts.action.onClick}>{opts.action.label}</Link> : undefined}>{title}</ToastTitle>
        {opts.body ? <ToastBody>{opts.body}</ToastBody> : null}
      </Toast>,
      { intent: opts.intent ?? 'success', timeout: opts.intent === 'error' ? 8000 : 3500, position: 'bottom-end' }
    )
  return (
    <Ctx.Provider value={notify}>
      {children}
      <Toaster toasterId={TOASTER_ID} />
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)
