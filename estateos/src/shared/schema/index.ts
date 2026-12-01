import type { EntityDef, FieldDef, L, ModuleId } from './types'
import { adminEntities } from './admin'
import { projectEntities } from './project'
import { salesEntities } from './sales'
import { procurementEntities } from './procurement'
import { constructionEntities } from './construction'
import { accountsEntities } from './accounts'

export * from './types'

export const ENTITIES: EntityDef[] = [
  ...adminEntities,
  ...projectEntities,
  ...salesEntities,
  ...procurementEntities,
  ...constructionEntities,
  ...accountsEntities
]

export const ENTITY_MAP: Record<string, EntityDef> = Object.fromEntries(ENTITIES.map((e) => [e.name, e]))

export function getEntity(name: string): EntityDef {
  const e = ENTITY_MAP[name]
  if (!e) throw new Error(`Unknown entity: ${name}`)
  return e
}

export function isEntity(name: string): boolean {
  return !!ENTITY_MAP[name]
}

/** Columns stored in the table (excludes 'lines' virtual fields). */
export function storedFields(e: EntityDef): FieldDef[] {
  return e.fields.filter((f) => f.type !== 'lines')
}

export function lineFields(e: EntityDef): FieldDef[] {
  return e.fields.filter((f) => f.type === 'lines')
}

export function field(e: EntityDef, name: string): FieldDef | undefined {
  return e.fields.find((f) => f.name === name)
}

export const MODULES: { id: ModuleId; label: L; icon: string }[] = [
  { id: 'project', label: ['Projects', 'প্রকল্প'], icon: 'BuildingMultiple' },
  { id: 'land', label: ['Land & landowners', 'জমি ও জমির মালিক'], icon: 'Map' },
  { id: 'crm', label: ['CRM', 'সিআরএম'], icon: 'PeopleCommunity' },
  { id: 'sales', label: ['Sales', 'বিক্রয়'], icon: 'Tag' },
  { id: 'procurement', label: ['Procurement', 'ক্রয়'], icon: 'Cart' },
  { id: 'inventory', label: ['Inventory', 'ইনভেন্টরি'], icon: 'Box' },
  { id: 'construction', label: ['Construction', 'নির্মাণ'], icon: 'HatGraduation' },
  { id: 'site', label: ['Site', 'সাইট'], icon: 'WrenchScrewdriver' },
  { id: 'accounts', label: ['Accounts', 'হিসাব'], icon: 'Calculator' },
  { id: 'hr', label: ['HR & payroll', 'এইচআর ও বেতন'], icon: 'PeopleTeam' },
  { id: 'admin', label: ['Administration', 'প্রশাসন'], icon: 'Settings' }
]

export const PERM_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'print', 'export'] as const

