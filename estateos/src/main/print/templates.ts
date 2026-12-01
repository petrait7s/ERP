/**
 * Print templates (HTML → PDF/printer). Bilingual where it matters. Every template gets the company letterhead.
 * Users can override any template in Settings → Print templates with HTML containing {{placeholders}}.
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import type { ReportResult, Row } from '@shared/ipc'
import { getEntity, storedFields, enumLabel, ENTITY_MAP } from '@shared/schema'
import { amountInWordsBn, amountInWordsEn, formatMoney, formatNumber, toBanglaDigits } from '@shared/money'
import { formatDate, formatBanglaCalendar, todayISO } from '@shared/bd'
import { E } from '../core/errors'
import { findById, findWhere, mustFind, refLabels, stripSensitive, type Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { getSettings } from '../core/settings'
import { resourcesDir } from '../env'
import { customerStatement } from '../modules/sales'
import { runReport } from '../reports'

type Lang = 'en' | 'bn'

export const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

let fontCss: string | null = null
function fonts(): string {
  if (fontCss !== null) return fontCss
  const dir = join(resourcesDir(), 'fonts')
  const f = (n: string) => {
    const p = join(dir, n)
    return existsSync(p) ? readFileSync(p).toString('base64') : ''
  }
  const faces: [string, string, string][] = [
    ['noto-sans-bengali-bengali-400-normal.woff2', '400', 'U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1'],
    ['noto-sans-bengali-bengali-700-normal.woff2', '700', 'U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1'],
    ['noto-sans-bengali-latin-400-normal.woff2', '400', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD,U+09F3'],
    ['noto-sans-bengali-latin-700-normal.woff2', '700', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD,U+09F3']
  ]
  fontCss = faces
    .map(([file, w, range]) => {
      const b = f(file)
      return b ? `@font-face{font-family:'EOS Bangla';font-style:normal;font-weight:${w};src:url(data:font/woff2;base64,${b}) format('woff2');unicode-range:${range}}` : ''
    })
    .join('\n')
  return fontCss
}

const CSS = `
*{box-sizing:border-box}
body{font-family:'Segoe UI','EOS Bangla','Noto Sans Bengali',Arial,sans-serif;font-size:11.5px;color:#1b1b1f;margin:0;padding:0;line-height:1.45}
.page{padding:14mm 14mm 18mm;max-width:210mm;margin:0 auto}
.lh{display:flex;align-items:center;gap:14px;border-bottom:2px solid #0f6c6c;padding-bottom:8px;margin-bottom:14px}
.lh img{height:54px;max-width:140px;object-fit:contain}
.lh .co{flex:1}.lh .co h1{margin:0;font-size:20px;color:#0f6c6c;letter-spacing:.2px}.lh .co .bn{font-size:13px;color:#335}
.lh .meta{font-size:10px;color:#555;text-align:right;line-height:1.5}
h2.title{text-align:center;font-size:16px;margin:4px 0 12px;letter-spacing:.5px;text-transform:uppercase}
h2.title small{display:block;font-size:12px;text-transform:none;color:#555;letter-spacing:0}
table{border-collapse:collapse;width:100%}
table.grid th,table.grid td{border:1px solid #c9ccd1;padding:4px 6px;vertical-align:top}
table.grid th{background:#eef3f3;font-weight:600;text-align:left}
table.kv td{padding:3px 6px;vertical-align:top}table.kv td.k{color:#555;width:32%}
.r{text-align:right}.c{text-align:center}.b{font-weight:700}.muted{color:#666}.small{font-size:10px}
.tnum{font-variant-numeric:tabular-nums}
.box{border:1px solid #c9ccd1;border-radius:6px;padding:8px 10px;margin:8px 0}
.amount{font-size:18px;font-weight:700;color:#0f6c6c}
.sign{display:flex;justify-content:space-between;margin-top:46px;gap:20px}.sign div{flex:1;text-align:center;border-top:1px solid #444;padding-top:4px;font-size:10.5px}
.foot{position:fixed;bottom:6mm;left:14mm;right:14mm;font-size:9px;color:#777;display:flex;justify-content:space-between;border-top:1px solid #ddd;padding-top:3px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.stamp{display:inline-block;border:2px solid #0f6c6c;color:#0f6c6c;padding:2px 10px;border-radius:4px;font-weight:700;transform:rotate(-4deg)}
.void{color:#b3261e;border-color:#b3261e}
tr.group td{background:#f6f7f8;font-weight:700}
p{margin:6px 0}ol,ul{margin:4px 0;padding-left:20px}
.copy{page-break-after:always}.copy:last-child{page-break-after:auto}
@media print{.page{padding:10mm 12mm 16mm}}
`

interface Company {
  name: string
  name_bn?: string
  address?: string
  address_bn?: string
  phone?: string
  email?: string
  website?: string
  tin?: string
  bin?: string
  trade_license?: string
  rehab_no?: string
  logo?: string
  letterhead_note?: string
}

export interface PrintCtx {
  q: Q
  ctx: Ctx
  lang: Lang
  company: Company
  settings: Row
}

const L = (pc: PrintCtx, en: string, bn: string) => (pc.lang === 'bn' ? bn : en)
const money = (pc: PrintCtx, v: unknown, sym = true) => formatMoney(Number(v || 0), { symbol: sym, bnDigits: pc.lang === 'bn' && !!pc.settings['format.bnDigits'] })
const num = (pc: PrintCtx, v: unknown, d = 2) => formatNumber(Number(v || 0), d, pc.lang === 'bn' && !!pc.settings['format.bnDigits'])
const dt = (pc: PrintCtx, v: unknown) => formatDate(v as string, { bn: pc.lang === 'bn', bnDigits: pc.lang === 'bn' && !!pc.settings['format.bnDigits'], style: 'long' })
const words = (pc: PrintCtx, v: number) => (pc.lang === 'bn' ? amountInWordsBn(v) : amountInWordsEn(v))
const bnNum = (pc: PrintCtx, s: string | number) => (pc.lang === 'bn' ? toBanglaDigits(String(s)) : String(s))
const ev = (pc: PrintCtx, v: string | null | undefined) => esc(enumLabel(v, pc.lang))

function letterhead(pc: PrintCtx): string {
  const c = pc.company
  const logo = pc.settings['print.showLogo'] !== false && c.logo ? `<img src="${esc(c.logo)}" alt="">` : ''
  const nm = pc.lang === 'bn' && c.name_bn ? c.name_bn : c.name
  const sub = pc.lang === 'bn' ? (c.name_bn ? c.name : '') : c.name_bn ?? ''
  return `<div class="lh">${logo}<div class="co"><h1>${esc(nm)}</h1>${sub ? `<div class="bn">${esc(sub)}</div>` : ''}<div class="small muted">${esc(pc.lang === 'bn' && c.address_bn ? c.address_bn : c.address ?? '')}</div></div>
  <div class="meta">${c.phone ? esc(c.phone) + '<br>' : ''}${c.email ? esc(c.email) + '<br>' : ''}${c.bin ? 'BIN: ' + esc(c.bin) + '<br>' : ''}${c.tin ? 'TIN: ' + esc(c.tin) : ''}${c.rehab_no ? '<br>REHAB: ' + esc(c.rehab_no) : ''}</div></div>`
}

export function wrap(pc: PrintCtx, title: string, body: string, opts: { landscape?: boolean; noLetterhead?: boolean } = {}): string {
  const foot = `<div class="foot"><span>${esc(pc.company.letterhead_note || pc.settings['print.footer'] || '')}</span><span>${esc(L(pc, 'Printed', 'মুদ্রণ'))}: ${esc(formatDate(todayISO(), { bnDigits: pc.lang === 'bn' && !!pc.settings['format.bnDigits'] }))}</span></div>`
  return `<!doctype html><html lang="${pc.lang}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${fonts()}${CSS}${opts.landscape ? '@page{size:A4 landscape}.page{max-width:297mm}' : '@page{size:A4}'}</style></head><body><div class="page">${opts.noLetterhead ? '' : letterhead(pc)}${body}</div>${foot}</body></html>`
}

function signatures(pc: PrintCtx, labels?: string[]): string {
  const l = labels ?? String(pc.settings['print.signatories'] || 'Prepared by|Checked by|Authorised by').split('|')
  return `<div class="sign">${l.map((x) => `<div>${esc(x)}</div>`).join('')}</div>`
}

function kv(rows: [string, string][]): string {
  return `<table class="kv">${rows.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`).join('')}</table>`
}

function grid(headers: { label: string; cls?: string }[], rows: string[][], foot?: string[]): string {
  return `<table class="grid"><thead><tr>${headers.map((h) => `<th class="${h.cls ?? ''}">${esc(h.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${headers[i]?.cls ?? ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody>${foot ? `<tfoot><tr>${foot.map((c, i) => `<td class="b ${headers[i]?.cls ?? ''}">${c}</td>`).join('')}</tr></tfoot>` : ''}</table>`
}

async function labelsFor(pc: PrintCtx, entity: string, row: Row): Promise<Record<string, string>> {
  return (await refLabels(pc.q, pc.ctx, getEntity(entity), [row]))[row.id] ?? {}
}

// ------------------------------------------------------------------ sales documents

async function bookingBundle(pc: PrintCtx, id: string) {
  const b = await mustFind(pc.q, pc.ctx, 'bookings', id)
  const c = await mustFind(pc.q, pc.ctx, 'customers', b.customer_id)
  const u = await mustFind(pc.q, pc.ctx, 'units', b.unit_id)
  const p = await mustFind(pc.q, pc.ctx, 'projects', b.project_id)
  const bld = u.building_id ? await findById(pc.q, pc.ctx, 'buildings', u.building_id) : null
  const inst = await findWhere(pc.q, pc.ctx, 'installments', { booking_id: id }, { field: 'seq' })
  return { b, c, u, p, bld, inst }
}

function scheduleTable(pc: PrintCtx, inst: Row[]): string {
  let t = 0
  let pd = 0
  const rows = inst.map((i) => {
    t += Number(i.amount)
    pd += Number(i.paid || 0)
    return [bnNum(pc, i.seq), esc(pc.lang === 'bn' ? enumLabel(i.kind, 'bn') : i.title), i.due_date ? esc(dt(pc, i.due_date)) : esc(L(pc, 'On milestone', 'মাইলস্টোন সম্পন্নে')), money(pc, i.amount), money(pc, i.paid), money(pc, Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0)), ev(pc, i.status)]
  })
  return grid([{ label: '#' }, { label: L(pc, 'Particulars', 'বিবরণ') }, { label: L(pc, 'Due date', 'নির্ধারিত তারিখ') }, { label: L(pc, 'Amount', 'পরিমাণ'), cls: 'r tnum' }, { label: L(pc, 'Paid', 'পরিশোধিত'), cls: 'r tnum' }, { label: L(pc, 'Balance', 'বাকি'), cls: 'r tnum' }, { label: L(pc, 'Status', 'অবস্থা') }], rows, ['', L(pc, 'Total', 'মোট'), '', money(pc, t), money(pc, pd), money(pc, t - pd), ''])
}

function unitBlock(pc: PrintCtx, u: Row, p: Row, bld: Row | null): string {
  return kv([
    [L(pc, 'Project', 'প্রকল্প'), esc(pc.lang === 'bn' && p.name_bn ? p.name_bn : p.name)],
    [L(pc, 'Location', 'অবস্থান'), esc(p.address ?? '')],
    [L(pc, 'Building / block', 'ভবন / ব্লক'), esc(bld?.name ?? '')],
    [L(pc, 'Unit', 'ইউনিট'), `<b>${esc(u.code)}</b> · ${ev(pc, u.type)} · ${L(pc, 'Floor', 'তলা')} ${bnNum(pc, u.floor)}`],
    [L(pc, 'Size', 'আয়তন'), `${num(pc, u.size_sft, 0)} ${L(pc, 'sft', 'বর্গফুট')}${u.bedrooms ? ` · ${bnNum(pc, u.bedrooms)} ${L(pc, 'bed', 'বেড')}` : ''}${u.bathrooms ? ` · ${bnNum(pc, u.bathrooms)} ${L(pc, 'bath', 'বাথ')}` : ''}${u.facing ? ` · ${ev(pc, u.facing)} ${L(pc, 'facing', 'মুখী')}` : ''}`]
  ])
}

function customerBlock(pc: PrintCtx, c: Row): string {
  return kv([
    [L(pc, 'Name', 'নাম'), `<b>${esc(pc.lang === 'bn' && c.name_bn ? c.name_bn : c.name)}</b>`],
    [L(pc, "Father's name", 'পিতার নাম'), esc(c.father_name ?? '')],
    [L(pc, 'NID', 'জাতীয় পরিচয়পত্র'), esc(c.nid ?? '')],
    [L(pc, 'Mobile', 'মোবাইল'), esc(c.mobile ?? '')],
    [L(pc, 'Present address', 'বর্তমান ঠিকানা'), esc(c.present_address ?? '')],
    [L(pc, 'Permanent address', 'স্থায়ী ঠিকানা'), esc(c.permanent_address ?? '')]
  ])
}

function priceBlock(pc: PrintCtx, b: Row): string {
  return grid(
    [{ label: L(pc, 'Price component', 'মূল্যের অংশ') }, { label: L(pc, 'Amount', 'পরিমাণ'), cls: 'r tnum' }],
    [
      [L(pc, 'Unit price', 'ইউনিটের মূল্য'), money(pc, b.unit_price)],
      [L(pc, 'Car parking', 'গাড়ি পার্কিং'), money(pc, b.parking_charge)],
      [L(pc, 'Utility & connection charges', 'ইউটিলিটি ও সংযোগ চার্জ'), money(pc, b.utility_charge)],
      [L(pc, 'Other charges', 'অন্যান্য চার্জ'), money(pc, b.other_charge)],
      [L(pc, 'Less: discount', 'বাদ: ছাড়'), money(pc, -Number(b.discount || 0))]
    ],
    [L(pc, 'Net price', 'নিট মূল্য'), money(pc, b.net_price)]
  ) + `<p class="small">${L(pc, 'In words', 'কথায়')}: <b>${esc(words(pc, Number(b.net_price)))}</b></p>`
}

const T: Record<string, (pc: PrintCtx, id: string, params: Row) => Promise<{ title: string; body: string; landscape?: boolean }>> = {
  async money_receipt(pc, id) {
    const r = await mustFind(pc.q, pc.ctx, 'receipts', id)
    const c = await mustFind(pc.q, pc.ctx, 'customers', r.customer_id)
    const b = r.booking_id ? await findById(pc.q, pc.ctx, 'bookings', r.booking_id) : null
    const u = b ? await findById(pc.q, pc.ctx, 'units', b.unit_id) : null
    const p = b ? await findById(pc.q, pc.ctx, 'projects', b.project_id) : null
    const allocs = await findWhere(pc.q, pc.ctx, 'receipt_allocations', { receipt_id: id })
    const inst = allocs.length ? await findWhere(pc.q, pc.ctx, 'installments', { id: allocs.map((a) => a.installment_id) }) : []
    const one = (copy: string) => `<div class="copy">
      <h2 class="title">${L(pc, 'Money Receipt', 'মানি রিসিপ্ট')}<small>${esc(copy)}</small></h2>
      ${r.status !== 'posted' ? `<p class="c"><span class="stamp void">${esc(enumLabel(r.status, pc.lang).toUpperCase())}</span></p>` : ''}
      <div class="two">${kv([[L(pc, 'Receipt no.', 'রিসিপ্ট নং'), `<b>${esc(r.code)}</b>`], [L(pc, 'Date', 'তারিখ'), esc(dt(pc, r.date))], [L(pc, 'Booking', 'বুকিং'), esc(b?.code ?? L(pc, 'Advance', 'অগ্রিম'))]])}
      ${kv([[L(pc, 'Project', 'প্রকল্প'), esc(p?.name ?? '')], [L(pc, 'Unit', 'ইউনিট'), esc(u?.code ?? '')], [L(pc, 'Payment mode', 'পরিশোধ পদ্ধতি'), ev(pc, r.method)]])}</div>
      <div class="box"><p>${L(pc, 'Received with thanks from', 'ধন্যবাদের সাথে গ্রহণ করা হলো')} <b>${esc(pc.lang === 'bn' && c.name_bn ? c.name_bn : c.name)}</b> (${esc(c.mobile ?? '')})</p>
      <p>${L(pc, 'the sum of', 'পরিমাণ')} <span class="amount tnum">${money(pc, r.amount)}</span></p>
      <p>${L(pc, 'In words', 'কথায়')}: <b>${esc(words(pc, Number(r.amount)))}</b></p>
      <p class="small muted">${L(pc, 'In words (English)', 'ইংরেজিতে')}: ${esc(amountInWordsEn(Number(r.amount)))} · ${esc(amountInWordsBn(Number(r.amount)))}</p>
      ${r.cheque_no ? `<p>${L(pc, 'Cheque', 'চেক')} ${esc(r.cheque_no)} · ${esc(r.cheque_bank ?? '')} · ${esc(dt(pc, r.cheque_date))} <span class="small muted">(${L(pc, 'subject to realisation', 'নগদায়ন সাপেক্ষে')})</span></p>` : ''}
      ${r.trx_id ? `<p>${L(pc, 'Transaction ID', 'ট্রানজেকশন আইডি')}: <b>${esc(r.trx_id)}</b></p>` : ''}
      <p>${L(pc, 'Purpose', 'উদ্দেশ্য')}: ${ev(pc, r.purpose)}${inst.length ? ' — ' + inst.map((i) => esc(i.title)).join(', ') : ''}</p></div>
      ${signatures(pc, [L(pc, 'Customer', 'গ্রাহক'), L(pc, 'Cashier', 'ক্যাশিয়ার'), L(pc, 'Authorised signature', 'অনুমোদিত স্বাক্ষর')])}</div>`
    return { title: `Money receipt ${r.code}`, body: one(L(pc, 'Customer copy', 'গ্রাহক কপি')) + one(L(pc, 'Office copy', 'অফিস কপি')) }
  },

  async booking_form(pc, id) {
    const { b, c, u, p, bld } = await bookingBundle(pc, id)
    return {
      title: `Booking ${b.code}`,
      body: `<h2 class="title">${L(pc, 'Booking Form', 'বুকিং ফর্ম')}<small>${esc(b.code)} · ${esc(dt(pc, b.booking_date))}</small></h2>
      <h3>${L(pc, 'Applicant', 'আবেদনকারী')}</h3>${customerBlock(pc, c)}
      ${c.joint_buyers ? `<p><b>${L(pc, 'Joint buyers', 'যৌথ ক্রেতা')}:</b><br>${esc(c.joint_buyers).replace(/\n/g, '<br>')}</p>` : ''}
      ${kv([[L(pc, 'Nominee', 'নমিনি'), `${esc(c.nominee_name ?? '')} ${c.nominee_relation ? '(' + esc(c.nominee_relation) + ')' : ''}`]])}
      <h3>${L(pc, 'Unit', 'ইউনিট')}</h3>${unitBlock(pc, u, p, bld)}
      <h3>${L(pc, 'Price', 'মূল্য')}</h3>${priceBlock(pc, b)}
      <h3>${L(pc, 'Payment plan', 'পেমেন্ট প্ল্যান')}</h3>
      ${kv([[L(pc, 'Booking money', 'বুকিং মানি'), money(pc, b.booking_money)], [L(pc, 'Down payment', 'ডাউন পেমেন্ট'), money(pc, b.down_payment)], [L(pc, 'Installments', 'কিস্তি'), `${bnNum(pc, b.installment_count ?? '')} × ${ev(pc, b.frequency)}`], [L(pc, 'Late fee', 'বিলম্ব ফি'), `${bnNum(pc, b.late_fee_pct ?? 0)}% ${L(pc, 'per month after', 'প্রতি মাসে,')} ${bnNum(pc, b.grace_days ?? 0)} ${L(pc, 'days grace', 'দিন গ্রেসের পর')}`]])}
      <p class="small">${L(pc, 'I/We declare that the information given above is true and agree to abide by the terms and conditions of the company.', 'আমি/আমরা ঘোষণা করছি যে উপরের তথ্য সত্য এবং কোম্পানির শর্তাবলি মেনে চলতে সম্মত।')}</p>
      ${signatures(pc, [L(pc, 'Applicant', 'আবেদনকারী'), L(pc, 'Sales executive', 'বিক্রয় কর্মকর্তা'), L(pc, 'For the company', 'কোম্পানির পক্ষে')])}`
    }
  },

  async sale_agreement(pc, id) {
    const { b, c, u, p, bld, inst } = await bookingBundle(pc, id)
    const co = pc.lang === 'bn' && pc.company.name_bn ? pc.company.name_bn : pc.company.name
    const cn = pc.lang === 'bn' && c.name_bn ? c.name_bn : c.name
    const termsEn = [
      'The Purchaser shall pay the price as per the payment schedule annexed. Delay beyond the grace period attracts a late fee as stated.',
      'If the Purchaser fails to pay three consecutive installments, the Developer may cancel the allotment after a 30-day notice, refunding amounts received after deduction as per company policy.',
      'The Developer shall hand over possession on completion of construction subject to full payment of all dues, utility and registration charges.',
      'Registration costs, stamp duty, VAT, gain tax and other government charges on transfer are payable by the Purchaser unless agreed otherwise.',
      'The Purchaser may transfer the allotment to another person only with the written consent of the Developer and on payment of the transfer fee.',
      'Common areas and facilities shall be used jointly by all owners; the Purchaser shall join the owners association upon handover.',
      'Any dispute shall first be settled amicably; failing which it shall be referred to arbitration under the Arbitration Act 2001 of Bangladesh.'
    ]
    const termsBn = [
      'ক্রেতা সংযুক্ত পেমেন্ট শিডিউল অনুযায়ী মূল্য পরিশোধ করবেন। গ্রেস পিরিয়ডের পর বিলম্বে উল্লিখিত হারে বিলম্ব ফি প্রযোজ্য হবে।',
      'ক্রেতা পরপর তিনটি কিস্তি পরিশোধে ব্যর্থ হলে ডেভেলপার ৩০ দিনের নোটিশ দিয়ে বরাদ্দ বাতিল করতে পারবেন এবং কোম্পানির নীতিমালা অনুযায়ী কর্তন সাপেক্ষে প্রাপ্ত অর্থ ফেরত দেবেন।',
      'সকল বকেয়া, ইউটিলিটি ও রেজিস্ট্রেশন চার্জ সম্পূর্ণ পরিশোধ সাপেক্ষে নির্মাণ সমাপ্তির পর ডেভেলপার দখল হস্তান্তর করবেন।',
      'রেজিস্ট্রেশন খরচ, স্ট্যাম্প শুল্ক, ভ্যাট, উৎসে কর ও অন্যান্য সরকারি চার্জ অন্যথায় সম্মত না হলে ক্রেতা বহন করবেন।',
      'ডেভেলপারের লিখিত সম্মতি ও ট্রান্সফার ফি পরিশোধ সাপেক্ষে ক্রেতা বরাদ্দ অন্য ব্যক্তির নিকট হস্তান্তর করতে পারবেন।',
      'কমন এরিয়া ও সুবিধাসমূহ সকল মালিক যৌথভাবে ব্যবহার করবেন; হস্তান্তরের পর ক্রেতা মালিক সমিতির সদস্য হবেন।',
      'কোনো বিরোধ প্রথমে আপোষে নিষ্পত্তি করা হবে; ব্যর্থ হলে সালিশ আইন ২০০১ অনুযায়ী সালিশে প্রেরণ করা হবে।'
    ]
    return {
      title: `Sale agreement ${b.code}`,
      body: `<h2 class="title">${L(pc, 'Agreement for Sale of Apartment', 'অ্যাপার্টমেন্ট বিক্রয় চুক্তিপত্র')}<small>${esc(b.code)}</small></h2>
      <p>${L(pc, `This agreement is made on ${esc(dt(pc, b.agreement_date ?? b.booking_date))} between <b>${esc(co)}</b>, ${esc(pc.company.address ?? '')} (the "Developer") and <b>${esc(cn)}</b>, son/daughter of ${esc(c.father_name ?? '')}, NID ${esc(c.nid ?? '')}, of ${esc(c.permanent_address ?? c.present_address ?? '')} (the "Purchaser").`, `অদ্য ${esc(dt(pc, b.agreement_date ?? b.booking_date))} তারিখে <b>${esc(co)}</b>, ${esc(pc.company.address_bn ?? pc.company.address ?? '')} ("ডেভেলপার") এবং <b>${esc(cn)}</b>, পিতা ${esc(c.father_name ?? '')}, জাতীয় পরিচয়পত্র নং ${esc(c.nid ?? '')}, ঠিকানা ${esc(c.permanent_address ?? c.present_address ?? '')} ("ক্রেতা")-এর মধ্যে এই চুক্তি সম্পাদিত হলো।`)}</p>
      <h3>${L(pc, 'Schedule of the apartment', 'অ্যাপার্টমেন্টের তফসিল')}</h3>${unitBlock(pc, u, p, bld)}
      <h3>${L(pc, 'Consideration', 'মূল্য')}</h3>${priceBlock(pc, b)}
      <h3>${L(pc, 'Terms & conditions', 'শর্তাবলি')}</h3><ol>${(pc.lang === 'bn' ? termsBn : termsEn).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
      <h3>${L(pc, 'Payment schedule', 'পেমেন্ট শিডিউল')}</h3>${scheduleTable(pc, inst)}
      ${signatures(pc, [L(pc, 'Purchaser', 'ক্রেতা'), L(pc, 'Witness', 'সাক্ষী'), L(pc, 'For the Developer', 'ডেভেলপারের পক্ষে')])}`
    }
  },

  async allotment_letter(pc, id) {
    const { b, c, u, p, bld } = await bookingBundle(pc, id)
    const cn = pc.lang === 'bn' && c.name_bn ? c.name_bn : c.name
    return {
      title: `Allotment letter ${b.code}`,
      body: `<p>${L(pc, 'Ref', 'সূত্র')}: ${esc(b.code)}/ALT &nbsp;&nbsp; ${L(pc, 'Date', 'তারিখ')}: ${esc(dt(pc, b.allotment_date ?? b.booking_date))}${pc.settings['format.banglaCalendar'] ? ' (' + esc(formatBanglaCalendar(b.allotment_date ?? b.booking_date)) + ')' : ''}</p>
      <p>${L(pc, 'To', 'বরাবর')}<br><b>${esc(cn)}</b><br>${esc(c.present_address ?? '')}<br>${esc(c.mobile ?? '')}</p>
      <h2 class="title">${L(pc, 'Letter of Allotment', 'বরাদ্দপত্র')}</h2>
      <p>${L(pc, 'Dear Sir/Madam,', 'জনাব/জনাবা,')}</p>
      <p>${L(pc, `We are pleased to inform you that the following apartment has been allotted to you against your booking ${esc(b.code)} dated ${esc(dt(pc, b.booking_date))}, subject to the terms and conditions of the sale agreement and timely payment of the installments.`, `আপনার ${esc(dt(pc, b.booking_date))} তারিখের বুকিং ${esc(b.code)}-এর বিপরীতে বিক্রয় চুক্তির শর্তাবলি ও যথাসময়ে কিস্তি পরিশোধ সাপেক্ষে নিম্নোক্ত অ্যাপার্টমেন্টটি আপনার নামে বরাদ্দ দেওয়া হলো।`)}</p>
      ${unitBlock(pc, u, p, bld)}
      ${kv([[L(pc, 'Total price', 'মোট মূল্য'), `<b>${money(pc, b.net_price)}</b> (${esc(words(pc, Number(b.net_price)))})`], [L(pc, 'Received to date', 'এ পর্যন্ত প্রাপ্ত'), money(pc, b.paid_total)]])}
      <p>${L(pc, 'Please preserve this letter carefully. It is not transferable without the written consent of the company.', 'অনুগ্রহ করে এই পত্রটি যত্নসহকারে সংরক্ষণ করুন। কোম্পানির লিখিত সম্মতি ছাড়া এটি হস্তান্তরযোগ্য নয়।')}</p>
      <p>${L(pc, 'With best regards,', 'শুভেচ্ছান্তে,')}</p>${signatures(pc, [L(pc, 'Managing Director', 'ব্যবস্থাপনা পরিচালক')])}`
    }
  },

  async payment_schedule(pc, id) {
    const { b, c, u, p, inst } = await bookingBundle(pc, id)
    return { title: `Payment schedule ${b.code}`, body: `<h2 class="title">${L(pc, 'Payment Schedule', 'পেমেন্ট শিডিউল')}<small>${esc(b.code)}</small></h2>${kv([[L(pc, 'Customer', 'গ্রাহক'), esc(c.name)], [L(pc, 'Project / unit', 'প্রকল্প / ইউনিট'), `${esc(p.name)} · ${esc(u.code)}`], [L(pc, 'Net price', 'নিট মূল্য'), money(pc, b.net_price)]])}${scheduleTable(pc, inst)}` }
  },

  async demand_letter(pc, id) {
    const { b, c, u, p, inst } = await bookingBundle(pc, id)
    const today = todayISO()
    const due = inst.filter((i) => i.due_date && i.due_date <= today && i.status !== 'pending_milestone' && Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0) > 0)
    const next = inst.filter((i) => i.due_date && i.due_date > today && Number(i.amount) - Number(i.paid || 0) > 0).slice(0, 1)
    const list = due.length ? due : next
    const total = list.reduce((s, i) => s + Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0), 0)
    return {
      title: `Demand letter ${b.code}`,
      body: `<p>${L(pc, 'Date', 'তারিখ')}: ${esc(dt(pc, today))}</p><p>${L(pc, 'To', 'বরাবর')}<br><b>${esc(c.name)}</b><br>${esc(c.present_address ?? '')}</p>
      <h2 class="title">${L(pc, 'Demand for Payment', 'পেমেন্টের চাহিদাপত্র')}</h2>
      <p>${L(pc, `Subject: Payment due for unit ${esc(u.code)}, ${esc(p.name)} (booking ${esc(b.code)})`, `বিষয়: ${esc(p.name)}, ইউনিট ${esc(u.code)} (বুকিং ${esc(b.code)})-এর প্রদেয় অর্থ`)}</p>
      <p>${L(pc, 'Dear valued customer, as per your payment schedule the following amount is now payable:', 'সম্মানিত গ্রাহক, আপনার পেমেন্ট শিডিউল অনুযায়ী নিম্নোক্ত অর্থ এখন প্রদেয়:')}</p>
      ${grid([{ label: L(pc, 'Particulars', 'বিবরণ') }, { label: L(pc, 'Due date', 'তারিখ') }, { label: L(pc, 'Amount due', 'প্রদেয়'), cls: 'r tnum' }], list.map((i) => [esc(i.title), esc(dt(pc, i.due_date)), money(pc, Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0))]), [L(pc, 'Total', 'মোট'), '', money(pc, total)])}
      <p>${L(pc, 'In words', 'কথায়')}: <b>${esc(words(pc, total))}</b></p>
      <p>${L(pc, 'You are requested to pay the amount within 7 days by cash, cheque, pay order, bank transfer, bKash or Nagad in favour of', 'অনুগ্রহ করে ৭ দিনের মধ্যে নগদ, চেক, পে-অর্ডার, ব্যাংক ট্রান্সফার, বিকাশ বা নগদের মাধ্যমে পরিশোধ করুন। প্রাপক:')} <b>${esc(pc.company.name)}</b>. ${L(pc, 'Late payment attracts a late fee as per the agreement.', 'বিলম্বে পরিশোধে চুক্তি অনুযায়ী বিলম্ব ফি প্রযোজ্য।')}</p>
      ${signatures(pc, [L(pc, 'Head of Accounts', 'হিসাব প্রধান')])}`
    }
  },

  async due_notice(pc, id) {
    const { b, c, u, p, inst } = await bookingBundle(pc, id)
    const today = todayISO()
    const due = inst.filter((i) => i.due_date && i.due_date < today && i.status !== 'pending_milestone' && Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0) > 0)
    const total = due.reduce((s, i) => s + Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0), 0)
    return {
      title: `Due notice ${b.code}`,
      body: `<p>${L(pc, 'Date', 'তারিখ')}: ${esc(dt(pc, today))}</p><p><b>${esc(c.name)}</b><br>${esc(c.present_address ?? '')}</p>
      <h2 class="title">${L(pc, 'Notice of Overdue Payment', 'বকেয়া পরিশোধের নোটিশ')}</h2>
      <p>${L(pc, `Our records show that the following installments for unit ${esc(u.code)} at ${esc(p.name)} remain unpaid past their due date:`, `${esc(p.name)}-এর ইউনিট ${esc(u.code)}-এর নিম্নোক্ত কিস্তিগুলো নির্ধারিত তারিখ পেরিয়ে অপরিশোধিত রয়েছে:`)}</p>
      ${grid([{ label: L(pc, 'Installment', 'কিস্তি') }, { label: L(pc, 'Due date', 'তারিখ') }, { label: L(pc, 'Outstanding', 'বকেয়া'), cls: 'r tnum' }], due.map((i) => [esc(i.title), esc(dt(pc, i.due_date)), money(pc, Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0))]), [L(pc, 'Total overdue', 'মোট বকেয়া'), '', money(pc, total)])}
      <p>${L(pc, 'Please clear the dues within 15 days of this notice. Failure may lead to cancellation of the allotment as per clause 2 of the sale agreement.', 'এই নোটিশের ১৫ দিনের মধ্যে বকেয়া পরিশোধ করুন। অন্যথায় বিক্রয় চুক্তির ২ নং ধারা অনুযায়ী বরাদ্দ বাতিল হতে পারে।')}</p>
      ${signatures(pc, [L(pc, 'Authorised signatory', 'অনুমোদিত স্বাক্ষরকারী')])}`
    }
  },

  async customer_statement(pc, id, params) {
    const isBooking = params.entity === 'bookings'
    const st = await customerStatement(pc.q, pc.ctx, isBooking ? { bookingId: id } : { customerId: id })
    let body = `<h2 class="title">${L(pc, 'Customer Statement', 'গ্রাহক স্টেটমেন্ট')}<small>${esc(dt(pc, todayISO()))}</small></h2>${customerBlock(pc, st.customer)}`
    for (const bk of st.bookings) {
      body += `<h3>${esc(bk.project?.name ?? '')} · ${L(pc, 'Unit', 'ইউনিট')} ${esc(bk.unit?.code ?? '')} · ${esc(bk.booking.code)} (${ev(pc, bk.booking.status)})</h3>
      ${kv([[L(pc, 'Net price', 'নিট মূল্য'), money(pc, bk.booking.net_price)], [L(pc, 'Received', 'প্রাপ্ত'), money(pc, bk.booking.paid_total)], [L(pc, 'Balance', 'বাকি'), `<b>${money(pc, bk.booking.due_total)}</b>`]])}
      ${scheduleTable(pc, bk.installments)}
      <h4>${L(pc, 'Receipts', 'প্রাপ্তি')}</h4>${grid([{ label: L(pc, 'Date', 'তারিখ') }, { label: L(pc, 'Receipt', 'রিসিপ্ট') }, { label: L(pc, 'Mode', 'পদ্ধতি') }, { label: L(pc, 'Status', 'অবস্থা') }, { label: L(pc, 'Amount', 'পরিমাণ'), cls: 'r tnum' }], bk.receipts.map((r: Row) => [esc(dt(pc, r.date)), esc(r.code), ev(pc, r.method), ev(pc, r.status), money(pc, r.status === 'posted' ? r.amount : 0)]), ['', '', '', L(pc, 'Total', 'মোট'), money(pc, bk.receipts.filter((r: Row) => r.status === 'posted').reduce((s: number, r: Row) => s + Number(r.amount), 0))])}`
    }
    if (st.advances.length) body += `<h3>${L(pc, 'Unallocated advances', 'অসমন্বিত অগ্রিম')}</h3>${grid([{ label: L(pc, 'Date', 'তারিখ') }, { label: L(pc, 'Receipt', 'রিসিপ্ট') }, { label: L(pc, 'Amount', 'পরিমাণ'), cls: 'r tnum' }], st.advances.map((r: Row) => [esc(dt(pc, r.date)), esc(r.code), money(pc, r.amount)]))}`
    return { title: `Statement ${st.customer.name}`, body }
  },

  async kyc_form(pc, id) {
    const c = await mustFind(pc.q, pc.ctx, 'customers', id)
    const photo = c.photo ? `<img src="${esc(c.photo)}" style="width:100px;height:120px;object-fit:cover;border:1px solid #ccc;float:right">` : `<div style="width:100px;height:120px;border:1px dashed #aaa;float:right;text-align:center;padding-top:44px;color:#999">${L(pc, 'Photo', 'ছবি')}</div>`
    return {
      title: `KYC ${c.name}`,
      body: `<h2 class="title">${L(pc, 'Customer KYC Form', 'গ্রাহক কেওয়াইসি ফর্ম')}<small>${esc(c.code)}</small></h2>${photo}
      ${kv([[L(pc, 'Name', 'নাম'), esc(c.name)], [L(pc, 'Name (Bangla)', 'নাম (বাংলা)'), esc(c.name_bn ?? '')], [L(pc, "Father's name", 'পিতার নাম'), esc(c.father_name ?? '')], [L(pc, "Mother's name", 'মাতার নাম'), esc(c.mother_name ?? '')], [L(pc, "Spouse's name", 'স্বামী/স্ত্রীর নাম'), esc(c.spouse_name ?? '')], [L(pc, 'Date of birth', 'জন্ম তারিখ'), esc(dt(pc, c.dob))], [L(pc, 'NID', 'এনআইডি'), esc(c.nid ?? '')], [L(pc, 'Passport', 'পাসপোর্ট'), esc(c.passport ?? '')], [L(pc, 'TIN', 'টিআইএন'), esc(c.tin ?? '')], [L(pc, 'Occupation', 'পেশা'), `${esc(c.occupation ?? '')} ${c.organization ? '· ' + esc(c.organization) : ''}`], [L(pc, 'Mobile', 'মোবাইল'), `${esc(c.mobile ?? '')} ${c.alt_mobile ? '/ ' + esc(c.alt_mobile) : ''}`], [L(pc, 'Email', 'ইমেইল'), esc(c.email ?? '')], [L(pc, 'Present address', 'বর্তমান ঠিকানা'), esc(c.present_address ?? '')], [L(pc, 'Permanent address', 'স্থায়ী ঠিকানা'), esc(c.permanent_address ?? '')], [L(pc, 'Nominee', 'নমিনি'), `${esc(c.nominee_name ?? '')} (${esc(c.nominee_relation ?? '')}) · NID ${esc(c.nominee_nid ?? '')} · ${esc(c.nominee_mobile ?? '')}`]])}
      ${c.joint_buyers ? `<p><b>${L(pc, 'Joint buyers', 'যৌথ ক্রেতা')}</b><br>${esc(c.joint_buyers).replace(/\n/g, '<br>')}</p>` : ''}
      ${signatures(pc, [L(pc, 'Customer signature', 'গ্রাহকের স্বাক্ষর'), L(pc, 'Verified by', 'যাচাইকারী')])}`
    }
  },

  async possession_letter(pc, id) {
    const h = await mustFind(pc.q, pc.ctx, 'handovers', id)
    const { b, c, u, p, bld } = await bookingBundle(pc, h.booking_id)
    return {
      title: `Possession letter ${u.code}`,
      body: `<h2 class="title">${L(pc, 'Letter of Possession', 'দখল হস্তান্তরপত্র')}</h2><p>${L(pc, 'Date', 'তারিখ')}: ${esc(dt(pc, h.handover_date ?? todayISO()))}</p>
      <p>${L(pc, `This is to certify that physical possession of the apartment described below has been handed over to <b>${esc(c.name)}</b> on full settlement of all dues under booking ${esc(b.code)}.`, `এই মর্মে প্রত্যয়ন করা হচ্ছে যে, বুকিং ${esc(b.code)}-এর সকল পাওনা পরিশোধ সাপেক্ষে নিম্নবর্ণিত অ্যাপার্টমেন্টের দখল <b>${esc(c.name_bn || c.name)}</b>-এর নিকট হস্তান্তর করা হলো।`)}</p>
      ${unitBlock(pc, u, p, bld)}${kv([[L(pc, 'Electric meter', 'বিদ্যুৎ মিটার'), esc(h.electric_meter ?? '')], [L(pc, 'Gas connection', 'গ্যাস সংযোগ'), esc(h.gas_connection ?? '')], [L(pc, 'Water connection', 'পানি সংযোগ'), esc(h.water_connection ?? '')], [L(pc, 'Keys handed over', 'চাবি'), bnNum(pc, h.keys_count ?? '')]])}
      ${signatures(pc, [L(pc, 'Owner', 'মালিক'), L(pc, 'For the company', 'কোম্পানির পক্ষে')])}`
    }
  },

  async completion_certificate(pc, id) {
    const h = await mustFind(pc.q, pc.ctx, 'handovers', id)
    const { c, u, p } = await bookingBundle(pc, h.booking_id)
    return { title: 'Completion certificate', body: `<h2 class="title">${L(pc, 'Completion Certificate', 'সমাপ্তি সনদ')}<small>${esc(h.completion_certificate ?? '')}</small></h2><p>${L(pc, `Certified that construction of apartment <b>${esc(u.code)}</b> at <b>${esc(p.name)}</b>, owned by ${esc(c.name)}, has been completed in accordance with the approved plan and specifications.`, `প্রত্যয়ন করা যাচ্ছে যে, ${esc(c.name_bn || c.name)}-এর মালিকানাধীন <b>${esc(p.name_bn || p.name)}</b>-এর অ্যাপার্টমেন্ট <b>${esc(u.code)}</b>-এর নির্মাণ অনুমোদিত নকশা ও বিবরণ অনুযায়ী সম্পন্ন হয়েছে।`)}</p>${signatures(pc, [L(pc, 'Project Engineer', 'প্রকল্প প্রকৌশলী'), L(pc, 'Managing Director', 'ব্যবস্থাপনা পরিচালক')])}` }
  },

  async registration_estimate(pc, id) {
    const r = await mustFind(pc.q, pc.ctx, 'registrations', id)
    const dv = Number(r.deed_value)
    const pct = (x: number) => Math.round((dv * x) / 100)
    const rows: [string, number, number][] = [
      [L(pc, 'Stamp duty', 'স্ট্যাম্প শুল্ক'), r.stamp_duty_pct, pct(r.stamp_duty_pct)],
      [L(pc, 'Registration fee', 'রেজিস্ট্রেশন ফি'), r.registration_fee_pct, pct(r.registration_fee_pct)],
      [L(pc, 'Local government tax', 'স্থানীয় সরকার কর'), r.local_tax_pct, pct(r.local_tax_pct)],
      [L(pc, 'Source tax (gain tax)', 'উৎসে কর'), r.gain_tax_pct, pct(r.gain_tax_pct)],
      [L(pc, 'VAT', 'ভ্যাট'), r.vat_pct, pct(r.vat_pct)]
    ]
    return { title: 'Registration estimate', body: `<h2 class="title">${L(pc, 'Registration Cost Estimate', 'রেজিস্ট্রেশন খরচের হিসাব')}</h2>${kv([[L(pc, 'Deed value', 'দলিল মূল্য'), money(pc, dv)]])}${grid([{ label: L(pc, 'Item', 'খাত') }, { label: '%', cls: 'r' }, { label: L(pc, 'Amount', 'পরিমাণ'), cls: 'r tnum' }], [...rows.map(([a, b, cc]) => [esc(a), bnNum(pc, b), money(pc, cc)]), [L(pc, 'Other costs', 'অন্যান্য'), '', money(pc, r.other_cost)]], [L(pc, 'Total', 'মোট'), '', money(pc, r.total_cost)])}<p>${esc(words(pc, Number(r.total_cost)))}</p>` }
  },

  // ------------------------------------------------------------------ procurement & finance documents
  async purchase_order(pc, id) {
    const o = await mustFind(pc.q, pc.ctx, 'purchase_orders', id)
    const v = await mustFind(pc.q, pc.ctx, 'vendors', o.vendor_id)
    const lb = await labelsFor(pc, 'purchase_orders', o)
    const lines = await findWhere(pc.q, pc.ctx, 'po_lines', { po_id: id })
    const items = new Map((await findWhere(pc.q, pc.ctx, 'items', { id: lines.map((l) => l.item_id) })).map((i) => [i.id, i]))
    return {
      title: `PO ${o.code}`,
      body: `<h2 class="title">${L(pc, 'Purchase Order', 'ক্রয় আদেশ')}<small>${esc(o.code)} · ${esc(dt(pc, o.date))}</small></h2>
      <div class="two">${kv([[L(pc, 'Vendor', 'সরবরাহকারী'), `<b>${esc(v.name)}</b>`], [L(pc, 'Address', 'ঠিকানা'), esc(v.address ?? '')], [L(pc, 'Mobile', 'মোবাইল'), esc(v.mobile ?? '')], ['BIN', esc(v.bin ?? '')]])}${kv([[L(pc, 'Project', 'প্রকল্প'), esc(lb.project_id ?? '')], [L(pc, 'Deliver to', 'সরবরাহের স্থান'), esc(lb.store_id ?? '')], [L(pc, 'Delivery by', 'সরবরাহের তারিখ'), esc(dt(pc, o.delivery_date))], [L(pc, 'Status', 'অবস্থা'), ev(pc, o.status)]])}</div>
      ${grid([{ label: '#' }, { label: L(pc, 'Item', 'আইটেম') }, { label: L(pc, 'Unit', 'একক') }, { label: L(pc, 'Qty', 'পরিমাণ'), cls: 'r' }, { label: L(pc, 'Rate', 'দর'), cls: 'r tnum' }, { label: 'VAT %', cls: 'r' }, { label: L(pc, 'Amount', 'মূল্য'), cls: 'r tnum' }], lines.map((l, i) => [String(i + 1), esc(items.get(l.item_id)?.name ?? ''), esc(items.get(l.item_id)?.uom ?? ''), num(pc, l.qty), money(pc, l.rate, false), String(l.vat_pct ?? 0), money(pc, l.amount, false)]))}
      ${kv([[L(pc, 'Subtotal', 'উপমোট'), money(pc, o.subtotal)], ['VAT', money(pc, o.vat_amount)], [L(pc, 'Discount', 'ছাড়'), money(pc, o.discount)], [`<b>${L(pc, 'Total', 'মোট')}</b>`, `<b>${money(pc, o.total)}</b>`]])}
      <p>${L(pc, 'In words', 'কথায়')}: ${esc(words(pc, Number(o.total)))}</p><p><b>${L(pc, 'Terms', 'শর্তাবলি')}:</b> ${esc(o.terms ?? '')}</p>${signatures(pc)}`
    }
  },

  async purchase_bill(pc, id) {
    const b = await mustFind(pc.q, pc.ctx, 'purchase_bills', id)
    const v = await mustFind(pc.q, pc.ctx, 'vendors', b.vendor_id)
    const lines = await findWhere(pc.q, pc.ctx, 'bill_lines', { bill_id: id })
    const lbl = (await refLabels(pc.q, pc.ctx, getEntity('bill_lines'), lines))
    return {
      title: `Bill ${b.code}`,
      body: `<h2 class="title">${L(pc, 'Purchase Bill', 'ক্রয় বিল')}<small>${esc(b.code)} · ${esc(dt(pc, b.date))}</small></h2>${kv([[L(pc, 'Vendor', 'সরবরাহকারী'), esc(v.name)], [L(pc, 'Vendor bill no.', 'বিল নং'), esc(b.bill_no ?? '')], ['Mushak 6.3', esc(b.mushak_no ?? '')], [L(pc, '3-way match', '৩-মুখী মিল'), esc(b.match_status ?? '')]])}
      ${grid([{ label: L(pc, 'Item / account', 'আইটেম / হিসাব') }, { label: L(pc, 'Qty', 'পরিমাণ'), cls: 'r' }, { label: L(pc, 'Rate', 'দর'), cls: 'r tnum' }, { label: 'VAT %', cls: 'r' }, { label: L(pc, 'Amount', 'মূল্য'), cls: 'r tnum' }], lines.map((l) => [esc(lbl[l.id]?.item_id || lbl[l.id]?.account_id || l.description || ''), num(pc, l.qty), money(pc, l.rate, false), String(l.vat_pct ?? 0), money(pc, l.amount, false)]))}
      ${kv([[L(pc, 'Subtotal', 'উপমোট'), money(pc, b.subtotal)], ['VAT', money(pc, b.vat_amount)], [L(pc, 'Bill total', 'বিলের মোট'), money(pc, b.total)], [`VDS (${b.vds_pct ?? 0}%)`, money(pc, -Number(b.vds_amount || 0))], [`AIT (${b.ait_pct ?? 0}%)`, money(pc, -Number(b.ait_amount || 0))], [`<b>${L(pc, 'Net payable', 'নিট প্রদেয়')}</b>`, `<b>${money(pc, b.payable)}</b>`], [L(pc, 'Paid', 'পরিশোধিত'), money(pc, b.paid_amount)]])}${signatures(pc)}`
    }
  },

  async grn(pc, id) {
    const g = await mustFind(pc.q, pc.ctx, 'grns', id)
    const lb = await labelsFor(pc, 'grns', g)
    const lines = await findWhere(pc.q, pc.ctx, 'grn_lines', { grn_id: id })
    const ll = await refLabels(pc.q, pc.ctx, getEntity('grn_lines'), lines)
    return { title: `GRN ${g.code}`, body: `<h2 class="title">${L(pc, 'Goods Receipt Note', 'মাল গ্রহণ নোট')}<small>${esc(g.code)} · ${esc(dt(pc, g.date))}</small></h2>${kv([[L(pc, 'Vendor', 'সরবরাহকারী'), esc(lb.vendor_id ?? '')], [L(pc, 'PO', 'ক্রয় আদেশ'), esc(lb.po_id ?? '')], [L(pc, 'Store', 'স্টোর'), esc(lb.store_id ?? '')], [L(pc, 'Challan', 'চালান'), esc(g.challan_no ?? '')], [L(pc, 'Vehicle', 'গাড়ি'), esc(g.vehicle_no ?? '')]])}${grid([{ label: L(pc, 'Item', 'আইটেম') }, { label: L(pc, 'Qty', 'পরিমাণ'), cls: 'r' }, { label: L(pc, 'Rate', 'দর'), cls: 'r tnum' }, { label: L(pc, 'Amount', 'মূল্য'), cls: 'r tnum' }, { label: L(pc, 'Remarks', 'মন্তব্য') }], lines.map((l) => [esc(ll[l.id]?.item_id ?? ''), num(pc, l.qty), money(pc, l.rate, false), money(pc, l.amount, false), esc(l.remarks ?? '')]), [L(pc, 'Total', 'মোট'), '', '', money(pc, g.total), ''])}${signatures(pc, [L(pc, 'Received by (store)', 'গ্রহণকারী'), L(pc, 'Checked by (engineer)', 'যাচাইকারী'), L(pc, 'Approved', 'অনুমোদন')])}` }
  },

  async requisition(pc, id) {
    const r = await mustFind(pc.q, pc.ctx, 'requisitions', id)
    const lb = await labelsFor(pc, 'requisitions', r)
    const lines = await findWhere(pc.q, pc.ctx, 'requisition_lines', { requisition_id: id })
    const ll = await refLabels(pc.q, pc.ctx, getEntity('requisition_lines'), lines)
    return { title: `Requisition ${r.code}`, body: `<h2 class="title">${L(pc, 'Purchase Requisition', 'ক্রয় চাহিদাপত্র')}<small>${esc(r.code)} · ${esc(dt(pc, r.date))}</small></h2>${kv([[L(pc, 'Project', 'প্রকল্প'), esc(lb.project_id ?? '')], [L(pc, 'Required by', 'প্রয়োজন'), esc(dt(pc, r.required_by))], [L(pc, 'Purpose', 'উদ্দেশ্য'), esc(r.purpose ?? '')], [L(pc, 'Requested by', 'চাহিদাকারী'), esc(r.requested_by ?? '')]])}${grid([{ label: L(pc, 'Item', 'আইটেম') }, { label: L(pc, 'Qty', 'পরিমাণ'), cls: 'r' }, { label: L(pc, 'Est. rate', 'আনুমানিক দর'), cls: 'r tnum' }, { label: L(pc, 'Est. amount', 'আনুমানিক মূল্য'), cls: 'r tnum' }, { label: L(pc, 'Remarks', 'মন্তব্য') }], lines.map((l) => [esc(ll[l.id]?.item_id ?? ''), num(pc, l.qty), money(pc, l.est_rate, false), money(pc, l.amount, false), esc(l.remarks ?? '')]), [L(pc, 'Total', 'মোট'), '', '', money(pc, r.est_total), ''])}${signatures(pc, [L(pc, 'Site engineer', 'সাইট প্রকৌশলী'), L(pc, 'Project manager', 'প্রকল্প ব্যবস্থাপক'), L(pc, 'Approved', 'অনুমোদন')])}` }
  },

  async comparative_statement(pc, id) {
    const rep = await runReport(pc.ctx, 'comparative_statement', { quotation_id: id })
    return { title: 'Comparative statement', body: reportBody(pc, rep), landscape: true }
  },

  async payment_voucher(pc, id, params) {
    const entity = params.entity as string
    const r = await mustFind(pc.q, pc.ctx, entity, id)
    const lb = await labelsFor(pc, entity, r)
    const payee = lb.vendor_id || lb.contractor_id || lb.landowner_id || ''
    return voucherDoc(pc, { code: r.code, date: r.date, title: L(pc, 'Payment Voucher', 'পেমেন্ট ভাউচার'), payee, amount: Number(r.amount), method: r.method, ref: r.cheque_no || r.trx_id || r.reference, narration: r.notes ?? '', voucherId: r.voucher_id, status: r.status })
  },

  async voucher(pc, id) {
    const v = await mustFind(pc.q, pc.ctx, 'vouchers', id)
    return voucherDoc(pc, { code: v.code, date: v.date, title: `${enumLabel(v.type, pc.lang)} ${L(pc, 'Voucher', 'ভাউচার')}`, payee: '', amount: Number(v.total), narration: v.narration, voucherId: v.id, status: v.status })
  },

  async ra_bill(pc, id) {
    const b = await mustFind(pc.q, pc.ctx, 'ra_bills', id)
    const lb = await labelsFor(pc, 'ra_bills', b)
    const lines = await findWhere(pc.q, pc.ctx, 'ra_lines', { ra_bill_id: id })
    return {
      title: `RA bill ${b.code}`,
      body: `<h2 class="title">${L(pc, 'Running Account Bill', 'রানিং অ্যাকাউন্ট বিল')} #${bnNum(pc, b.bill_no)}${b.is_final ? ` (${L(pc, 'Final', 'চূড়ান্ত')})` : ''}<small>${esc(b.code)} · ${esc(dt(pc, b.date))}</small></h2>${kv([[L(pc, 'Contractor', 'ঠিকাদার'), esc(lb.contractor_id ?? '')], [L(pc, 'Work order', 'কার্যাদেশ'), esc(lb.work_order_id ?? '')], [L(pc, 'Project', 'প্রকল্প'), esc(lb.project_id ?? '')], [L(pc, 'Period', 'সময়কাল'), `${esc(dt(pc, b.period_from))} – ${esc(dt(pc, b.period_to))}`]])}
      ${grid([{ label: L(pc, 'Description', 'বিবরণ') }, { label: L(pc, 'Unit', 'একক') }, { label: L(pc, 'Previous', 'পূর্ববর্তী'), cls: 'r' }, { label: L(pc, 'This bill', 'এই বিল'), cls: 'r' }, { label: L(pc, 'Up to date', 'সর্বমোট'), cls: 'r' }, { label: L(pc, 'Rate', 'দর'), cls: 'r tnum' }, { label: L(pc, 'Amount', 'মূল্য'), cls: 'r tnum' }], lines.map((l) => [esc(l.description), esc(l.unit ?? ''), num(pc, l.prev_qty), num(pc, l.this_qty), num(pc, Number(l.prev_qty || 0) + Number(l.this_qty || 0)), money(pc, l.rate, false), money(pc, l.amount, false)]), [L(pc, 'Work done this bill', 'এই বিলের কাজ'), '', '', '', '', '', money(pc, b.gross_amount)])}
      ${kv([[L(pc, 'Previously billed', 'পূর্বে বিলকৃত'), money(pc, b.previous_amount)], [L(pc, 'Gross this bill', 'এই বিলের মোট'), money(pc, b.gross_amount)], [L(pc, 'Less retention', 'বাদ রিটেনশন'), money(pc, -Number(b.retention_amount || 0))], [L(pc, 'Less advance recovery', 'বাদ অগ্রিম সমন্বয়'), money(pc, -Number(b.advance_recovery || 0))], [L(pc, 'Less VAT (VDS)', 'বাদ ভ্যাট'), money(pc, -Number(b.vat_amount || 0))], [L(pc, 'Less AIT', 'বাদ আয়কর'), money(pc, -Number(b.ait_amount || 0))], [L(pc, 'Less other deductions', 'বাদ অন্যান্য'), money(pc, -Number(b.other_deduction || 0))], [`<b>${L(pc, 'Net payable', 'নিট প্রদেয়')}</b>`, `<b>${money(pc, b.net_payable)}</b>`]])}
      <p>${esc(words(pc, Number(b.net_payable)))}</p>${signatures(pc, [L(pc, 'Site engineer', 'সাইট প্রকৌশলী'), L(pc, 'Project manager', 'প্রকল্প ব্যবস্থাপক'), L(pc, 'Accounts', 'হিসাব'), L(pc, 'Approved', 'অনুমোদন')])}`
    }
  },

  async payment_certificate(pc, id) {
    const b = await mustFind(pc.q, pc.ctx, 'ra_bills', id)
    const lb = await labelsFor(pc, 'ra_bills', b)
    return { title: 'Payment certificate', body: `<h2 class="title">${L(pc, 'Interim Payment Certificate', 'অন্তর্বর্তী পেমেন্ট সার্টিফিকেট')}<small>${esc(b.code)}</small></h2><p>${L(pc, `Certified that <b>${esc(lb.contractor_id ?? '')}</b> has executed work valued at <b>${money(pc, b.gross_amount)}</b> under work order ${esc(lb.work_order_id ?? '')} during ${esc(dt(pc, b.period_from))} – ${esc(dt(pc, b.period_to))}. After statutory and contractual deductions, a net amount of <b>${money(pc, b.net_payable)}</b> (${esc(amountInWordsEn(Number(b.net_payable)))}) is certified for payment.`, `প্রত্যয়ন করা যাচ্ছে যে, <b>${esc(lb.contractor_id ?? '')}</b> কার্যাদেশ ${esc(lb.work_order_id ?? '')}-এর আওতায় ${esc(dt(pc, b.period_from))} – ${esc(dt(pc, b.period_to))} সময়ে <b>${money(pc, b.gross_amount)}</b> মূল্যের কাজ সম্পাদন করেছেন। আইনগত ও চুক্তিগত কর্তনের পর নিট <b>${money(pc, b.net_payable)}</b> (${esc(amountInWordsBn(Number(b.net_payable)))}) পরিশোধের জন্য প্রত্যয়ন করা হলো।`)}</p>${signatures(pc, [L(pc, 'Consultant / engineer', 'পরামর্শক / প্রকৌশলী'), L(pc, 'Project manager', 'প্রকল্প ব্যবস্থাপক'), L(pc, 'Director', 'পরিচালক')])}` }
  },

  async work_order(pc, id) {
    const w = await mustFind(pc.q, pc.ctx, 'work_orders', id)
    const lb = await labelsFor(pc, 'work_orders', w)
    const lines = await findWhere(pc.q, pc.ctx, 'wo_lines', { work_order_id: id })
    return { title: `Work order ${w.code}`, body: `<h2 class="title">${L(pc, 'Work Order', 'কার্যাদেশ')}<small>${esc(w.code)} · ${esc(dt(pc, w.date))}</small></h2>${kv([[L(pc, 'Contractor', 'ঠিকাদার'), `<b>${esc(lb.contractor_id ?? '')}</b>`], [L(pc, 'Project', 'প্রকল্প'), esc(lb.project_id ?? '')], [L(pc, 'Work', 'কাজ'), esc(w.title)], [L(pc, 'Duration', 'মেয়াদ'), `${esc(dt(pc, w.start_date))} – ${esc(dt(pc, w.end_date))}`], [L(pc, 'Retention', 'রিটেনশন'), `${w.retention_pct ?? 0}%`], ['VAT / AIT', `${w.vat_pct ?? 0}% / ${w.ait_pct ?? 0}%`]])}${grid([{ label: L(pc, 'Description', 'বিবরণ') }, { label: L(pc, 'Unit', 'একক') }, { label: L(pc, 'Qty', 'পরিমাণ'), cls: 'r' }, { label: L(pc, 'Rate', 'দর'), cls: 'r tnum' }, { label: L(pc, 'Amount', 'মূল্য'), cls: 'r tnum' }], lines.map((l) => [esc(l.description), esc(l.unit ?? ''), num(pc, l.qty), money(pc, l.rate, false), money(pc, l.amount, false)]), [L(pc, 'Contract value', 'চুক্তি মূল্য'), '', '', '', money(pc, w.contract_value)])}<p>${esc(words(pc, Number(w.contract_value)))}</p><p><b>${L(pc, 'Scope & terms', 'পরিধি ও শর্ত')}:</b> ${esc(w.scope ?? '').replace(/\n/g, '<br>')}</p>${signatures(pc, [L(pc, 'Contractor', 'ঠিকাদার'), L(pc, 'For the company', 'কোম্পানির পক্ষে')])}` }
  },

  async material_issue(pc, id) {
    const m = await mustFind(pc.q, pc.ctx, 'material_issues', id)
    const lb = await labelsFor(pc, 'material_issues', m)
    const lines = await findWhere(pc.q, pc.ctx, 'issue_lines', { issue_id: id })
    const ll = await refLabels(pc.q, pc.ctx, getEntity('issue_lines'), lines)
    return { title: `Issue ${m.code}`, body: `<h2 class="title">${L(pc, 'Material Issue Slip', 'মালামাল ইস্যু স্লিপ')}<small>${esc(m.code)} · ${esc(dt(pc, m.date))}</small></h2>${kv([[L(pc, 'Store', 'স্টোর'), esc(lb.store_id ?? '')], [L(pc, 'Project', 'প্রকল্প'), esc(lb.project_id ?? '')], [L(pc, 'Floor / work', 'তলা / কাজ'), `${esc(m.floor ?? '')} ${esc(lb.boq_item_id ?? '')}`], [L(pc, 'Issued to', 'যাকে ইস্যু'), esc(m.issued_to ?? '')]])}${grid([{ label: L(pc, 'Item', 'আইটেম') }, { label: L(pc, 'Qty', 'পরিমাণ'), cls: 'r' }], lines.map((l) => [esc(ll[l.id]?.item_id ?? ''), num(pc, l.qty)]))}${signatures(pc, [L(pc, 'Store keeper', 'স্টোর কিপার'), L(pc, 'Received by', 'গ্রহণকারী'), L(pc, 'Engineer', 'প্রকৌশলী')])}` }
  },

  async payslips(pc, id) {
    const run = await mustFind(pc.q, pc.ctx, 'payroll_runs', id)
    const slips = await findWhere(pc.q, pc.ctx, 'payslips', { payroll_run_id: id })
    const emps = new Map((await findWhere(pc.q, pc.ctx, 'employees', { id: slips.map((s) => s.employee_id) })).map((e) => [e.id, e]))
    const body = slips
      .map((s) => {
        const e = emps.get(s.employee_id) ?? {}
        return `<div class="copy"><h2 class="title">${L(pc, 'Payslip', 'পে-স্লিপ')}<small>${esc(run.month)}</small></h2>${kv([[L(pc, 'Employee', 'কর্মচারী'), `<b>${esc(e.name ?? '')}</b> (${esc(e.code ?? '')})`], [L(pc, 'Designation', 'পদবি'), esc(e.designation ?? '')], [L(pc, 'Days paid', 'বেতনযোগ্য দিন'), num(pc, s.present_days, 1)]])}
        <div class="two">${grid([{ label: L(pc, 'Earnings', 'আয়') }, { label: '', cls: 'r tnum' }], [[L(pc, 'Basic', 'মূল বেতন'), money(pc, e.basic)], [L(pc, 'House rent', 'বাড়ি ভাড়া'), money(pc, e.house_rent)], [L(pc, 'Medical', 'চিকিৎসা'), money(pc, e.medical)], [L(pc, 'Conveyance', 'যাতায়াত'), money(pc, e.conveyance)], [L(pc, 'Other', 'অন্যান্য'), money(pc, e.other_allowance)]], [L(pc, 'Gross', 'মোট'), money(pc, s.gross)])}
        ${grid([{ label: L(pc, 'Deductions', 'কর্তন') }, { label: '', cls: 'r tnum' }], [[L(pc, 'Absence', 'অনুপস্থিতি'), money(pc, s.absent_deduction)], [L(pc, 'Advance / loan', 'অগ্রিম / ঋণ'), money(pc, s.advance_deduction)], [L(pc, 'Provident fund', 'প্রভিডেন্ট ফান্ড'), money(pc, s.pf)], [L(pc, 'Income tax', 'আয়কর'), money(pc, s.tax)], [L(pc, 'Other', 'অন্যান্য'), money(pc, s.other_deduction)]], [L(pc, 'Total', 'মোট'), money(pc, Number(s.gross) - Number(s.net))])}</div>
        <p class="amount">${L(pc, 'Net pay', 'নিট বেতন')}: ${money(pc, s.net)}</p><p>${esc(words(pc, Number(s.net)))}</p>${signatures(pc, [L(pc, 'Employee', 'কর্মচারী'), L(pc, 'HR', 'এইচআর')])}</div>`
      })
      .join('')
    return { title: `Payslips ${run.month}`, body: body || '<p>No payslips. Process the payroll first.</p>' }
  },

  async salary_sheet(pc, id) {
    const run = await mustFind(pc.q, pc.ctx, 'payroll_runs', id)
    return { title: `Salary sheet ${run.month}`, body: reportBody(pc, await runReport(pc.ctx, 'salary_sheet', { month: run.month })), landscape: true }
  },

  async labor_sheet(pc, id) {
    const s = await mustFind(pc.q, pc.ctx, 'labor_payments', id)
    const lines = await findWhere(pc.q, pc.ctx, 'labor_payment_lines', { labor_payment_id: id })
    const ll = await refLabels(pc.q, pc.ctx, getEntity('labor_payment_lines'), lines)
    return { title: `Wage sheet ${s.code}`, body: `<h2 class="title">${L(pc, 'Labour Wage Sheet', 'শ্রমিক মজুরি শিট')}<small>${esc(s.code)} · ${esc(dt(pc, s.period_from))} – ${esc(dt(pc, s.period_to))}</small></h2>${grid([{ label: L(pc, 'Worker', 'শ্রমিক') }, { label: L(pc, 'Days', 'দিন'), cls: 'r' }, { label: 'OT', cls: 'r' }, { label: L(pc, 'Wage', 'মজুরি'), cls: 'r tnum' }, { label: L(pc, 'Advance', 'অগ্রিম'), cls: 'r tnum' }, { label: L(pc, 'Net', 'নিট'), cls: 'r tnum' }, { label: L(pc, 'Signature', 'স্বাক্ষর') }], lines.map((l) => [esc(ll[l.id]?.worker_id ?? ''), num(pc, l.days, 1), num(pc, l.ot_hours, 1), money(pc, l.wage, false), money(pc, l.advance, false), money(pc, l.net, false), '']), [L(pc, 'Total', 'মোট'), '', '', money(pc, s.gross_total), money(pc, s.advance_total), money(pc, s.net_total), ''])}${signatures(pc, [L(pc, 'Site in-charge', 'সাইট ইনচার্জ'), L(pc, 'Accounts', 'হিসাব'), L(pc, 'Approved', 'অনুমোদন')])}` }
  },

  async dpr(pc, id) {
    const d = await mustFind(pc.q, pc.ctx, 'dprs', id)
    const lb = await labelsFor(pc, 'dprs', d)
    const photos = (await findWhere(pc.q, pc.ctx, 'documents', { entity: 'dprs', record_id: id })).filter((x) => String(x.mime).startsWith('image/'))
    const { documentDataUrl } = await import('../core/documents')
    const imgs: string[] = []
    for (const ph of photos.slice(0, 6)) {
      const u = await documentDataUrl(ph)
      if (u) imgs.push(`<figure style="margin:0"><img src="${u}" style="width:100%;height:150px;object-fit:cover;border-radius:4px"><figcaption class="small muted">${esc(ph.caption || ph.title)}</figcaption></figure>`)
    }
    return { title: `DPR ${d.code}`, body: `<h2 class="title">${L(pc, 'Daily Progress Report', 'দৈনিক অগ্রগতি প্রতিবেদন')}<small>${esc(d.code)} · ${esc(dt(pc, d.date))}</small></h2>${kv([[L(pc, 'Project', 'প্রকল্প'), esc(lb.project_id ?? '')], [L(pc, 'Building', 'ভবন'), esc(lb.building_id ?? '')], [L(pc, 'Weather', 'আবহাওয়া'), `${ev(pc, d.weather)} ${d.temperature ? d.temperature + '°C' : ''}`], [L(pc, 'Manpower', 'জনবল'), `${L(pc, 'Skilled', 'দক্ষ')} ${bnNum(pc, d.skilled ?? 0)} · ${L(pc, 'Unskilled', 'অদক্ষ')} ${bnNum(pc, d.unskilled ?? 0)} · ${L(pc, 'Staff', 'স্টাফ')} ${bnNum(pc, d.staff ?? 0)}`], [L(pc, 'Equipment', 'যন্ত্রপাতি'), esc(d.equipment ?? '')]])}
    <h3>${L(pc, 'Work done', 'সম্পাদিত কাজ')}</h3><p>${esc(d.work_done ?? '').replace(/\n/g, '<br>')}</p><h3>${L(pc, 'Materials received', 'প্রাপ্ত মালামাল')}</h3><p>${esc(d.materials_received ?? '').replace(/\n/g, '<br>')}</p><h3>${L(pc, 'Issues', 'সমস্যা')}</h3><p>${esc(d.issues ?? '').replace(/\n/g, '<br>')}</p><h3>${L(pc, 'Plan for tomorrow', 'আগামীকালের পরিকল্পনা')}</h3><p>${esc(d.next_day_plan ?? '').replace(/\n/g, '<br>')}</p>
    ${imgs.length ? `<h3>${L(pc, 'Photos', 'ছবি')}</h3><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">${imgs.join('')}</div>` : ''}${signatures(pc, [L(pc, 'Prepared by', 'প্রস্তুতকারী') + ': ' + (d.prepared_by ?? ''), L(pc, 'Project manager', 'প্রকল্প ব্যবস্থাপক')])}` }
  },

  async landowner_statement(pc, id) {
    const a = await mustFind(pc.q, pc.ctx, 'landowner_agreements', id)
    const lb = await labelsFor(pc, 'landowner_agreements', a)
    const pays = (await findWhere(pc.q, pc.ctx, 'landowner_payments', { agreement_id: id }, { field: 'date' })).filter((p) => p.status === 'posted')
    const units = await findWhere(pc.q, pc.ctx, 'units', { landowner_agreement_id: id })
    return { title: `Landowner statement ${a.code}`, body: `<h2 class="title">${L(pc, 'Landowner Statement', 'জমির মালিকের স্টেটমেন্ট')}<small>${esc(a.code)}</small></h2>${kv([[L(pc, 'Landowner', 'জমির মালিক'), esc(lb.landowner_id ?? '')], [L(pc, 'Project', 'প্রকল্প'), esc(lb.project_id ?? '')], [L(pc, 'Share ratio', 'অংশের অনুপাত'), `${L(pc, 'Developer', 'ডেভেলপার')} ${bnNum(pc, a.developer_share_pct)}% : ${L(pc, 'Landowner', 'জমির মালিক')} ${bnNum(pc, a.landowner_share_pct)}%`], [L(pc, 'Flats agreed', 'চুক্তিকৃত ফ্ল্যাট'), bnNum(pc, a.flats_count ?? 0)]])}
    <h3>${L(pc, 'Allocated units', 'বরাদ্দকৃত ইউনিট')}</h3>${grid([{ label: L(pc, 'Unit', 'ইউনিট') }, { label: L(pc, 'Floor', 'তলা'), cls: 'r' }, { label: L(pc, 'Size (sft)', 'আয়তন'), cls: 'r' }], units.map((u) => [esc(u.code), bnNum(pc, u.floor), num(pc, u.size_sft, 0)]))}
    <h3>${L(pc, 'Payments', 'পেমেন্ট')}</h3>${grid([{ label: L(pc, 'Date', 'তারিখ') }, { label: L(pc, 'No.', 'নং') }, { label: L(pc, 'Type', 'ধরন') }, { label: L(pc, 'Amount', 'পরিমাণ'), cls: 'r tnum' }], pays.map((p) => [esc(dt(pc, p.date)), esc(p.code), ev(pc, p.kind), money(pc, p.amount)]), ['', '', L(pc, 'Total', 'মোট'), money(pc, pays.reduce((s, p) => s + Number(p.amount), 0))])}` }
  },

  async project_summary(pc, id) {
    const p = await mustFind(pc.q, pc.ctx, 'projects', id)
    const units = await findWhere(pc.q, pc.ctx, 'units', { project_id: id })
    const st: Record<string, number> = {}
    for (const u of units) st[u.status] = (st[u.status] ?? 0) + 1
    const ms = await findWhere(pc.q, pc.ctx, 'milestones', { project_id: id }, { field: 'sequence' })
    return { title: `Project ${p.name}`, body: `<h2 class="title">${esc(p.name)}<small>${esc(p.code ?? '')} · ${ev(pc, p.status)}</small></h2>${kv([[L(pc, 'Location', 'অবস্থান'), esc(p.address ?? '')], [L(pc, 'Land', 'জমি'), `${num(pc, p.land_area_katha, 2)} ${L(pc, 'katha', 'কাঠা')}`], [L(pc, 'Floors', 'তলা'), `${bnNum(pc, p.total_floors ?? '')} + ${bnNum(pc, p.basements ?? 0)} ${L(pc, 'basement', 'বেসমেন্ট')}`], [L(pc, 'Handover', 'হস্তান্তর'), esc(dt(pc, p.handover_date))], [L(pc, 'Progress', 'অগ্রগতি'), `${num(pc, p.progress_pct, 1)}%`]])}
    <h3>${L(pc, 'Units', 'ইউনিট')}</h3>${grid([{ label: L(pc, 'Status', 'অবস্থা') }, { label: L(pc, 'Count', 'সংখ্যা'), cls: 'r' }], Object.entries(st).map(([k, v]) => [ev(pc, k), bnNum(pc, v)]))}
    <h3>${L(pc, 'Milestones', 'মাইলস্টোন')}</h3>${grid([{ label: '#' }, { label: L(pc, 'Milestone', 'মাইলস্টোন') }, { label: L(pc, 'Planned', 'পরিকল্পিত') }, { label: L(pc, 'Actual', 'প্রকৃত') }, { label: '%', cls: 'r' }], ms.map((m) => [bnNum(pc, m.sequence ?? ''), esc(m.name), esc(dt(pc, m.planned_end)), esc(dt(pc, m.actual_end)), num(pc, m.progress_pct, 0)]))}` }
  },

  async vendor_ledger(pc, id) {
    return { title: 'Vendor ledger', body: reportBody(pc, await runReport(pc.ctx, 'party_ledger', { party_type: 'vendor', party_id: id, from: '2000-01-01', to: todayISO() })) }
  },
  async contractor_ledger(pc, id) {
    return { title: 'Contractor ledger', body: reportBody(pc, await runReport(pc.ctx, 'party_ledger', { party_type: 'contractor', party_id: id, from: '2000-01-01', to: todayISO() })) }
  },
  async account_ledger(pc, id) {
    return { title: 'Ledger', body: reportBody(pc, await runReport(pc.ctx, 'general_ledger', { account_id: id, from: todayISO().slice(0, 4) + '-01-01', to: todayISO() })) }
  },
  async bank_book(pc, id) {
    return { title: 'Bank book', body: reportBody(pc, await runReport(pc.ctx, 'bank_book', { bank_account_id: id, from: todayISO().slice(0, 4) + '-01-01', to: todayISO() })) }
  }
}

async function voucherDoc(pc: PrintCtx, v: { code: string; date: string; title: string; payee: string; amount: number; method?: string; ref?: string; narration?: string; voucherId?: string; status?: string }) {
  let lines: Row[] = []
  let lbl: Record<string, Record<string, string>> = {}
  if (v.voucherId) {
    lines = await findWhere(pc.q, pc.ctx, 'voucher_lines', { voucher_id: v.voucherId })
    lbl = await refLabels(pc.q, pc.ctx, getEntity('voucher_lines'), lines)
  }
  const dr = lines.reduce((s, l) => s + Number(l.debit || 0), 0)
  const cr = lines.reduce((s, l) => s + Number(l.credit || 0), 0)
  return {
    title: `${v.title} ${v.code}`,
    body: `<h2 class="title">${esc(v.title)}<small>${esc(v.code)} · ${esc(dt(pc, v.date))}</small></h2>${v.status && !['posted', 'approved'].includes(v.status) ? `<p class="c"><span class="stamp void">${ev(pc, v.status).toUpperCase()}</span></p>` : ''}
    ${kv([...(v.payee ? [[L(pc, 'Paid to', 'প্রাপক'), `<b>${esc(v.payee)}</b>`] as [string, string]] : []), [L(pc, 'Amount', 'পরিমাণ'), `<b>${money(pc, v.amount)}</b>`], [L(pc, 'In words', 'কথায়'), esc(words(pc, v.amount))], ...(v.method ? [[L(pc, 'Mode', 'পদ্ধতি'), `${ev(pc, v.method)} ${esc(v.ref ?? '')}`] as [string, string]] : []), [L(pc, 'Narration', 'বিবরণ'), esc(v.narration ?? '')]])}
    ${lines.length ? grid([{ label: L(pc, 'Account', 'হিসাব') }, { label: L(pc, 'Party / memo', 'পক্ষ / মেমো') }, { label: L(pc, 'Debit', 'ডেবিট'), cls: 'r tnum' }, { label: L(pc, 'Credit', 'ক্রেডিট'), cls: 'r tnum' }], lines.map((l) => [esc(lbl[l.id]?.account_id ?? ''), esc([lbl[l.id]?.party_id, l.memo].filter(Boolean).join(' · ')), l.debit ? money(pc, l.debit, false) : '', l.credit ? money(pc, l.credit, false) : '']), [L(pc, 'Total', 'মোট'), '', money(pc, dr, false), money(pc, cr, false)]) : ''}
    ${signatures(pc, [L(pc, 'Prepared by', 'প্রস্তুতকারী'), L(pc, 'Checked by', 'যাচাইকারী'), L(pc, 'Approved by', 'অনুমোদনকারী'), L(pc, 'Received by', 'গ্রহীতা')])}`
  }
}

export function reportBody(pc: PrintCtx, r: ReportResult): string {
  const fmt = (c: ReportResult['columns'][number], v: unknown): string => {
    if (v === null || v === undefined || v === '') return ''
    switch (c.type) {
      case 'money':
        return formatMoney(Number(v), { symbol: false, parens: true })
      case 'number':
        return formatNumber(Number(v), 2)
      case 'int':
        return formatNumber(Number(v), 0)
      case 'percent':
        return formatNumber(Number(v), 1) + '%'
      case 'date':
        return formatDate(String(v))
      default:
        return esc(/^[a-z][a-z0-9_]*$/.test(String(v)) ? enumLabel(String(v), pc.lang) : String(v))
    }
  }
  const right = (c: ReportResult['columns'][number]) => ['money', 'number', 'int', 'percent'].includes(c.type ?? '')
  const head = `<tr>${r.columns.map((c) => `<th class="${right(c) ? 'r' : ''}">${esc(c.label)}</th>`).join('')}</tr>`
  const body = r.rows.map((row) => `<tr class="${row._group ? 'group' : ''}">${r.columns.map((c) => `<td class="${right(c) ? 'r tnum' : ''}">${fmt(c, row[c.key])}</td>`).join('')}</tr>`).join('')
  const foot = r.totals ? `<tfoot><tr>${r.columns.map((c, i) => `<td class="b ${right(c) ? 'r tnum' : ''}">${i === 0 ? 'Total' : r.totals![c.key] !== undefined ? fmt(c, r.totals![c.key]) : ''}</td>`).join('')}</tr></tfoot>` : ''
  return `<h2 class="title">${esc(r.title)}${r.subtitle ? `<small>${esc(r.subtitle)}</small>` : ''}</h2><table class="grid"><thead>${head}</thead><tbody>${body}</tbody>${foot}</table>`
}

/** Fallback printout for any record: every visible field plus line tables. */
async function genericRecord(pc: PrintCtx, entity: string, id: string): Promise<{ title: string; body: string }> {
  const e = getEntity(entity)
  const row = stripSensitive(pc.ctx, e, await mustFind(pc.q, pc.ctx, entity, id))
  const lbl = await labelsFor(pc, entity, row)
  const lang = pc.lang
  const fmtv = (f: any, v: unknown, l: Record<string, string>) => {
    if (v === null || v === undefined || v === '') return ''
    if (f.type === 'ref') return esc(l[f.name] ?? '')
    if (f.type === 'money') return money(pc, v)
    if (f.type === 'date') return esc(dt(pc, v))
    if (f.type === 'bool') return v ? '✓' : '—'
    if (f.type === 'enum') return ev(pc, String(v))
    if (f.type === 'number' || f.type === 'percent') return num(pc, v)
    if (f.type === 'image') return `<img src="${esc(v)}" style="max-height:80px">`
    return esc(v).replace(/\n/g, '<br>')
  }
  const fields = storedFields(e).filter((f) => !f.hidden && f.type !== 'json')
  let body = `<h2 class="title">${esc(e.label[lang === 'bn' ? 1 : 0])}<small>${esc(row.code ?? row[e.titleField] ?? '')}</small></h2>${kv(fields.map((f) => [f.label[lang === 'bn' ? 1 : 0], fmtv(f, row[f.name], lbl)] as [string, string]).filter(([, v]) => v !== ''))}`
  for (const lf of e.fields.filter((f) => f.type === 'lines')) {
    const ce = ENTITY_MAP[lf.lines!]
    const lines = await findWhere(pc.q, pc.ctx, ce.name, { [lf.parentKey!]: id })
    const ll = await refLabels(pc.q, pc.ctx, ce, lines)
    const cols = storedFields(ce).filter((f) => f.list && !f.hidden)
    body += `<h3>${esc(lf.label[lang === 'bn' ? 1 : 0])}</h3>${grid(cols.map((c) => ({ label: c.label[lang === 'bn' ? 1 : 0], cls: ['money', 'number', 'int', 'percent'].includes(c.type) ? 'r tnum' : '' })), lines.map((l) => cols.map((c) => fmtv(c, l[c.name], ll[l.id] ?? {}))))}`
  }
  return { title: `${e.label[0]} ${row.code ?? ''}`, body: body + signatures(pc) }
}

