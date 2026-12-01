import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { SessionInfo } from '@shared/ipc'

export type ThemeMode = 'light' | 'dark' | 'contrast' | 'system'
export type Accent = 'teal' | 'blue' | 'purple' | 'green' | 'orange' | 'red'
export type Density = 'comfortable' | 'compact'

export interface Tab {
  id: string
  kind: 'page' | 'list' | 'record' | 'report'
  page?: string
  entity?: string
  recordId?: string
  reportId?: string
  title: string
  params?: Record<string, unknown>
  dirty?: boolean
}

interface UiState {
  theme: ThemeMode
  accent: Accent
  density: Density
  lang: 'en' | 'bn'
  navCollapsed: boolean
  tabs: Tab[]
  activeTab: string | null
  session: SessionInfo | null
  paletteOpen: boolean
  shortcutsOpen: boolean
  notificationsOpen: boolean
  unread: number
  setTheme(t: ThemeMode): void
  setAccent(a: Accent): void
  setDensity(d: Density): void
  setLang(l: 'en' | 'bn'): void
  toggleNav(): void
  setSession(s: SessionInfo | null): void
  openTab(t: Omit<Tab, 'id'> & { id?: string }): void
  closeTab(id: string): void
  activate(id: string): void
  updateTab(id: string, patch: Partial<Tab>): void
  moveTab(from: number, to: number): void
  closeAll(): void
  setPalette(v: boolean): void
  setShortcuts(v: boolean): void
  setNotifications(v: boolean): void
  setUnread(n: number): void
}

export function tabId(t: Omit<Tab, 'id'>): string {
  if (t.kind === 'record') return `record:${t.entity}:${t.recordId ?? 'new-' + Math.random().toString(36).slice(2, 8)}`
  if (t.kind === 'list') return `list:${t.entity}`
  if (t.kind === 'report') return `report:${t.reportId}`
  return `page:${t.page}${t.params ? ':' + JSON.stringify(t.params) : ''}`
}

const safeStorage = createJSONStorage(() => {
  try {
    return localStorage
  } catch {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
  }
})

export const useUi = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      accent: 'teal',
      density: 'comfortable',
      lang: 'en',
      navCollapsed: false,
      tabs: [],
      activeTab: null,
      session: null,
      paletteOpen: false,
      shortcutsOpen: false,
      notificationsOpen: false,
      unread: 0,
      setTheme: (theme) => set({ theme }),
      setAccent: (accent) => set({ accent }),
      setDensity: (density) => set({ density }),
      setLang: (lang) => set({ lang }),
      toggleNav: () => set({ navCollapsed: !get().navCollapsed }),
      setSession: (session) => set({ session }),
      openTab: (t) => {
        const id = t.id ?? tabId(t)
        const tabs = get().tabs
        if (!tabs.some((x) => x.id === id)) set({ tabs: [...tabs, { ...t, id }] })
        else if (t.params) set({ tabs: tabs.map((x) => (x.id === id ? { ...x, params: t.params, title: t.title } : x)) })
        set({ activeTab: id })
      },
      closeTab: (id) => {
        const tabs = get().tabs
        const i = tabs.findIndex((t) => t.id === id)
        const next = tabs.filter((t) => t.id !== id)
        let active = get().activeTab
        if (active === id) active = next[Math.min(i, next.length - 1)]?.id ?? null
        set({ tabs: next, activeTab: active })
      },
      activate: (id) => set({ activeTab: id }),
      updateTab: (id, patch) => set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }),
      moveTab: (from, to) => {
        const tabs = [...get().tabs]
        const [x] = tabs.splice(from, 1)
        tabs.splice(to, 0, x)
        set({ tabs })
      },
      closeAll: () => set({ tabs: [], activeTab: null }),
      setPalette: (paletteOpen) => set({ paletteOpen }),
      setShortcuts: (shortcutsOpen) => set({ shortcutsOpen }),
      setNotifications: (notificationsOpen) => set({ notificationsOpen }),
      setUnread: (unread) => set({ unread })
    }),
    {
      name: 'estateos-ui',
      storage: safeStorage,
      partialize: (s) => ({ theme: s.theme, accent: s.accent, density: s.density, lang: s.lang, navCollapsed: s.navCollapsed, tabs: s.tabs.filter((t) => !(t.kind === 'record' && t.recordId === undefined)).map((t) => ({ ...t, dirty: false })), activeTab: s.activeTab })
    }
  )
)