/** Bangla labels for enum values; English is derived from the value. */
const BN: Record<string, string> = {
  // generic statuses
  draft: 'খসড়া', pending: 'অপেক্ষমাণ', pending_approval: 'অনুমোদনের অপেক্ষায়', approved: 'অনুমোদিত', rejected: 'প্রত্যাখ্যাত',
  posted: 'পোস্টেড', cancelled: 'বাতিল', reversed: 'রিভার্সড', active: 'সক্রিয়', closed: 'বন্ধ', completed: 'সম্পন্ন',
  open: 'খোলা', in_progress: 'চলমান', resolved: 'সমাধানকৃত', paid: 'পরিশোধিত', partially_paid: 'আংশিক পরিশোধিত', partial: 'আংশিক',
  due: 'প্রদেয়', waived: 'মওকুফ', overdue: 'মেয়াদোত্তীর্ণ', planning: 'পরিকল্পনা', approval: 'অনুমোদন পর্যায়', under_construction: 'নির্মাণাধীন',
  handed_over: 'হস্তান্তরিত', on_hold: 'স্থগিত', planned: 'পরিকল্পিত', available: 'খালি', hold: 'হোল্ড', booked: 'বুকড', sold: 'বিক্রিত',
  landowner: 'জমির মালিক', blocked: 'ব্লকড', refunded: 'ফেরতকৃত', transferred_out: 'স্থানান্তরিত', received: 'প্রাপ্ত', issued: 'ইস্যুকৃত',
  partially_received: 'আংশিক প্রাপ্ত', processed: 'প্রক্রিয়াকৃত', bounced: 'ডিসঅনার', in_hand: 'হাতে', deposited: 'জমা', cleared: 'ক্লিয়ার',
  returned: 'ফেরত', certified: 'প্রত্যয়িত', not_started: 'শুরু হয়নি', delayed: 'বিলম্বিত', applied: 'আবেদিত', in_review: 'পর্যালোচনায়', expired: 'মেয়াদোত্তীর্ণ',
  signed: 'স্বাক্ষরিত', terminated: 'বাতিলকৃত', evaluated: 'মূল্যায়িত', ordered: 'অর্ডারকৃত', resigned: 'পদত্যাগ', disposed: 'নিষ্পত্তি',
  maintenance: 'রক্ষণাবেক্ষণ', idle: 'অলস', investigating: 'তদন্তাধীন', pass: 'উত্তীর্ণ', fail: 'অনুত্তীর্ণ', conditional: 'শর্তসাপেক্ষ',
  matched: 'মিলেছে', unmatched: 'মেলেনি', ignored: 'উপেক্ষিত', pending_milestone: 'মাইলস্টোনের অপেক্ষায়', snags_pending: 'ত্রুটি বাকি', ready: 'প্রস্তুত',
  under_review: 'পর্যালোচনাধীন', acquired: 'অধিগ্রহণকৃত', disputed: 'বিরোধপূর্ণ', released: 'মুক্ত', documents_ready: 'কাগজ প্রস্তুত', scheduled: 'নির্ধারিত',
  registered: 'রেজিস্টার্ড', mutation_done: 'নামজারি সম্পন্ন',
  // payment
  cash: 'নগদ', cheque: 'চেক', bank_transfer: 'ব্যাংক ট্রান্সফার', bkash: 'বিকাশ', nagad: 'নগদ (মোবাইল)', rocket: 'রকেট', card: 'কার্ড', pay_order: 'পে-অর্ডার',
  // unit/project types
  residential: 'আবাসিক', commercial: 'বাণিজ্যিক', mixed_use: 'মিশ্র', land_project: 'ভূমি প্রকল্প', flat: 'ফ্ল্যাট', duplex: 'ডুপ্লেক্স', penthouse: 'পেন্টহাউস',
  shop: 'দোকান', office: 'অফিস', parking: 'পার্কিং', storage: 'স্টোরেজ',
  north: 'উত্তর', south: 'দক্ষিণ', east: 'পূর্ব', west: 'পশ্চিম', north_east: 'উত্তর-পূর্ব', north_west: 'উত্তর-পশ্চিম', south_east: 'দক্ষিণ-পূর্ব', south_west: 'দক্ষিণ-পশ্চিম',
  road: 'রাস্তা', lake: 'লেক', park: 'পার্ক', garden: 'বাগান', city: 'শহর', river: 'নদী', none: 'নেই',
  // leads
  new: 'নতুন', contacted: 'যোগাযোগকৃত', site_visit: 'সাইট ভিজিট', negotiation: 'আলোচনা', lost: 'হারানো', walk_in: 'সরাসরি আগমন', facebook: 'ফেসবুক',
  website: 'ওয়েবসাইট', referral: 'রেফারেল', billboard: 'বিলবোর্ড', newspaper: 'পত্রিকা', agent: 'এজেন্ট', real_estate_fair: 'আবাসন মেলা', phone_call: 'ফোন কল',
  other: 'অন্যান্য', call: 'কল', office_meeting: 'অফিস মিটিং', whatsapp: 'হোয়াটসঅ্যাপ', sms: 'এসএমএস', email: 'ইমেইল', note: 'নোট',
  interested: 'আগ্রহী', not_interested: 'আগ্রহী নয়', call_back: 'পুনরায় কল', no_answer: 'উত্তর নেই', visit_scheduled: 'ভিজিট নির্ধারিত', negotiating: 'আলোচনা চলছে',
  // installments
  booking_money: 'বুকিং মানি', down_payment: 'ডাউন পেমেন্ট', installment: 'কিস্তি', milestone: 'মাইলস্টোন', balloon: 'হস্তান্তরকালীন', special: 'বিশেষ',
  utility: 'ইউটিলিটি', registration: 'রেজিস্ট্রেশন', late_fee: 'বিলম্ব ফি', transfer_fee: 'ট্রান্সফার ফি', advance: 'অগ্রিম', full_payment: 'এককালীন', custom: 'কাস্টম',
  monthly: 'মাসিক', quarterly: 'ত্রৈমাসিক', half_yearly: 'ষাণ্মাসিক', yearly: 'বার্ষিক',
  buyer: 'ক্রেতা', developer: 'ডেভেলপার', shared: 'যৌথ',
  // accounts
  asset: 'সম্পদ', liability: 'দায়', equity: 'মালিকানা স্বত্ব', income: 'আয়', expense: 'ব্যয়', receipt: 'প্রাপ্তি', payment: 'প্রদান', journal: 'জার্নাল',
  contra: 'কন্ট্রা', debit_note: 'ডেবিট নোট', credit_note: 'ক্রেডিট নোট', sales: 'বিক্রয়', purchase: 'ক্রয়', opening: 'প্রারম্ভিক',
  customer: 'গ্রাহক', vendor: 'সরবরাহকারী', contractor: 'ঠিকাদার', employee: 'কর্মচারী', worker: 'শ্রমিক',
  current: 'চলতি', savings: 'সঞ্চয়ী', snd: 'এসএনডি', fdr: 'এফডিআর', mfs: 'মোবাইল ব্যাংকিং', cheque_in_hand: 'হাতে চেক',
  vat: 'ভ্যাট', vds: 'উৎসে ভ্যাট', ait: 'উৎসে আয়কর', tds: 'টিডিএস', sd: 'সম্পূরক শুল্ক',
  // site
  sunny: 'রৌদ্রোজ্জ্বল', cloudy: 'মেঘলা', rainy: 'বৃষ্টি', storm: 'ঝড়', hot: 'গরম', foggy: 'কুয়াশা',
  low: 'নিম্ন', medium: 'মাঝারি', high: 'উচ্চ', critical: 'জরুরি', present: 'উপস্থিত', absent: 'অনুপস্থিত', half_day: 'অর্ধদিবস', leave: 'ছুটি',
  late: 'বিলম্ব', holiday: 'ছুটির দিন', weekend: 'সাপ্তাহিক ছুটি', casual: 'নৈমিত্তিক', sick: 'অসুস্থতা', earned: 'অর্জিত', maternity: 'মাতৃত্বকালীন', unpaid: 'বিনা বেতন',
  owned: 'নিজস্ব', rented: 'ভাড়া', usage: 'ব্যবহার', fuel: 'জ্বালানি', breakdown: 'বিকল', rent: 'ভাড়া',
  male: 'পুরুষ', female: 'মহিলা', resident: 'বাংলাদেশে বসবাসকারী', nrb: 'প্রবাসী',
  material: 'মালামাল', service: 'সেবা', equipment: 'যন্ত্রপাতি', consultant: 'পরামর্শক',
  civil: 'সিভিল', electrical: 'ইলেকট্রিক্যাল', plumbing: 'প্লাম্বিং', finishing: 'ফিনিশিং', tiles: 'টাইলস', paint: 'রং',
  foundation: 'ফাউন্ডেশন', structure: 'কাঠামো', brickwork: 'ইটের কাজ', plaster: 'প্লাস্টার', doors_windows: 'দরজা-জানালা',
  wastage: 'অপচয়', damage: 'ক্ষতি', theft: 'চুরি', count_difference: 'গণনার পার্থক্য', correction: 'সংশোধন', site_return: 'সাইট ফেরত',
  signing_money: 'সাইনিং মানি', security_deposit: 'জামানত', cash_share: 'নগদ অংশ', adjustment: 'সমন্বয়',
  bill: 'বিল', retention_release: 'রিটেনশন ফেরত', disbursement: 'বিতরণ', principal_repayment: 'আসল পরিশোধ', interest: 'সুদ', charge: 'চার্জ',
  straight_line: 'সরলরৈখিক', reducing_balance: 'ক্রমহ্রাসমান', set_rate: 'নতুন দর', increase_amount: 'পরিমাণ বৃদ্ধি', increase_percent: 'শতাংশ বৃদ্ধি',
  all: 'সকল', en: 'English', bn: 'বাংলা',
  rajuk: 'রাজউক', cda: 'সিডিএ', kda: 'কেডিএ', rda: 'আরডিএ', city_corporation: 'সিটি কর্পোরেশন', pourashava: 'পৌরসভা', fire_service: 'ফায়ার সার্ভিস',
  doe: 'পরিবেশ অধিদপ্তর', wasa: 'ওয়াসা', desco_dpdc: 'ডেসকো/ডিপিডিসি', titas: 'তিতাস', caab: 'বেবিচক',
  katha: 'কাঠা', decimal: 'ডেসিমেল', shatak: 'শতাংশ', bigha: 'বিঘা', acre: 'একর', sft: 'বর্গফুট', sqm: 'বর্গমিটার', ojutangsho: 'অযুতাংশ'
}

