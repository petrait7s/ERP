/**
 * Demo company data. Everything is created through the same services as real use, so the ledger, stock and
 * schedules are fully consistent. Rows are tagged device_id='demo' and can be removed with one click.
 */
import { addDays, addMonths, todayISO } from '@shared/bd'
import type { Row } from '@shared/ipc'
import { db } from '../db/manager'
import { tableCopyOrder } from '../db/migrations'
import { systemCtx, type Ctx } from '../core/context'
import { saveEntityInTx, runHookAction } from '../core/entity-service'
import { findWhere, findOne, type Q } from '../core/repo'
import { getMeta, setMeta } from '../core/settings'
import { storeFile } from '../core/documents'
import { postVoucher } from '../modules/ledger'
import { runDepreciation } from '../modules/accounts'
import { scanAlerts } from '../core/notify'
import { log } from '../log'

let seed = 20251
function rnd(): number {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]
const between = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1))
const tk = (taka: number) => Math.round(taka * 100)

const FIRST_M = ['Md. Rafiqul', 'Abdul', 'Kamrul', 'Shahidul', 'Mahmudul', 'Tanvir', 'Rezaul', 'Aminul', 'Mizanur', 'Saiful', 'Habibur', 'Jahangir', 'Faruk', 'Nazmul', 'Ashraful', 'Mostafizur', 'Golam', 'Anisur', 'Shafiqul', 'Monirul', 'Arif', 'Imran', 'Sohel', 'Rashed', 'Zahid']
const FIRST_F = ['Nasrin', 'Farhana', 'Sharmin', 'Rokeya', 'Shirin', 'Taslima', 'Nusrat', 'Sabina', 'Ayesha', 'Fatema', 'Sultana', 'Jannatul', 'Mahmuda', 'Rumana', 'Tahmina']
const LAST = ['Islam', 'Hossain', 'Rahman', 'Ahmed', 'Chowdhury', 'Khan', 'Alam', 'Haque', 'Uddin', 'Mia', 'Sarker', 'Talukder', 'Bhuiyan', 'Mollah', 'Siddique', 'Karim', 'Akter', 'Begum']
const OCC = ['Business', 'Service (private)', 'Government service', 'Doctor', 'Engineer', 'Banker', 'Teacher', 'Expatriate (UAE)', 'Expatriate (UK)', 'Lawyer']
const AREAS = ['Dhanmondi, Dhaka', 'Mirpur DOHS, Dhaka', 'Uttara Sector 7, Dhaka', 'Mohammadpur, Dhaka', 'Banani, Dhaka', 'Agrabad, Chattogram', 'Khulshi, Chattogram', 'Sylhet Sadar', 'Narayanganj', 'Gazipur', 'Cumilla', 'Rajshahi']

function person(i: number) {
  const female = i % 4 === 0
  const name = `${female ? pick(FIRST_F) : pick(FIRST_M)} ${pick(LAST)}`
  const mobile = `+8801${pick(['3', '7', '8', '9', '6', '5'])}${String(between(10000000, 99999999))}`
  const nid = String(between(1000000000, 9999999999))
  return { name, mobile, nid, father_name: `${pick(FIRST_M)} ${pick(LAST)}`, female }
}

async function save(q: Q, ctx: Ctx, entity: string, data: Row, lines?: Record<string, Row[]>): Promise<Row> {
  return saveEntityInTx(q, ctx, { entity, data, lines })
}
async function act(q: Q, ctx: Ctx, entity: string, id: string, action: string, params: Row = {}) {
  return runHookAction(q, ctx, entity, id, action, params)
}

function svgPhoto(label: string, hue: number): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,72%)"/><stop offset="1" stop-color="hsl(${hue},30%,90%)"/></linearGradient></defs><rect width="800" height="500" fill="url(#g)"/><rect x="0" y="380" width="800" height="120" fill="hsl(30,25%,55%)"/>${Array.from({ length: 7 }, (_, f) => `<rect x="270" y="${360 - f * 45}" width="260" height="40" fill="hsl(0,0%,${60 + f * 4}%)" stroke="#555"/>${Array.from({ length: 5 }, (_, w) => `<rect x="${285 + w * 50}" y="${368 - f * 45}" width="28" height="22" fill="hsl(210,30%,${35 + (f % 2) * 10}%)"/>`).join('')}`).join('')}<line x1="560" y1="40" x2="560" y2="380" stroke="#e3a21a" stroke-width="10"/><line x1="560" y1="50" x2="740" y2="50" stroke="#e3a21a" stroke-width="8"/><line x1="720" y1="50" x2="720" y2="160" stroke="#333" stroke-width="2"/><text x="24" y="40" font-family="Segoe UI,Arial" font-size="26" fill="#1b1b1f">${label}</text><text x="24" y="470" font-family="Segoe UI,Arial" font-size="16" fill="#fff">Sample site photo (demo)</text></svg>`
  return Buffer.from(svg)
}

export async function demoLoaded(): Promise<boolean> {
  return !!(await getMeta('demo_loaded'))
}