function fillPlaceholders(html: string, data: Row): string {
  return html.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => {
    const v = k.split('.').reduce<any>((o, p) => (o ? o[p] : undefined), data)
    return esc(v ?? '')
  })
}

async function placeholderData(pc: PrintCtx, entity: string | undefined, id: string | undefined): Promise<Row> {
  const data: Row = { company: pc.company, today: formatDate(todayISO(), { style: 'long', bn: pc.lang === 'bn' }) }
  if (entity && id) {
    const row = await findById(pc.q, pc.ctx, entity, id)
    if (row) {
      const lbl = await labelsFor(pc, entity, row)
      data.record = { ...row, ...Object.fromEntries(Object.entries(lbl).map(([k, v]) => [`${k}_label`, v])) }
      for (const k of ['amount', 'net_price', 'total', 'net_payable', 'payable']) {
        if (row[k] !== undefined && row[k] !== null) {
          data.record[`${k}_text`] = formatMoney(Number(row[k]))
          data.record[`${k}_words_en`] = amountInWordsEn(Number(row[k]))
          data.record[`${k}_words_bn`] = amountInWordsBn(Number(row[k]))
        }
      }
      if (row.customer_id) data.customer = await findById(pc.q, pc.ctx, 'customers', row.customer_id)
      if (row.unit_id) data.unit = await findById(pc.q, pc.ctx, 'units', row.unit_id)
      if (row.project_id) data.project = await findById(pc.q, pc.ctx, 'projects', row.project_id)
    }
  }
  return data
}

