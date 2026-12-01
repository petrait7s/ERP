import { Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, DialogActions, Button, tokens } from '@fluentui/react-components'
import { useTranslation } from 'react-i18next'
import { useUi } from '../store/ui'

const KEYS: [string, string, string][] = [
  ['Ctrl + K', 'Search & command palette', 'খুঁজুন ও কমান্ড'],
  ['Ctrl + N', 'New record (in a list)', 'নতুন রেকর্ড'],
  ['Ctrl + S', 'Save', 'সংরক্ষণ'],
  ['Ctrl + Enter', 'Save & close', 'সংরক্ষণ ও বন্ধ'],
  ['Ctrl + P', 'Print current record', 'প্রিন্ট'],
  ['Ctrl + E', 'Export list to Excel', 'এক্সেলে এক্সপোর্ট'],
  ['F5', 'Refresh data', 'রিফ্রেশ'],
  ['Ctrl + W', 'Close tab', 'ট্যাব বন্ধ'],
  ['Ctrl + Tab', 'Next tab', 'পরবর্তী ট্যাব'],
  ['Alt + 1…9', 'Go to tab', 'ট্যাবে যান'],
  ['Ctrl + B', 'Show / hide navigation', 'নেভিগেশন দেখান/লুকান'],
  ['Ctrl + F', 'Search in list', 'তালিকায় খুঁজুন'],
  ['Ctrl + C', 'Copy selected rows', 'নির্বাচিত সারি কপি'],
  ['Delete', 'Delete selected rows', 'নির্বাচিত সারি মুছুন'],
  ['Enter / Tab', 'Next field in forms', 'পরবর্তী ঘর'],
  ['Esc', 'Close dialog', 'ডায়ালগ বন্ধ'],
  ['F1', 'This help', 'এই সহায়িকা']
]

export function ShortcutsDialog() {
  const ui = useUi()
  const { t } = useTranslation()
  return (
    <Dialog open={ui.shortcutsOpen} onOpenChange={(_, d) => ui.setShortcuts(d.open)}>
      <DialogSurface style={{ maxWidth: 520 }}>
        <DialogBody>
          <DialogTitle>{t('shell.shortcuts')}</DialogTitle>
          <DialogContent>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                {KEYS.map(([k, en, bn]) => (
                  <tr key={k} style={{ borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
                    <td style={{ padding: '6px 4px', width: 140 }}><kbd style={{ padding: '2px 6px', borderRadius: 4, border: `1px solid ${tokens.colorNeutralStroke1}`, fontSize: 12 }}>{k}</kbd></td>
                    <td>{ui.lang === 'bn' ? bn : en}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DialogContent>
          <DialogActions><Button appearance="primary" onClick={() => ui.setShortcuts(false)}>{t('common.close')}</Button></DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}