const EN_OVERRIDE: Record<string, string> = {
  bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', rajuk: 'RAJUK', cda: 'CDA', kda: 'KDA', rda: 'RDA', doe: 'Dept. of Environment',
  wasa: 'WASA', desco_dpdc: 'DESCO / DPDC', titas: 'Titas Gas', caab: 'CAAB', vat: 'VAT', vds: 'VDS', ait: 'AIT', tds: 'TDS', sd: 'SD',
  snd: 'SND', fdr: 'FDR', mfs: 'Mobile wallet (MFS)', nrb: 'Non-resident (NRB)', rcc: 'RCC', pwd: 'PWD', lged: 'LGED', en: 'English', bn: 'বাংলা',
  sft: 'sft', sqm: 'sqm', cft: 'cft', cum: 'cum', rft: 'rft', kg: 'kg', nos: 'nos', pcs: 'pcs', fdr_: 'FDR', 'A+': 'A+'
}

export function enumLabel(value: string | null | undefined, lang: 'en' | 'bn' = 'en'): string {
  if (value === null || value === undefined || value === '') return ''
  if (lang === 'bn' && BN[value]) return BN[value]
  if (EN_OVERRIDE[value]) return EN_OVERRIDE[value]
  const s = value.replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function label(l: L, lang: 'en' | 'bn'): string {
  return lang === 'bn' ? l[1] || l[0] : l[0]
}