export async function renderPrint(q: Q, ctx: Ctx, p: { template: string; entity?: string; id?: string; params?: Row; lang?: Lang }): Promise<{ html: string; title: string; landscape?: boolean }> {
  const company = ((await q.selectFrom('companies').selectAll().where('id', '=', ctx.companyId).executeTakeFirst()) as Company | undefined) ?? { name: 'Company' }
  const settings = await getSettings(q, ctx, ['print.showLogo', 'print.footer', 'print.signatories', 'format.bnDigits', 'format.banglaCalendar'])
  const pc: PrintCtx = { q, ctx, lang: p.lang ?? 'en', company, settings }
  // user-defined template override
  const custom = (await q.selectFrom('print_templates').selectAll().where('company_id', '=', ctx.companyId).where('deleted_at', 'is', null).where('template_key', '=', p.template).where('language', '=', pc.lang).where('is_active', '=', 1).executeTakeFirst()) as Row | undefined
  if (custom?.body && String(custom.body).trim()) {
    const data = await placeholderData(pc, p.entity, p.id)
    return { html: wrap(pc, custom.name, fillPlaceholders(custom.body, data)), title: custom.name }
  }
  if (p.template === 'report') {
    const r = await runReport(ctx, String(p.params?.reportId), p.params?.reportParams ?? {})
    return { html: wrap(pc, r.title, reportBody(pc, r), { landscape: r.columns.length > 7 }), title: r.title, landscape: r.columns.length > 7 }
  }
  if (p.template === 'grid' && p.params?.result) {
    const r = p.params.result as ReportResult
    return { html: wrap(pc, r.title, reportBody(pc, r), { landscape: r.columns.length > 7 }), title: r.title, landscape: r.columns.length > 7 }
  }
  const fn = T[p.template]
  if (fn) {
    if (!p.id) throw E.validation('No record selected to print.')
    const r = await fn(pc, p.id, { ...(p.params ?? {}), entity: p.entity })
    return { html: wrap(pc, r.title, r.body, { landscape: r.landscape }), title: r.title, landscape: r.landscape }
  }
  if (p.entity && p.id) {
    const r = await genericRecord(pc, p.entity, p.id)
    return { html: wrap(pc, r.title, r.body), title: r.title }
  }
  throw E.notFound('Print template')
}

export const TEMPLATE_KEYS = Object.keys(T)