export async function loadDemo(companyId: string): Promise<void> {
  if (await demoLoaded()) return
  const started = Date.now()
  seed = 20251
  const ctx = systemCtx(companyId, { demo: true })
  const today = todayISO()
  const q0 = db().db
  const photosToAttach: { dprId: string; label: string; hue: number }[] = []

  await q0.transaction().execute(async (q) => {
    // ---------------- banks & capital
    const dbbl = await save(q, ctx, 'bank_accounts', { name: 'DBBL Current A/C 1021', type: 'current', bank_name: 'Dutch-Bangla Bank', branch: 'Gulshan', account_no: '102.110.2215', is_active: true })
    const brac = await save(q, ctx, 'bank_accounts', { name: 'BRAC Bank SND 4410', type: 'snd', bank_name: 'BRAC Bank', branch: 'Banani', account_no: '1501204410001', is_active: true })
    const bkash = await save(q, ctx, 'bank_accounts', { name: 'bKash Merchant 01711-000000', type: 'mfs', bank_name: 'bKash', account_no: '01711000000', is_active: true })
    const cash = (await findWhere(q, ctx, 'bank_accounts', { type: 'cash' }))[0]
    const start = addMonths(today, -26)
    await postVoucher(q, ctx, { date: start, type: 'journal', narration: 'Share capital introduced by directors', lines: [{ account_id: dbbl.account_id, debit: tk(450000000) }, { account: 'capital', credit: tk(450000000) }] })
    await postVoucher(q, ctx, { date: start, type: 'contra', narration: 'Cash withdrawn for office', lines: [{ account_id: cash.account_id, debit: tk(2000000) }, { account_id: dbbl.account_id, credit: tk(2000000) }] })

    // ---------------- employees
    const depts = await findWhere(q, ctx, 'departments', {})
    const dept = (code: string) => depts.find((d) => d.code === code)?.id
    const staff: [string, string, string, number][] = [
      ['Engr. Mahbub Alam', 'Project Manager', 'ENG', 120000], ['Engr. Farzana Haque', 'Site Engineer', 'ENG', 65000], ['Engr. Sajjad Hossain', 'Site Engineer', 'ENG', 60000], ['Rubina Akter', 'Accounts Manager', 'ACC', 85000],
      ['Kazi Nurul Islam', 'Accountant', 'ACC', 45000], ['Tanzila Rahman', 'Sales Manager', 'SAL', 90000], ['Arif Chowdhury', 'Sales Executive', 'SAL', 40000], ['Mitu Sultana', 'Sales Executive', 'SAL', 38000],
      ['Md. Babul Mia', 'Store Keeper', 'PRC', 28000], ['Shahin Alam', 'Procurement Officer', 'PRC', 50000], ['Nadia Islam', 'HR & Admin Officer', 'HRA', 45000], ['Abdul Kader', 'Driver', 'HRA', 22000],
      ['Jasim Uddin', 'Site Supervisor', 'ENG', 35000], ['Rina Begum', 'Office Assistant', 'HRA', 18000], ['Golam Mostofa', 'Director (Operations)', 'MGT', 250000]
    ]
    const emps: Row[] = []
    for (const [n, d, dp, gross] of staff) {
      const basic = Math.round(gross * 0.5)
      emps.push(await save(q, ctx, 'employees', { name: n, designation: d, department_id: dept(dp), join_date: addMonths(today, -between(8, 40)), mobile: person(emps.length).mobile, basic: tk(basic), house_rent: tk(Math.round(gross * 0.3)), medical: tk(Math.round(gross * 0.1)), conveyance: tk(gross - basic - Math.round(gross * 0.3) - Math.round(gross * 0.1)), pf_pct: 5, tax_monthly: tk(gross > 60000 ? Math.round(gross * 0.04) : 0), status: 'active', gender: d.includes('Rina') ? 'female' : 'male' }))
    }

    // ---------------- projects, buildings, units
    const projDefs = [
      { code: 'GVR', name: 'Green Valley Residency', name_bn: 'গ্রিন ভ্যালি রেসিডেন্সি', type: 'residential', address: 'Plot 12, Road 7, Block D, Bashundhara R/A, Dhaka', district: 'Dhaka', upazila: 'Vatara', land: 20, floors: 12, buildings: [['A', 'Tower A'], ['B', 'Tower B']], upf: 4, rate: 9500, size: [1250, 1450, 1650, 1850], status: 'under_construction', months: -22, budget: 520000000, target: 900000000, progress: 0 },
      { code: 'LVT', name: 'Lake View Tower', name_bn: 'লেক ভিউ টাওয়ার', type: 'residential', address: 'Road 71, Gulshan-2, Dhaka', district: 'Dhaka', upazila: 'Gulshan', land: 12, floors: 18, buildings: [['T', 'Main Tower']], upf: 4, rate: 17500, size: [2100, 2400, 2650, 3000], status: 'under_construction', months: -18, budget: 780000000, target: 1500000000, progress: 0 },
      { code: 'RSC', name: 'Riverside Commercial Complex', name_bn: 'রিভারসাইড কমার্শিয়াল কমপ্লেক্স', type: 'commercial', address: 'Strand Road, Sadarghat, Chattogram', district: 'Chattogram', upazila: 'Kotwali', land: 16, floors: 10, buildings: [['C', 'Commercial Block']], upf: 5, rate: 14000, size: [450, 650, 900, 1200], status: 'under_construction', months: -14, budget: 410000000, target: 700000000, progress: 0 }
    ]
    const projects: Row[] = []
    const allUnits: Row[] = []
    const stores: Row[] = []
    const central = await save(q, ctx, 'stores', { name: 'Central Store (Tejgaon)', code: 'CS', keeper: 'Md. Babul Mia', is_main: true, is_active: true })
    for (const pd of projDefs) {
      const p = await save(q, ctx, 'projects', { code: pd.code, name: pd.name, name_bn: pd.name_bn, type: pd.type, status: pd.status, manager_id: emps[0].id, address: pd.address, district: pd.district, upazila: pd.upazila, land_area_katha: pd.land, total_floors: pd.floors, basements: pd.code === 'LVT' ? 2 : 1, far: 4.5, start_date: addMonths(today, pd.months), launch_date: addMonths(today, pd.months + 1), handover_date: addMonths(today, 18 + (pd.code === 'LVT' ? 10 : 0)), budget: tk(pd.budget), sales_target: tk(pd.target), description: `${pd.name} — ${pd.floors}-storied ${pd.type} project with ${pd.buildings.length} building(s).` })
      projects.push(p)
      stores.push(await save(q, ctx, 'stores', { name: `${pd.code} Site Store`, code: `${pd.code}-S`, project_id: p.id, keeper: 'Site keeper', is_active: true }))
      for (const [bc, bn] of pd.buildings) {
        const b = await save(q, ctx, 'buildings', { project_id: p.id, name: bn, code: bc, floors: pd.floors, basements: 1, units_per_floor: pd.upf, ground_floor: pd.type === 'commercial' ? 1 : 2, status: 'under_construction' })
        const firstFloor = pd.type === 'commercial' ? 1 : 2
        for (let fl = firstFloor; fl <= pd.floors; fl++) {
          for (let u = 0; u < pd.upf; u++) {
            const letter = String.fromCharCode(65 + u)
            const isShop = pd.type === 'commercial' && fl <= 3
            const size = pd.size[u % pd.size.length] + (fl % 3) * 10
            const floorPrem = Math.max(0, (fl - firstFloor) * (pd.rate > 15000 ? 150 : 80))
            allUnits.push(
              await save(q, ctx, 'units', {
                project_id: p.id,
                building_id: b.id,
                code: `${bc}-${fl}${letter}`,
                floor: fl,
                unit_no: `${fl}${letter}`,
                type: pd.type === 'commercial' ? (isShop ? 'shop' : 'office') : fl === pd.floors && u === 0 ? 'penthouse' : 'flat',
                status: 'available',
                size_sft: size,
                bedrooms: pd.type === 'commercial' ? 0 : size > 2000 ? 4 : 3,
                bathrooms: pd.type === 'commercial' ? 1 : size > 2000 ? 4 : 3,
                balconies: pd.type === 'commercial' ? 0 : 2,
                facing: pick(['south', 'north', 'east', 'west', 'south_east']),
                view: pick(['road', 'lake', 'park', 'city']),
                is_corner: u === 0 || u === pd.upf - 1,
                base_rate: tk(pd.rate),
                floor_premium: tk(floorPrem),
                view_premium: tk(u === 1 ? 200 : 0),
                corner_premium: tk(250),
                parking_charge: pd.type === 'commercial' ? 0 : tk(pd.rate > 15000 ? 1500000 : 800000),
                utility_charge: tk(pd.type === 'commercial' ? 150000 : 350000)
              })
            )
          }
        }
        // parking units
        for (let k = 1; k <= 6; k++) allUnits.push(await save(q, ctx, 'units', { project_id: p.id, building_id: b.id, code: `${bc}-P${k}`, floor: 0, type: 'parking', status: 'available', size_sft: 120, base_rate: tk(pd.rate > 15000 ? 12000 : 6000) }))
      }
    }

    // ---------------- landowners
    const loNames = ['Alhaj Abdur Rashid', 'Begum Saleha Khatun', 'Md. Nurul Amin & brothers']
    for (let i = 0; i < 3; i++) {
      const p = projects[i]
      const lo = await save(q, ctx, 'landowners', { name: loNames[i], father_name: `Late ${pick(FIRST_M)} ${pick(LAST)}`, nid: String(between(1000000000, 9999999999)), mobile: person(i + 300).mobile, address: projDefs[i].address, bank_account: 'Sonali Bank 0012345' })
      await save(q, ctx, 'land_parcels', { project_id: p.id, mouza: pick(['Vatara', 'Gulshan', 'Patenga', 'Baridhara']), district: projDefs[i].district, upazila: projDefs[i].upazila, dag_no: String(between(1000, 9999)), cs_dag: String(between(100, 999)), khatian_no: String(between(100, 999)), area_value: projDefs[i].land, area_unit: 'katha', land_type: 'residential', deed_no: String(between(1000, 9999)), deed_date: addMonths(today, -36), status: 'acquired' })
      const ag = await save(q, ctx, 'landowner_agreements', { project_id: p.id, landowner_id: lo.id, agreement_date: addMonths(today, -30), land_area_katha: projDefs[i].land, developer_share_pct: 60, flats_count: i === 2 ? 0 : 6, cash_amount: tk(i === 2 ? 30000000 : 0), signing_money: tk(15000000 + i * 5000000), security_deposit: tk(5000000), monthly_rent: tk(150000), handover_months: 36, status: 'signed', terms: 'Developer 60% / Landowner 40%. Landowner flats on alternate floors. Signing money adjustable against cash share.' })
      for (const [kind, amt, m] of [['signing_money', 15000000 + i * 5000000, -29], ['security_deposit', 5000000, -28], ['rent', 900000, -6], ['rent', 900000, -1]] as [string, number, number][]) {
        const pay = await save(q, ctx, 'landowner_payments', { date: addMonths(today, m), agreement_id: ag.id, kind, amount: tk(amt), method: 'bank_transfer', bank_account_id: dbbl.id, reference: 'BEFTN' })
        await act(q, ctx, 'landowner_payments', pay.id, 'post')
      }
      // landowner allocation: every 3rd floor unit A/B
      if (i < 2) {
        const lu = allUnits.filter((u) => u.project_id === p.id && u.type !== 'parking' && Number(u.floor) % 3 === 0 && /[AB]$/.test(u.code)).slice(0, 6)
        for (const u of lu) {
          await q.updateTable('units').set({ status: 'landowner', landowner_agreement_id: ag.id }).where('id', '=', u.id).execute()
          u.status = 'landowner'
        }
      }
    }

    // ---------------- permits
    for (const p of projects) {
      const permits: [string, string, string, number, number][] = [
        ['rajuk', 'Land use clearance', 'approved', -26, 60], ['rajuk', 'Building plan approval (BC)', 'approved', -24, 36], ['fire_service', 'Fire safety plan NOC', 'approved', -23, 1], ['doe', 'Environmental clearance', 'approved', -22, 12], ['desco_dpdc', 'Temporary electricity connection', 'approved', -20, 2], ['wasa', 'Water & sewerage connection', 'in_review', -2, 0], ['caab', 'Height clearance', 'approved', -25, 0]
      ]
      for (const [auth, type, st, m, validYears] of permits) {
        const appr = st === 'approved' ? addMonths(today, m + 2) : null
        await save(q, ctx, 'permits', { project_id: p.id, authority: auth, permit_type: type, ref_no: `${auth.toUpperCase().slice(0, 4)}/${between(1000, 9999)}/${new Date().getFullYear() - 2}`, application_date: addMonths(today, m), approval_date: appr, expiry_date: appr && validYears ? addMonths(appr, validYears * 12 - (type.includes('Fire') ? 20 : 0)) : null, fee: tk(between(20, 400) * 1000), status: st, checklist_text: '[x] Application form\n[x] Land documents\n[x] Architectural drawings\n[ ] Final inspection' })
      }
    }

    // ---------------- milestones (drive milestone-linked demands)
    const msDefs: [string, number][] = [['Piling & foundation', 15], ['Basement & ground floor casting', 10], ['Structure up to 5th floor', 15], ['Structure up to roof', 15], ['Brick work & plaster', 15], ['Electrical & plumbing', 10], ['Finishing & fittings', 15], ['Handover readiness', 5]]
    const msByProject = new Map<string, Row[]>()
    for (const [pi, p] of projects.entries()) {
      const pstart = addMonths(today, projDefs[pi].months)
      const list: Row[] = []
      for (const [k, [name, w]] of msDefs.entries()) {
        const ps = addMonths(pstart, k * 5)
        const pe = addMonths(ps, 5)
        const doneMonths = Math.floor(-projDefs[pi].months / 5)
        const completed = k < doneMonths
        const inprog = k === doneMonths
        list.push(await save(q, ctx, 'milestones', { project_id: p.id, sequence: k + 1, name, planned_start: ps, planned_end: pe, actual_start: completed || inprog ? addDays(ps, between(0, 20)) : null, actual_end: completed ? addDays(pe, between(-5, 25)) : null, weight_pct: w, progress_pct: completed ? 100 : inprog ? between(20, 70) : 0, triggers_demand: true, status: completed ? 'completed' : inprog ? 'in_progress' : 'not_started', demand_raised: completed }))
      }
      msByProject.set(p.id, list)
    }

    // ---------------- customers, leads, bookings, collections
    const plans = await findWhere(q, ctx, 'payment_plans', {})
    const plan36 = plans.find((x) => x.name.startsWith('36'))!
    const plan24 = plans.find((x) => x.name.startsWith('24'))!
    const planMs = plans.find((x) => x.plan_type === 'milestone')!
    const planFull = plans.find((x) => x.plan_type === 'full_payment')!
    const users = await q.selectFrom('users').select(['id']).execute()
    const customers: Row[] = []
    for (let i = 0; i < 120; i++) {
      const pp = person(i)
      const area = pick(AREAS)
      customers.push(await save(q, ctx, 'customers', { name: pp.name, mobile: pp.mobile, email: `${pp.name.split(' ').slice(-1)[0].toLowerCase()}${i}@example.com`, father_name: pp.father_name, mother_name: `${pick(FIRST_F)} ${pick(LAST)}`, nid: pp.nid, dob: `${between(1960, 1992)}-0${between(1, 9)}-1${between(0, 9)}`, occupation: pick(OCC), present_address: `House ${between(1, 99)}, Road ${between(1, 30)}, ${area}`, permanent_address: `Village ${pick(['Charpara', 'Kashipur', 'Rampur', 'Shibganj'])}, ${pick(['Cumilla', 'Noakhali', 'Barishal', 'Bogura', 'Faridpur', 'Sylhet'])}`, district: area.split(', ').pop(), residency: pick(OCC).startsWith('Expat') ? 'nrb' : 'resident', nominee_name: `${pick(FIRST_F)} ${pick(LAST)}`, nominee_relation: pick(['Spouse', 'Son', 'Daughter', 'Brother']) }))
    }
    const sources = ['walk_in', 'facebook', 'website', 'referral', 'billboard', 'real_estate_fair', 'phone_call', 'agent']
    for (let i = 0; i < 70; i++) {
      const pp = person(i + 500)
      const stage = pick(['new', 'new', 'contacted', 'contacted', 'site_visit', 'negotiation', 'lost'])
      const lead = await save(q, ctx, 'leads', { name: pp.name, mobile: pp.mobile, source: pick(sources), stage, project_id: pick(projects).id, budget: tk(between(80, 500) * 100000), preferred_size: pick(['1250-1500 sft, 3 bed', '2000+ sft', 'Shop ground floor', 'Office 900 sft']), assigned_to: pick(users).id, next_followup: stage === 'lost' ? null : addDays(today, between(-5, 10)), lost_reason: stage === 'lost' ? pick(['Budget mismatch', 'Bought elsewhere', 'Location']) : null })
      for (let k = 0; k < between(1, 3); k++) await save(q, ctx, 'lead_activities', { lead_id: lead.id, kind: pick(['call', 'site_visit', 'whatsapp', 'office_meeting']), date: addDays(today, -between(1, 60)), summary: pick(['Discussed payment plan', 'Shown sample flat', 'Sent brochure on WhatsApp', 'Interested in south-facing unit', 'Asked for discount', 'Will visit with family']), outcome: pick(['interested', 'call_back', 'visit_scheduled', 'negotiating']) })
    }

    let ci = 0
    const bookings: Row[] = []
    for (const [pi, p] of projects.entries()) {
      const pdef = projDefs[pi]
      const avail = allUnits.filter((u) => u.project_id === p.id && u.status === 'available' && u.type !== 'parking')
      const count = pi === 0 ? 45 : pi === 1 ? 38 : 27
      const chosen = avail.filter((_, k) => k % 2 === 0 || k % 5 === 1).slice(0, count)
      for (const u of chosen) {
        if (ci >= customers.length) break
        const c = customers[ci++]
        const monthsAgo = between(1, -pdef.months - 1)
        const bdate = addDays(addMonths(today, -monthsAgo), between(0, 25))
        const plan = pdef.type === 'commercial' ? pick([plan24, planFull, plan24]) : pick([plan36, plan36, plan24, planMs, planFull])
        const fresh = (await findOne(q, ctx, 'units', { id: u.id }))!
        const disc = rnd() < 0.3 ? tk(between(1, 5) * 100000) : 0
        const b = await save(q, ctx, 'bookings', { booking_date: bdate, project_id: p.id, unit_id: u.id, customer_id: c.id, sales_person_id: pick(users).id, unit_price: Math.round(Number(fresh.size_sft) * Number(fresh.effective_rate)), parking_charge: fresh.parking_charge, utility_charge: fresh.utility_charge, discount: disc, payment_plan_id: plan.id, down_payment_date: addDays(bdate, 30), status: 'draft' }, { installments: [] })
        await act(q, ctx, 'bookings', b.id, 'activate')
        bookings.push(b)
      }
    }
    // collections: pay installments due up to today (customers pay roughly per due date, some lag)
    const methods = ['bank_transfer', 'bank_transfer', 'cheque', 'cheque', 'cash', 'bkash', 'pay_order']
    let receiptCount = 0
    for (const b of bookings) {
      const behaviour = rnd() // <0.7 good payer, <0.9 late, else defaulter
      const inst = (await findWhere(q, ctx, 'installments', { booking_id: b.id }, { field: 'seq' })).filter((i) => i.due_date && i.due_date <= today && i.status !== 'pending_milestone')
      const groups: Row[][] = []
      for (let k = 0; k < inst.length; ) {
        const take = inst[k].kind === 'installment' ? (behaviour < 0.7 ? 2 : 3) : 1
        groups.push(inst.slice(k, k + take))
        k += take
      }
      for (const [gi, g] of groups.entries()) {
        if (behaviour >= 0.9 && gi >= groups.length - 3 && gi > 1) break
        if (behaviour >= 0.7 && behaviour < 0.9 && gi === groups.length - 1) break
        const amount = g.reduce((s, i) => s + Number(i.amount), 0)
        const lastDue = g[g.length - 1].due_date
        let date = addDays(lastDue, behaviour < 0.7 ? between(-3, 5) : between(5, 35))
        if (date > today) date = today
        const method = pick(methods)
        const partial = behaviour >= 0.7 && rnd() < 0.3
        const r = await save(q, ctx, 'receipts', {
          date,
          customer_id: b.customer_id,
          booking_id: b.id,
          amount: partial ? Math.round(amount * 0.6) : amount,
          purpose: 'installment',
          method,
          bank_account_id: method === 'cash' ? cash.id : method === 'bkash' ? bkash.id : pick([dbbl, brac]).id,
          cheque_no: method === 'cheque' || method === 'pay_order' ? String(between(1000000, 9999999)) : null,
          cheque_date: method === 'cheque' ? date : null,
          cheque_bank: method === 'cheque' ? pick(['City Bank', 'Eastern Bank', 'Islami Bank', 'Prime Bank', 'Sonali Bank']) : null,
          trx_id: method === 'bkash' ? `8K${between(10000000, 99999999)}` : method === 'bank_transfer' ? `NPSB${between(100000, 999999)}` : null
        })
        await act(q, ctx, 'receipts', r.id, 'post')
        receiptCount++
        if ((method === 'cheque' || method === 'pay_order') && date < addDays(today, -7)) {
          const ch = await findOne(q, ctx, 'cheques', { source_id: r.id })
          if (ch) {
            if (rnd() < 0.03) await act(q, ctx, 'cheques', ch.id, 'dishonour', { reason: 'Insufficient funds' })
            else await act(q, ctx, 'cheques', ch.id, 'clear', { date: addDays(date, 2) })
          }
        }
      }
    }
    // one cancellation and one transfer
    const canc = bookings[7]
    const cn = await save(q, ctx, 'cancellations', { date: addDays(today, -20), booking_id: canc.id, reason: 'Customer relocating abroad', deduction_pct: 10, method: 'bank_transfer', bank_account_id: dbbl.id })
    await act(q, ctx, 'cancellations', cn.id, 'approve_cancel')
    await act(q, ctx, 'cancellations', cn.id, 'refund', { date: addDays(today, -10) })
    const tb = bookings[12]
    const tr = await save(q, ctx, 'transfers', { date: addDays(today, -15), booking_id: tb.id, to_customer_id: customers[customers.length - 1].id, fee: tk(50000), reason: 'Transferred to brother' })
    await act(q, ctx, 'transfers', tr.id, 'complete')
    // fully pay and hand over a few units (recognises revenue and cost of sales)
    for (const b of bookings.filter((x) => x.id !== canc.id && x.id !== tb.id).slice(-4)) {
      const inst = await findWhere(q, ctx, 'installments', { booking_id: b.id })
      const due = inst.reduce((s, i) => s + Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0), 0)
      if (due > 0) {
        const r = await save(q, ctx, 'receipts', { date: addDays(today, -8), customer_id: b.customer_id, booking_id: b.id, amount: due, purpose: 'installment', method: 'bank_transfer', bank_account_id: dbbl.id, trx_id: `RTGS${between(100000, 999999)}` })
        await act(q, ctx, 'receipts', r.id, 'post')
      }
      const ho = await save(q, ctx, 'handovers', { booking_id: b.id, handover_date: addDays(today, -5), electric_meter: `DPDC-${between(100000, 999999)}`, gas_connection: `TGL-${between(10000, 99999)}`, water_connection: `WASA-${between(10000, 99999)}`, keys_count: 3, completion_certificate: `CC-${between(100, 999)}`, checklist_text: '[x] All dues cleared\n[x] Snag list closed\n[x] Electric meter installed\n[x] Keys handed over', status: 'ready' })
      await act(q, ctx, 'handovers', ho.id, 'handover')
      const reg = await save(q, ctx, 'registrations', { booking_id: b.id, sub_registry_office: 'Gulshan Sub-Registry Office', deed_value: Math.round(Number(b.net_price) * 0.6), paid_by: 'buyer', status: 'pending' })
      void reg
    }
    // late fees on a few overdue bookings
    for (const b of bookings.slice(20, 40)) await act(q, ctx, 'bookings', b.id, 'late_fees').catch(() => undefined)
    // a few holds
    for (const u of allUnits.filter((x) => x.status === 'available' && x.type === 'flat').slice(3, 6)) await act(q, ctx, 'units', u.id, 'hold', { until: addDays(today, 5), for: 'Walk-in customer' })

    // ---------------- vendors, items, procurement
    const vendorDefs: [string, string][] = [['Shah Cement Industries', 'material'], ['BSRM Steels Ltd', 'material'], ['KSRM Steel Plant', 'material'], ['Abul Khair Bricks', 'material'], ['Meghna Sand Traders', 'material'], ['Sylhet Stone Supply', 'material'], ['Walton Electricals', 'material'], ['RFL Plumbing', 'material'], ['DBL Ceramics', 'material'], ['Berger Paints Bangladesh', 'material'], ['Navana Hardware', 'material'], ['Padma Oil Depot', 'material']]
    const vendors: Row[] = []
    for (const [n, c] of vendorDefs) vendors.push(await save(q, ctx, 'vendors', { name: n, category: c, contact_person: `${pick(FIRST_M)} ${pick(LAST)}`, mobile: person(vendors.length + 700).mobile, address: pick(['Tejgaon I/A, Dhaka', 'Narayanganj', 'Chattogram', 'Gazipur']), tin: String(between(100000000000, 999999999999)), bin: String(between(100000000, 999999999)) + '-0101', rating: between(3, 5), payment_terms_days: pick([15, 30, 45]), is_active: true }))
    const cats = await findWhere(q, ctx, 'item_categories', {})
    const cat = (n: string) => cats.find((c) => c.name.startsWith(n))?.id
    const itemDefs: [string, string, string, string, number, number, number][] = [
      ['Portland composite cement (50 kg)', 'সিমেন্ট', 'Cement', 'bag', 540, 500, 0], ['Deformed bar 500W 12mm', 'রড ১২ মিমি', 'Steel', 'ton', 96000, 5, 1], ['Deformed bar 500W 16mm', 'রড ১৬ মিমি', 'Steel', 'ton', 95500, 5, 1], ['Deformed bar 500W 20mm', 'রড ২০ মিমি', 'Steel', 'ton', 95000, 3, 2],
      ['Coarse sand (Sylhet)', 'মোটা বালু', 'Sand', 'cft', 55, 2000, 4], ['Local sand', 'স্থানীয় বালু', 'Sand', 'cft', 22, 2000, 4], ['Stone chips 3/4"', 'পাথর', 'Stone', 'cft', 210, 1500, 5], ['First class bricks', 'প্রথম শ্রেণির ইট', 'Bricks', 'nos', 13, 20000, 3],
      ['Brick chips', 'খোয়া', 'Bricks', 'cft', 120, 1000, 3], ['Electric cable 2.5 rm', 'ক্যাবল', 'Electrical', 'coil', 4200, 20, 6], ['PVC conduit 20mm', 'কন্ডুইট', 'Electrical', 'pcs', 95, 300, 6], ['Switch & socket set', 'সুইচ সকেট', 'Electrical', 'set', 650, 50, 6],
      ['uPVC pipe 4"', 'ইউপিভিসি পাইপ', 'Plumbing', 'pcs', 1350, 60, 7], ['GI pipe 1"', 'জিআই পাইপ', 'Plumbing', 'rft', 210, 400, 7], ['Floor tiles 24"x24"', 'ফ্লোর টাইলস', 'Tiles', 'sft', 95, 3000, 8], ['Wall tiles 12"x24"', 'ওয়াল টাইলস', 'Tiles', 'sft', 80, 2000, 8],
      ['Plastic emulsion paint', 'রং', 'Paint', 'litre', 520, 200, 9], ['Weather coat paint', 'ওয়েদার কোট', 'Paint', 'litre', 680, 150, 9], ['Door frame (chaukath) gamari', 'চৌকাঠ', 'Doors', 'nos', 6500, 20, 10], ['Binding wire', 'বাইন্ডিং তার', 'Hardware', 'kg', 135, 200, 10],
      ['Shuttering plywood 18mm', 'প্লাইউড', 'Hardware', 'pcs', 2400, 50, 10], ['Admixture (plasticizer)', 'অ্যাডমিক্সচার', 'Cement', 'litre', 180, 100, 0], ['Diesel', 'ডিজেল', 'Fuel', 'litre', 114, 300, 11], ['Waterproofing compound', 'ওয়াটারপ্রুফিং', 'Cement', 'kg', 260, 100, 9], ['MS angle 40x40', 'এমএস অ্যাঙ্গেল', 'Steel', 'kg', 105, 300, 1]
    ]
    const items: Row[] = []
    for (const [n, nb, c, uom, rate, reorder, vi] of itemDefs) items.push({ ...(await save(q, ctx, 'items', { name: n, name_bn: nb, category_id: cat(c), uom, standard_rate: tk(rate), reorder_level: reorder, is_stock: true, is_active: true })), _vendor: vi, _rate: rate })
    const qtyFor = (it: Row) => (it.uom === 'ton' ? between(8, 25) : it.uom === 'bag' ? between(800, 2500) : it.uom === 'cft' ? between(2000, 8000) : it.uom === 'nos' ? (it._rate > 1000 ? between(20, 60) : between(20000, 60000)) : it.uom === 'sft' ? between(2000, 6000) : between(100, 800))
    for (const [pi, p] of projects.entries()) {
      const store = stores[pi]
      for (let n = 0; n < 6; n++) {
        const date = addDays(today, -between(10, 300))
        const lineItems = [0, 1, 2, 3].map(() => pick(items))
        const uniq = [...new Map(lineItems.map((x) => [x.id, x])).values()]
        const vendor = vendors[uniq[0]._vendor]
        const req = await save(q, ctx, 'requisitions', { date: addDays(date, -5), project_id: p.id, store_id: store.id, required_by: addDays(date, 7), requested_by: 'Engr. Farzana Haque', purpose: 'Material for ongoing structure work', status: 'draft' }, { lines: uniq.map((it) => ({ item_id: it.id, qty: qtyFor(it), est_rate: tk(it._rate) })) })
        await act(q, ctx, 'requisitions', req.id, 'to_po').catch(() => undefined)
        const po = (await findWhere(q, ctx, 'purchase_orders', { requisition_id: req.id }))[0]
        if (!po) continue
        const pol = await findWhere(q, ctx, 'po_lines', { po_id: po.id })
        await save(q, ctx, 'purchase_orders', { ...po, vendor_id: vendor.id, date, status: 'draft' }, { lines: pol.map((l) => ({ ...l, rate: Math.round(Number(l.rate) * (0.97 + rnd() * 0.05)) })) })
        await act(q, ctx, 'purchase_orders', po.id, 'approve_direct')
        const g = await act(q, ctx, 'purchase_orders', po.id, 'to_grn')
        const grnId = (g as Row).openId as string
        await q.updateTable('grns').set({ date: addDays(date, between(2, 7)), challan_no: `CH-${between(1000, 9999)}` }).where('id', '=', grnId).execute()
        await act(q, ctx, 'grns', grnId, 'post')
        const bl = await act(q, ctx, 'grns', grnId, 'to_bill')
        const billId = (bl as Row).openId as string
        const bill = (await findOne(q, ctx, 'purchase_bills', { id: billId }))!
        const blines = await findWhere(q, ctx, 'bill_lines', { bill_id: billId })
        await save(q, ctx, 'purchase_bills', { ...bill, date: addDays(date, between(7, 12)), bill_no: `INV-${between(10000, 99999)}`, mushak_no: `M63-${between(1000, 9999)}`, vds_pct: 7.5, ait_pct: 5 }, { lines: blines })
        await act(q, ctx, 'purchase_bills', billId, 'post')
        if (rnd() < 0.75) {
          const pay = await act(q, ctx, 'purchase_bills', billId, 'pay')
          const payId = (pay as Row).openId as string
          const vp = (await findOne(q, ctx, 'vendor_payments', { id: payId }))!
          const full = rnd() < 0.7
          await save(q, ctx, 'vendor_payments', { ...vp, date: addDays(date, between(15, 40)) > today ? today : addDays(date, between(15, 40)), bank_account_id: dbbl.id, amount: full ? vp.amount : Math.round(Number(vp.amount) / 2), reference: `TT-${between(10000, 99999)}` })
          await act(q, ctx, 'vendor_payments', payId, 'post')
        }
      }
      if (pi === 0) {
        const req2 = await save(q, ctx, 'requisitions', { date: addDays(today, -6), project_id: p.id, store_id: store.id, required_by: addDays(today, 10), requested_by: 'Engr. Farzana Haque', purpose: 'Finishing materials for 3rd–5th floor', status: 'approved' }, { lines: items.slice(14, 18).map((it) => ({ item_id: it.id, qty: qtyFor(it), est_rate: tk(it._rate) })) })
        const cs = await act(q, ctx, 'requisitions', req2.id, 'to_rfq')
        const csLines = await findWhere(q, ctx, 'quotation_lines', { quotation_id: (cs as Row).openId })
        for (const l of csLines) await q.updateTable('quotation_lines').set({ rate: Math.round(Number(l.rate) * (0.9 + rnd() * 0.2)), delivery_days: between(3, 14) }).where('id', '=', l.id).execute()
        await act(q, ctx, 'quotations', (cs as Row).openId as string, 'auto_select')
      }
      // material issues
      const bld = (await findWhere(q, ctx, 'buildings', { project_id: p.id }))[0]
      for (let n = 0; n < 10; n++) {
        const bal = await q.selectFrom('stock_moves').select((eb: any) => ['item_id', eb.fn.sum('qty_in').as('qi'), eb.fn.sum('qty_out').as('qo')]).where('company_id', '=', companyId).where('store_id', '=', store.id).groupBy('item_id').execute()
        const lines = (bal as Row[])
          .filter((x) => Number(x.qi) - Number(x.qo) > 1)
          .slice(0, 3)
          .map((x) => ({ item_id: x.item_id, qty: Math.max(1, Math.floor((Number(x.qi) - Number(x.qo)) * (0.08 + rnd() * 0.1))) }))
        if (!lines.length) break
        const mi = await save(q, ctx, 'material_issues', { date: addDays(today, -between(1, 200)), store_id: store.id, project_id: p.id, building_id: bld.id, floor: between(1, 8), issued_to: pick(['Rahim Construction (civil)', 'Foreman Jalal', 'Site in-charge']), status: 'draft' }, { lines })
        await act(q, ctx, 'material_issues', mi.id, 'post')
      }
    }
    // central store stock: opening adjustment
    await act(q, ctx, 'stock_adjustments', (await save(q, ctx, 'stock_adjustments', { date: addMonths(today, -20), store_id: central.id, reason: 'opening', status: 'draft' }, { lines: items.slice(0, 8).map((it) => ({ item_id: it.id, qty: Math.round(qtyFor(it) / 4), rate: tk(it._rate) })) })).id, 'post')

    // ---------------- rate library & BOQ
    const rates: [string, string, string, string, number, number, number][] = [
      ['01.01', 'Earth work in excavation in foundation trenches', 'Earth work', 'cum', 0, 350, 80], ['02.01', 'Cast-in-situ RCC bored pile 500mm dia', 'Piling', 'rm', 3800, 900, 600], ['03.01', 'Brick flat soling in foundation', 'Foundation', 'sqm', 420, 120, 0],
      ['04.01', 'RCC 1:1.5:3 in column, beam & slab (f\'c 25 MPa)', 'RCC', 'cum', 9800, 2200, 600], ['04.02', 'Reinforcement 500W fabrication & placing', 'RCC', 'kg', 98, 9, 2], ['04.03', 'Formwork / shuttering for slab & beam', 'RCC', 'sqm', 380, 260, 40],
      ['05.01', '250mm brick work in cement mortar 1:6', 'Masonry', 'cum', 6200, 1500, 0], ['05.02', '125mm brick work in cement mortar 1:4', 'Masonry', 'sqm', 780, 210, 0], ['06.01', '12mm cement plaster 1:4 to walls', 'Plaster', 'sqm', 160, 120, 0],
      ['07.01', 'Homogeneous floor tiles 600x600 with skirting', 'Finishing', 'sqm', 1450, 300, 0], ['07.02', 'Glazed wall tiles in toilets & kitchen', 'Finishing', 'sqm', 1200, 280, 0], ['08.01', 'Plastic emulsion paint (2 coats) on primer', 'Paint', 'sqm', 120, 60, 0],
      ['09.01', 'Concealed electrical wiring per point', 'Electrical', 'point', 1300, 450, 0], ['10.01', 'Sanitary & plumbing per toilet complete', 'Plumbing', 'nos', 65000, 12000, 0], ['11.01', 'Gamari door shutter with frame', 'Doors', 'nos', 22000, 2500, 0],
      ['11.02', 'Thai aluminium sliding window with glass', 'Doors', 'sqm', 5200, 600, 0], ['12.01', 'Passenger lift 8-person complete', 'Lift', 'nos', 4800000, 250000, 0], ['12.02', 'Generator 250 kVA with ATS', 'Generator', 'nos', 3600000, 150000, 0]
    ]
    const rateRows: Row[] = []
    for (const [code, d, c, unit, m, l, e] of rates) rateRows.push(await save(q, ctx, 'rate_library', { code, description: d, category: c, unit, material_rate: tk(m), labor_rate: tk(l), equipment_rate: tk(e), overhead_pct: 10, source: 'pwd', source_year: '2022 (local adjusted)' }))
    const boqTree: [string, string, boolean, number?, number?][] = [
      ['1', 'Sub-structure', true], ['1.1', 'Earth work in excavation', false, 0, 2400], ['1.2', 'Bored piles', false, 1, 3200], ['1.3', 'Pile cap & grade beam RCC', false, 3, 650], ['1.4', 'Reinforcement in sub-structure', false, 4, 95000],
      ['2', 'Super-structure', true], ['2.1', 'RCC in columns, beams & slabs', false, 3, 4200], ['2.2', 'Reinforcement in super-structure', false, 4, 480000], ['2.3', 'Formwork', false, 5, 26000], ['2.4', '250mm brick work', false, 6, 1600], ['2.5', '125mm partition walls', false, 7, 9500],
      ['3', 'Finishing', true], ['3.1', 'Plaster', false, 8, 42000], ['3.2', 'Floor tiles', false, 9, 14000], ['3.3', 'Wall tiles', false, 10, 6000], ['3.4', 'Painting', false, 11, 40000], ['3.5', 'Doors', false, 14, 380], ['3.6', 'Windows', false, 15, 2100],
      ['4', 'Services', true], ['4.1', 'Electrical wiring points', false, 12, 3800], ['4.2', 'Sanitary & plumbing', false, 13, 190], ['4.3', 'Lifts', false, 16, 2], ['4.4', 'Generator', false, 17, 1]
    ]
    const boqByProject = new Map<string, Row[]>()
    for (const [pi, p] of projects.entries()) {
      const scale = pi === 1 ? 1.4 : pi === 2 ? 0.8 : 1
      const list: Row[] = []
      for (const [code, d, group, ri, qty] of boqTree) {
        const r = ri !== undefined ? rateRows[ri] : null
        list.push(await save(q, ctx, 'boq_items', { project_id: p.id, code, description: d, is_group: group, unit: r?.unit, quantity: qty ? Math.round(qty * scale) : null, rate_library_id: r?.id }))
      }
      boqByProject.set(p.id, list)
    }

    // ---------------- contractors, work orders, RA bills
    const conDefs: [string, string][] = [['Rahim Construction', 'civil'], ['Bengal Piling Works', 'piling'], ['Shapla Electric Co.', 'electrical'], ['Modern Plumbing Services', 'plumbing'], ['Tiles House BD', 'tiles'], ['Color Touch Painters', 'paint'], ['Sigma Lifts Ltd', 'lift'], ['Metro Aluminium', 'aluminium']]
    const contractors: Row[] = []
    for (const [n, t] of conDefs) contractors.push(await save(q, ctx, 'contractors', { name: n, trade: t, contact_person: `${pick(FIRST_M)} ${pick(LAST)}`, mobile: person(contractors.length + 900).mobile, tin: String(between(100000000000, 999999999999)), address: 'Dhaka', rating: between(3, 5), is_active: true }))
    for (const [pi, p] of projects.entries()) {
      const boq = boqByProject.get(p.id)!
      const woDefs: [number, string, string[]][] = [[1, 'Piling works', ['1.2']], [0, 'Civil & RCC structure works', ['1.3', '2.1', '2.3', '2.4']]]
      for (const [cIdx, title, codes] of woDefs) {
        const lines = codes.map((cd) => boq.find((b) => b.code === cd)!).map((b) => ({ boq_item_id: b.id, description: b.description, unit: b.unit, qty: b.quantity, rate: Math.round(Number(b.labor_rate || 0) * 1.25 + Number(b.equipment_rate || 0)) }))
        const wo = await save(q, ctx, 'work_orders', { date: addMonths(today, projDefs[pi].months + 1), project_id: p.id, contractor_id: contractors[cIdx].id, title: `${title} — ${p.name}`, start_date: addMonths(today, projDefs[pi].months + 1), end_date: addMonths(today, 6), retention_pct: 5, vat_pct: 7.5, ait_pct: 5, scope: 'Labour and equipment by contractor; materials supplied by the company. Measurement as per approved drawings.', status: 'draft' }, { lines })
        await act(q, ctx, 'work_orders', wo.id, 'approve_wo')
        const adv = await save(q, ctx, 'contractor_payments', { date: addDays(wo.date, 5), contractor_id: wo.contractor_id, kind: 'advance', work_order_id: wo.id, project_id: p.id, amount: Math.round(Number(wo.contract_value) * 0.05), method: 'bank_transfer', bank_account_id: dbbl.id })
        await act(q, ctx, 'contractor_payments', adv.id, 'post')
        for (let n = 1; n <= 3; n++) {
          const ra = await act(q, ctx, 'work_orders', wo.id, 'new_ra')
          const raId = (ra as Row).openId as string
          const rec = (await findOne(q, ctx, 'ra_bills', { id: raId }))!
          const rl = await findWhere(q, ctx, 'ra_lines', { ra_bill_id: raId })
          const date = addDays(addMonths(wo.date, n * 2), 3)
          if (date > today) break
          await save(q, ctx, 'ra_bills', { ...rec, date, period_from: addMonths(date, -2), period_to: date, advance_recovery: n === 1 ? 0 : Math.round(Number(adv.amount) / 2) }, { lines: rl.map((l) => ({ ...l, this_qty: Math.round(Number((lines.find((x) => x.description === l.description) ?? { qty: 0 }).qty) * (0.12 + rnd() * 0.08)) })) })
          await act(q, ctx, 'ra_bills', raId, 'post')
          if (n < 3 || rnd() < 0.5) {
            const pay = await act(q, ctx, 'ra_bills', raId, 'pay')
            const cp = (await findOne(q, ctx, 'contractor_payments', { id: (pay as Row).openId }))!
            await save(q, ctx, 'contractor_payments', { ...cp, date: addDays(date, 10) > today ? today : addDays(date, 10), bank_account_id: brac.id, method: 'cheque', cheque_no: String(between(1000000, 9999999)), cheque_date: addDays(date, 10) > today ? today : addDays(date, 10) })
            await act(q, ctx, 'contractor_payments', cp.id, 'post')
          }
        }
      }
    }

    // ---------------- labour (project 1)
    const p1 = projects[0]
    const trades = ['mason', 'mason', 'helper', 'helper', 'helper', 'rod_binder', 'carpenter', 'shuttering', 'electrician', 'plumber']
    const workers: Row[] = []
    for (let i = 0; i < 30; i++) {
      const t = trades[i % trades.length]
      workers.push(await save(q, ctx, 'workers', { name: `${pick(FIRST_M)} ${pick(LAST)}`, trade: t, gang: `Gang ${String.fromCharCode(65 + (i % 4))}`, project_id: p1.id, nid: String(between(1000000000, 9999999999)), mobile: person(i + 1200).mobile, daily_wage: tk(t === 'helper' ? 650 : t === 'mason' || t === 'rod_binder' ? 900 : 1000), ot_rate: tk(t === 'helper' ? 90 : 130), is_active: true }))
    }
    for (let d = 30; d >= 1; d--) {
      const date = addDays(today, -d)
      if (new Date(date).getDay() === 5) continue
      for (const w of workers) {
        const st = rnd() < 0.88 ? 'present' : rnd() < 0.5 ? 'half_day' : 'absent'
        await save(q, ctx, 'labor_attendance', { date, project_id: p1.id, worker_id: w.id, status: st, ot_hours: st === 'present' && rnd() < 0.25 ? between(1, 3) : 0 })
      }
    }
    for (const w of workers.slice(0, 5)) await save(q, ctx, 'labor_advances', { date: addDays(today, -20), worker_id: w.id, amount: tk(2000), bank_account_id: cash.id })
    const lp = await save(q, ctx, 'labor_payments', { project_id: p1.id, period_from: addDays(today, -30), period_to: addDays(today, -16), bank_account_id: cash.id, status: 'draft' }, { lines: [] })
    await act(q, ctx, 'labor_payments', lp.id, 'generate')
    await act(q, ctx, 'labor_payments', lp.id, 'post')

    // ---------------- site records
    const bA = (await findWhere(q, ctx, 'buildings', { project_id: p1.id }))[0]
    const acts = ['foundation', 'structure', 'brickwork', 'plaster', 'electrical', 'plumbing', 'tiles', 'paint', 'doors_windows', 'finishing']
    for (let fl = 1; fl <= 12; fl++) {
      for (const [k, a] of acts.entries()) {
        const pct = k === 0 ? 100 : Math.max(0, Math.min(100, 100 - (fl - 1) * (8 + k * 3) - k * 12 + between(-5, 5)))
        if (pct > 0) await save(q, ctx, 'floor_progress', { project_id: p1.id, building_id: bA.id, floor: fl, activity: a, progress_pct: pct })
      }
    }
    const works = ['Casting of 7th floor slab completed (42 cum).', 'Column reinforcement for 8th floor in progress.', 'Brick work at 4th floor, grid A–D.', 'Shuttering for 8th floor beams.', 'Plaster work at 2nd floor internal walls.', 'Electrical conduit laying at 3rd floor slab.', 'Curing of 7th floor slab; rod binding 8th floor columns.']
    for (const [pi, p] of projects.slice(0, 2).entries()) {
      for (let d = 18; d >= 1; d--) {
        const date = addDays(today, -d)
        if (new Date(date).getDay() === 5) continue
        const dpr = await save(q, ctx, 'dprs', { date, project_id: p.id, weather: pick(['sunny', 'sunny', 'cloudy', 'rainy', 'hot']), temperature: between(22, 34), skilled: between(18, 35), unskilled: between(25, 60), staff: between(3, 6), equipment: 'Concrete mixer ×2, vibrator ×3, hoist ×1', work_done: pick(works) + '\n' + pick(works), materials_received: rnd() < 0.4 ? `${between(300, 900)} bags cement; ${between(2, 6)} ton rod` : '', issues: rnd() < 0.25 ? pick(['Rain stopped casting for 2 hours.', 'Shortage of stone chips; supplier informed.', 'Power outage 1 hour; generator used.']) : '', next_day_plan: pick(works), prepared_by: pi === 0 ? 'Engr. Farzana Haque' : 'Engr. Sajjad Hossain' })
        if (d <= 3) photosToAttach.push({ dprId: dpr.id, label: `${p.name} — ${date}`, hue: 190 + d * 20 })
      }
    }
    const snagD = ['Hairline crack in plaster near window', 'Seepage at toilet ceiling', 'Loose switch board', 'Tile hollow sound in living room', 'Door shutter not closing properly', 'Paint patchy on balcony wall', 'Water pressure low in kitchen tap', 'Window rubber gasket missing']
    for (let i = 0; i < 15; i++) {
      const p = pick(projects)
      const u = pick(allUnits.filter((x) => x.project_id === p.id && x.type !== 'parking'))
      const st = pick(['open', 'open', 'in_progress', 'resolved', 'closed'])
      await save(q, ctx, 'snags', { project_id: p.id, unit_id: u.id, location: `${u.code} ${pick(['Living', 'Master bed', 'Kitchen', 'Toilet 1', 'Balcony'])}`, description: pick(snagD), category: pick(['civil', 'plumbing', 'electrical', 'finishing', 'doors_windows', 'paint']), severity: pick(['low', 'medium', 'medium', 'high', 'critical']), assigned_to: pick(['Rahim Construction', 'Shapla Electric Co.', 'Modern Plumbing Services']), raised_date: addDays(today, -between(1, 60)), due_date: addDays(today, between(-5, 15)), status: st })
    }
    await save(q, ctx, 'incidents', { date: addDays(today, -12), project_id: p1.id, kind: 'near_miss', severity: 'medium', description: 'Loose plank on 6th floor scaffold noticed before use', action_taken: 'Scaffold re-secured; toolbox talk held', reported_by: 'Jasim Uddin', status: 'closed' })
    await save(q, ctx, 'incidents', { date: addDays(today, -4), project_id: projects[1].id, kind: 'injury', severity: 'low', description: 'Helper got minor cut on hand while handling rods', persons_involved: 'Md. Kalam (helper)', action_taken: 'First aid given; gloves made mandatory', reported_by: 'Engr. Sajjad Hossain', status: 'investigating' })
    for (const p of projects) {
      await save(q, ctx, 'inspections', { date: addDays(today, -between(1, 20)), project_id: p.id, kind: 'safety', location: 'Whole site', inspector: 'Engr. Mahbub Alam', result: pick(['pass', 'conditional']), next_date: addDays(today, 14) })
      await save(q, ctx, 'inspections', { date: addDays(today, -between(1, 20)), project_id: p.id, kind: 'pre_pour', location: 'Slab casting', inspector: 'Consultant', result: 'pass' })
      for (let k = 0; k < 4; k++) {
        const req = 4000
        const res = between(3700, 4600)
        await save(q, ctx, 'quality_tests', { date: addDays(today, -between(5, 120)), project_id: p.id, test_type: pick(['concrete_cube', 'concrete_cube', 'steel_tensile', 'slump']), sample_ref: `S-${between(100, 999)}`, element: pick(['Column C3 L7', 'Slab L6', 'Beam B12 L5', 'Rod lot BSRM-552']), age_days: 28, required_value: req, result_value: res, unit: 'psi', result: res >= req ? 'pass' : 'fail', lab: pick(['BUET BRTC', 'CUET Lab', 'DUET Lab']) })
      }
    }
    const eqDefs: [string, string, string][] = [['Concrete mixer 1-bag', 'mixer', 'owned'], ['Concrete mixer 2-bag', 'mixer', 'owned'], ['Material hoist 1 ton', 'hoist', 'owned'], ['Tower crane 6 ton', 'tower_crane', 'rented'], ['Generator 100 kVA', 'generator', 'owned'], ['Dewatering pump 4"', 'pump', 'owned']]
    for (const [n, t, o] of eqDefs) {
      const eq = await save(q, ctx, 'equipment', { name: n, type: t, ownership: o, project_id: pick(projects).id, purchase_date: addMonths(today, -between(10, 30)), purchase_cost: o === 'owned' ? tk(between(3, 40) * 100000) : 0, rent_rate: o === 'rented' ? tk(25000) : 0, next_service_date: addDays(today, between(-10, 40)), status: 'active' })
      for (let k = 0; k < 6; k++) await save(q, ctx, 'equipment_logs', { date: addDays(today, -between(1, 60)), equipment_id: eq.id, project_id: eq.project_id, kind: pick(['usage', 'usage', 'fuel', 'maintenance']), hours: between(4, 10), fuel_litres: between(10, 60), cost: tk(between(2, 15) * 1000), operator: `${pick(FIRST_M)}` })
    }

    // ---------------- overhead vouchers (last 8 months)
    for (let m = 8; m >= 1; m--) {
      const d = addDays(addMonths(today, -m), 5)
      await postVoucher(q, ctx, { date: d, type: 'payment', narration: `Office rent for ${d.slice(0, 7)}`, lines: [{ account: 'office_rent', debit: tk(250000) }, { account_id: dbbl.account_id, credit: tk(250000) }] })
      const util = tk(between(45, 70) * 1000)
      await postVoucher(q, ctx, { date: addDays(d, 3), type: 'payment', narration: `Electricity, internet & water — ${d.slice(0, 7)}`, lines: [{ account: 'utilities', debit: util }, { account_id: dbbl.account_id, credit: util }] })
      const mkt = tk(between(150, 400) * 1000)
      await postVoucher(q, ctx, { date: addDays(d, 8), type: 'payment', narration: `Facebook & newspaper advertisement — ${d.slice(0, 7)}`, lines: [{ account: 'marketing', debit: mkt }, { account_id: brac.account_id, credit: mkt }] })
      await postVoucher(q, ctx, { date: addDays(d, 12), type: 'payment', narration: `Conveyance & entertainment — ${d.slice(0, 7)}`, lines: [{ account: 'travel', debit: tk(18000) }, { account: 'entertainment', debit: tk(9000) }, { account_id: cash.account_id, credit: tk(27000) }] })
    }
    // ---------------- loan
    const loan = await save(q, ctx, 'loans', { lender: 'Prime Bank PLC', type: 'project_finance', project_id: projects[1].id, sanction_amount: tk(200000000), interest_rate: 12.5, start_date: addMonths(today, -12), tenure_months: 48, emi: tk(5300000), bank_account_id: dbbl.id, status: 'active' })
    for (const [kind, amt, m] of [['disbursement', 120000000, -12], ['interest', 1250000, -9], ['interest', 1250000, -6], ['principal_repayment', 5000000, -3], ['interest', 1200000, -3]] as [string, number, number][]) {
      const t = await save(q, ctx, 'loan_transactions', { date: addMonths(today, m), loan_id: loan.id, kind, amount: tk(amt), bank_account_id: dbbl.id, status: 'draft' })
      await act(q, ctx, 'loan_transactions', t.id, 'post')
    }
    // ---------------- fixed assets
    const fa: [string, string, number, number][] = [['Toyota Hiace microbus', 'vehicle', 4200000, 5], ['Office furniture set', 'furniture', 850000, 10], ['Desktop computers (12 nos)', 'computer', 960000, 4], ['Site concrete mixers', 'machinery', 600000, 5], ['Photocopier & printers', 'office_equipment', 280000, 4]]
    for (const [n, c, cost, life] of fa) await save(q, ctx, 'fixed_assets', { name: n, category: c, purchase_date: addMonths(today, -between(12, 24)), cost: tk(cost), salvage: tk(Math.round(cost * 0.1)), useful_life_years: life, method: 'straight_line', status: 'active', location: 'Head office' })
    await runDepreciation(q, ctx, addDays(today.slice(0, 8) + '01', -1))
    // ---------------- payroll (last 2 months)
    for (let m = 2; m >= 1; m--) {
      const month = addMonths(today.slice(0, 8) + '01', -m).slice(0, 7)
      const run = await save(q, ctx, 'payroll_runs', { month, working_days: 26, bank_account_id: dbbl.id, status: 'draft' }, { lines: [] })
      await act(q, ctx, 'payroll_runs', run.id, 'process')
      await act(q, ctx, 'payroll_runs', run.id, 'post')
    }
    await save(q, ctx, 'employee_loans', { date: addDays(today, -40), employee_id: emps[6].id, kind: 'advance', amount: tk(20000), monthly_deduction: tk(5000), bank_account_id: cash.id, status: 'active' })
    for (const e of emps.slice(0, 10)) for (let d = 10; d >= 1; d--) {
      const date = addDays(today, -d)
      if (new Date(date).getDay() === 5) continue
      await save(q, ctx, 'hr_attendance', { date, employee_id: e.id, status: rnd() < 0.9 ? 'present' : pick(['late', 'absent', 'leave']), in_time: '09:0' + between(0, 9), out_time: '18:' + between(10, 40) })
    }
    // ---------------- approval rules & handover sample
    const roles = (await q.selectFrom('roles').select(['id', 'name']).execute()) as Row[]
    const owner = roles.find((r) => r.name === 'Owner')?.id
    const accountant = roles.find((r) => r.name === 'Accountant')?.id
    await save(q, ctx, 'approval_rules', { name: 'Large purchase orders', entity: 'purchase_orders', min_amount: tk(5000000), level1_role_id: accountant, level2_role_id: owner, is_active: true })
    await save(q, ctx, 'approval_rules', { name: 'Booking cancellations', entity: 'cancellations', min_amount: 0, level1_role_id: owner, is_active: true })
    await save(q, ctx, 'approval_rules', { name: 'Manual journal vouchers', entity: 'vouchers', min_amount: tk(1000000), level1_role_id: owner, is_active: true })
    void contractors
    await setMeta('demo_loaded', new Date().toISOString(), q)
    log.info(`Demo: ${allUnits.length} units, ${customers.length} customers, ${bookings.length} bookings, ${receiptCount} receipts`)
  })

  // attachments outside the DB transaction (files)
  for (const ph of photosToAttach) {
    await storeFile(ctx, { name: `site-${ph.dprId.slice(-6)}.svg`, data: svgPhoto(ph.label, ph.hue) }, { entity: 'dprs', recordId: ph.dprId, category: 'photo', title: 'Site photo', caption: ph.label })
  }
  await db()
    .db.transaction()
    .execute((q) => scanAlerts(q, systemCtx(companyId)))
  log.info(`Demo data loaded in ${Math.round((Date.now() - started) / 1000)} s`)
}

export async function removeDemo(companyId: string): Promise<number> {
  let n = 0
  await db()
    .db.transaction()
    .execute(async (q) => {
      for (const t of [...tableCopyOrder()].reverse()) {
        if (t === 'app_meta') continue
        const r = await q.deleteFrom(t).where('device_id', '=', 'demo').where((eb: any) => eb.or([eb('company_id', '=', companyId), eb('company_id', 'is', null)])).executeTakeFirst()
        n += Number(r.numDeletedRows ?? 0)
      }
      // notifications/audit generated about demo records
      await q.deleteFrom('notifications').where('company_id', '=', companyId).execute()
      await setMeta('demo_loaded', null, q)
    })
  return n
}
