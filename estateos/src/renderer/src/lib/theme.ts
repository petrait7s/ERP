import { createLightTheme, createDarkTheme, teamsHighContrastTheme, type BrandVariants, type Theme } from '@fluentui/react-components'
import type { Accent, Density, ThemeMode } from '../store/ui'

const SEEDS: Record<Accent, string> = { teal: '#0f6c6c', blue: '#0f5fbf', purple: '#6b3fa0', green: '#2f7d32', orange: '#c35a0a', red: '#b3261e' }

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function mix(a: [number, number, number], b: [number, number, number], t: number): string {
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * t))
  return '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('')
}

/** 16-step brand ramp: dark (10) → seed (80) → light (160). */
export function brandRamp(seed: string): BrandVariants {
  const s = hexToRgb(seed)
  const black: [number, number, number] = [6, 10, 14]
  const white: [number, number, number] = [255, 255, 255]
  const out: Record<number, string> = {}
  const keys = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160]
  keys.forEach((k, i) => {
    if (k <= 80) out[k] = mix(black, s, 0.25 + (i / 7) * 0.75)
    else out[k] = mix(s, white, ((k - 80) / 80) * 0.85)
  })
  return out as unknown as BrandVariants
}

export function buildTheme(mode: ThemeMode, accent: Accent, prefersDark: boolean): Theme {
  if (mode === 'contrast') return teamsHighContrastTheme
  const ramp = brandRamp(SEEDS[accent])
  const dark = mode === 'dark' || (mode === 'system' && prefersDark)
  const base = dark ? createDarkTheme(ramp) : createLightTheme(ramp)
  const font = "'Segoe UI Variable Text','Segoe UI','Inter Variable','Noto Sans Bengali',system-ui,sans-serif"
  if (dark) return { ...base, fontFamilyBase: font, colorBrandForeground1: ramp[110], colorBrandForeground2: ramp[120], colorNeutralBackground1: '#1f2226', colorNeutralBackground2: '#191b1f', colorNeutralBackground3: '#141619' }
  return { ...base, fontFamilyBase: font, colorNeutralBackground2: '#f6f7f9', colorNeutralBackground3: '#eef0f3' }
}

export function densityVars(d: Density): Record<string, string> {
  return d === 'compact' ? { '--eos-row-h': '28px', '--eos-gap': '6px', '--eos-pad': '8px', '--eos-field-h': '28px' } : { '--eos-row-h': '34px', '--eos-gap': '10px', '--eos-pad': '14px', '--eos-field-h': '32px' }
}
