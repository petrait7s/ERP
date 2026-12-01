import { useState } from 'react'
import { Field, Input, Dropdown, Option, Text, tokens, Caption1 } from '@fluentui/react-components'
import { useTranslation } from 'react-i18next'
import { convertArea, AREA_UNIT_LABELS, SFT_PER, type AreaUnit, formatBanglaCalendar, todayISO } from '@shared/bd'
import { amountInWordsBn, amountInWordsEn, parseMoney, formatMoney } from '@shared/money'
import { registrationCost } from '@shared/installment'
import { useUi, type Tab } from '../store/ui'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card } from '../components/ui'
import { MoneyInput } from '../components/fields'

export default function Tools(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const [val, setVal] = useState('5')
  const [unit, setUnit] = useState<AreaUnit>('katha')
  const [amt, setAmt] = useState('5,00,000')
  const [deed, setDeed] = useState<number | null>(800000000)
  const [d, setD] = useState(todayISO())
  const units = Object.keys(SFT_PER) as AreaUnit[]
  const p = parseMoney(amt) ?? 0
  const rc = registrationCost(deed ?? 0, { stamp: 1.5, registration: 1, local: 3, gain: 4, vat: 2 })
  return (
    <Page>
      <PageHeader title={t('nav.tools')} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 12 }}>
          <Card title="Area converter / এরিয়া রূপান্তর">
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Value"><Input value={val} onChange={(_, x) => setVal(x.value)} /></Field>
              <Field label="Unit"><Dropdown value={AREA_UNIT_LABELS[unit][ui.lang === 'bn' ? 'bn' : 'en']} onOptionSelect={(_, x) => setUnit(x.optionValue as AreaUnit)}>{units.map((u) => <Option key={u} value={u}>{AREA_UNIT_LABELS[u][ui.lang === 'bn' ? 'bn' : 'en']}</Option>)}</Dropdown></Field>
            </div>
            <table style={{ marginTop: 10, width: '100%' }}><tbody>
              {units.filter((u) => u !== unit).map((u) => <tr key={u}><td>{AREA_UNIT_LABELS[u][ui.lang === 'bn' ? 'bn' : 'en']}</td><td className="money"><b>{fmt.num(convertArea(Number(val) || 0, unit, u), 4)}</b></td></tr>)}
            </tbody></table>
            <Caption1>1 katha = 720 sft · 1 decimal = 435.6 sft · 1 bigha = 20 katha · 1 acre = 100 decimal</Caption1>
          </Card>
          <Card title="Amount in words / কথায় টাকা">
            <Field label="Amount (Tk)"><Input value={amt} onChange={(_, x) => setAmt(x.value)} /></Field>
            <Text block style={{ marginTop: 8 }}>{formatMoney(p)}</Text>
            <Text block weight="semibold">{amountInWordsEn(p)}</Text>
            <Text block weight="semibold">{amountInWordsBn(p)}</Text>
          </Card>
          <Card title="Registration cost estimate">
            <Field label="Deed value"><MoneyInput value={deed} onChange={setDeed} /></Field>
            <table style={{ marginTop: 8, width: '100%' }}><tbody>
              {[['Stamp duty 1.5%', rc.stamp], ['Registration fee 1%', rc.registration], ['Local govt. tax 3%', rc.local], ['Source (gain) tax 4%', rc.gain], ['VAT 2%', rc.vat]].map(([l, v]) => <tr key={l as string}><td>{l}</td><td className="money">{fmt.money(v as number)}</td></tr>)}
              <tr><td><b>Total</b></td><td className="money"><b>{fmt.money(rc.total)}</b></td></tr>
            </tbody></table>
          </Card>
          <Card title="Bangla calendar / বঙ্গাব্দ">
            <Field label="Date"><Input type="date" value={d} onChange={(_, x) => setD(x.value)} /></Field>
            <Text block size={500} style={{ marginTop: 8 }}>{d && formatBanglaCalendar(d)}</Text>
          </Card>
        </div>
      </PageBody>
    </Page>
  )
}
