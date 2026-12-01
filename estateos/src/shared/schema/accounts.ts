import type { EntityDef } from './types'
import { F, code, name, nameBn, notes, project, date, status, amount, voucherRef, A, isActive, address } from './dsl'

export const PARTY_TYPES = ['customer', 'vendor', 'contractor', 'landowner', 'employee', 'worker'] as const
export const PARTY_ENTITY: Record<string, string> = {
  customer: 'customers',
  vendor: 'vendors',
  contractor: 'contractors',
  landowner: 'landowners',
  employee: 'employees',
  worker: 'workers'
}

export const accountsEntities: EntityDef[] = [
  {
    name: 'accounts',
    module: 'accounts',
    label: ['Account', 'হিসাব'],
    plural: ['Chart of accounts', 'হিসাবের তালিকা'],
    titleField: 'name',
    icon: 'BookNumber',
    searchFields: ['code', 'name'],
    defaultSort: { field: 'code', dir: 'asc' },
    fields: [
      F.text('code', 'Account code', 'হিসাব কোড', { required: true, list: true, index: true }),
      name(),
      nameBn(),
      F.enum('type', ['asset', 'liability', 'equity', 'income', 'expense'], 'Type', 'ধরন', { required: true, list: true }),
      F.enum('subtype', ['cash', 'bank', 'mfs', 'receivable', 'payable', 'inventory', 'wip', 'advance', 'fixed_asset', 'accumulated_depreciation', 'tax', 'loan', 'capital', 'retained_earnings', 'sales', 'other_income', 'cost_of_sales', 'construction_cost', 'admin_expense', 'selling_expense', 'finance_cost', 'depreciation', 'payroll', 'other'], 'Sub-type', 'উপ-ধরন', { list: true }),
      F.ref('parent_id', 'accounts', 'Parent (group)', 'মূল গ্রুপ', { list: true }),
      F.bool('is_group', 'Group account', 'গ্রুপ হিসাব', { list: true }),
      F.money('opening_balance', 'Opening balance (set via Opening balances wizard)', 'প্রারম্ভিক জের', { readonly: true }),
      F.text('system_key', 'System key', 'সিস্টেম কী', { readonly: true, index: true }),
      F.bool('is_system', 'System account', 'সিস্টেম হিসাব', { readonly: true }),
      isActive()
    ],
    prints: [{ id: 'account_ledger', label: ['Ledger', 'খতিয়ান'] }]
  },
  {
    name: 'cost_centers',
    module: 'accounts',
    label: ['Cost centre', 'কস্ট সেন্টার'],
    plural: ['Cost centres', 'কস্ট সেন্টার'],
    titleField: 'name',
    icon: 'Target',
    fields: [code({ required: true }), name(), project(), F.ref('parent_id', 'cost_centers', 'Parent', 'মূল', { list: true }), isActive()]
  },
  {
    name: 'vouchers',
    module: 'accounts',
    label: ['Voucher', 'ভাউচার'],
    plural: ['Vouchers / journal', 'ভাউচার / জার্নাল'],
    titleField: 'code',
    series: 'vouchers',
    icon: 'Notebook',
    statusField: 'status',
    approval: true,
    amountField: 'total',
    lockedStatuses: ['posted', 'reversed'],
    searchFields: ['code', 'narration', 'reference'],
    defaultSort: { field: 'date', dir: 'desc' },
    fields: [
      code(),
      date(),
      F.enum('type', ['receipt', 'payment', 'journal', 'contra', 'debit_note', 'credit_note', 'sales', 'purchase', 'opening'], 'Voucher type', 'ভাউচারের ধরন', { required: true, default: 'journal', list: true }),
      project(),
      F.text('narration', 'Narration', 'বিবরণ', { required: true, list: true, span: 3 }),
      F.text('reference', 'Reference', 'রেফারেন্স'),
      F.money('total', 'Total', 'মোট', { readonly: true, list: true }),
      status(['draft', 'pending_approval', 'approved', 'rejected', 'posted', 'reversed'], 'draft'),
      F.text('source_entity', 'Source', 'উৎস', { readonly: true, list: true }),
      F.text('source_id', 'Source record', 'উৎস রেকর্ড', { hidden: true }),
      F.ref('reversal_of', 'vouchers', 'Reversal of', 'যার রিভার্সাল', { readonly: true }),
      F.ref('reversed_by', 'vouchers', 'Reversed by', 'যার দ্বারা রিভার্স', { readonly: true }),
      F.date('auto_reverse_date', 'Auto-reverse on (accruals)', 'স্বয়ংক্রিয় রিভার্স তারিখ'),
      F.lines('lines', 'voucher_lines', 'voucher_id', 'Entries', 'এন্ট্রি')
    ],
    actions: [A.submit(), A.post(['draft', 'approved']), A.reverse()],
    prints: [{ id: 'voucher', label: ['Voucher', 'ভাউচার'] }]
  },
  {
    name: 'voucher_lines',
    module: 'accounts',
    child: true,
    parentKey: 'voucher_id',
    label: ['Voucher line', 'ভাউচার লাইন'],
    plural: ['Voucher lines', 'ভাউচার লাইন'],
    titleField: 'memo',
    indexes: [['account_id', 'voucher_id'], ['party_type', 'party_id']],
    fields: [
      F.ref('voucher_id', 'vouchers', 'Voucher', 'ভাউচার', { required: true, hidden: true }),
      F.ref('account_id', 'accounts', 'Account', 'হিসাব', { required: true, list: true }),
      F.money('debit', 'Debit', 'ডেবিট', { list: true }),
      F.money('credit', 'Credit', 'ক্রেডিট', { list: true }),
      F.ref('project_id', 'projects', 'Project', 'প্রকল্প', { list: true }),
      F.ref('cost_center_id', 'cost_centers', 'Cost centre', 'কস্ট সেন্টার'),
      F.enum('party_type', PARTY_TYPES, 'Party type', 'পক্ষের ধরন', { list: true }),
      F.ref('party_id', 'customers', 'Party', 'পক্ষ', { list: true, refFrom: 'party_type', refMap: PARTY_ENTITY }),
      F.text('memo', 'Memo', 'মেমো', { list: true }),
      F.date('date', 'Date', 'তারিখ', { hidden: true, index: true }),
      F.text('status', 'Status', 'অবস্থা', { hidden: true, index: true }),
      F.bool('reconciled', 'Reconciled', 'মিলানো', { hidden: true }),
      F.date('reconciled_on', 'Reconciled on', 'মিলানোর তারিখ', { hidden: true })
    ]
  },
  {
    name: 'bank_accounts',
    module: 'accounts',
    label: ['Cash / bank account', 'নগদ / ব্যাংক হিসাব'],
    plural: ['Cash & bank accounts', 'নগদ ও ব্যাংক হিসাব'],
    titleField: 'name',
    icon: 'BuildingBank',
    fields: [
      name({ help: ['e.g. "Cash in hand", "DBBL Current 1234"', 'যেমন "হাতে নগদ"'] }),
      F.enum('type', ['cash', 'current', 'savings', 'snd', 'fdr', 'mfs', 'cheque_in_hand'], 'Type', 'ধরন', { required: true, list: true, default: 'current' }),
      F.text('bank_name', 'Bank / provider', 'ব্যাংক / প্রদানকারী', { list: true }),
      F.text('branch', 'Branch', 'শাখা'),
      F.text('account_no', 'Account / wallet no.', 'হিসাব নং', { list: true }),
      F.text('routing_no', 'Routing no.', 'রাউটিং নং'),
      F.ref('account_id', 'accounts', 'Ledger account', 'লেজার হিসাব', { readonly: true }),
      F.money('balance', 'Book balance', 'বই অনুযায়ী জের', { readonly: true, list: true }),
      isActive()
    ],
    prints: [{ id: 'bank_book', label: ['Bank / cash book', 'ব্যাংক / নগদ বই'] }]
  },
  {
    name: 'bank_statement_lines',
    module: 'accounts',
    label: ['Statement line', 'স্টেটমেন্ট লাইন'],
    plural: ['Bank statement lines', 'ব্যাংক স্টেটমেন্ট লাইন'],
    titleField: 'description',
    icon: 'DocumentTable',
    navHidden: true,
    defaultSort: { field: 'date', dir: 'asc' },
    fields: [
      F.ref('bank_account_id', 'bank_accounts', 'Bank account', 'ব্যাংক হিসাব', { required: true, list: true }),
      date(),
      F.text('description', 'Description', 'বিবরণ', { list: true, span: 2 }),
      F.text('reference', 'Reference / cheque', 'রেফারেন্স', { list: true }),
      F.money('withdrawal', 'Withdrawal', 'উত্তোলন', { list: true }),
      F.money('deposit', 'Deposit', 'জমা', { list: true }),
      F.money('balance', 'Balance', 'জের'),
      F.ref('voucher_line_id', 'voucher_lines', 'Matched entry', 'মিলানো এন্ট্রি', { readonly: true }),
      F.enum('match_status', ['unmatched', 'matched', 'ignored'], 'Match', 'মিল', { list: true, default: 'unmatched' })
    ]
  },
  {
    name: 'loans',
    module: 'accounts',
    label: ['Loan', 'ঋণ'],
    plural: ['Loans & financing', 'ঋণ ও অর্থায়ন'],
    titleField: 'code',
    series: 'loans',
    icon: 'BuildingBankLink',
    fields: [
      code(),
      F.text('lender', 'Lender', 'ঋণদাতা', { required: true, list: true }),
      F.enum('type', ['term_loan', 'overdraft', 'project_finance', 'director_loan', 'other'], 'Type', 'ধরন', { list: true, default: 'term_loan' }),
      project(),
      F.money('sanction_amount', 'Sanctioned', 'অনুমোদিত', { list: true }),
      F.pct('interest_rate', 'Interest rate % p.a.', 'সুদের হার % বার্ষিক', { list: true }),
      F.date('start_date', 'Start date', 'শুরুর তারিখ'),
      F.int('tenure_months', 'Tenure (months)', 'মেয়াদ (মাস)'),
      F.money('emi', 'EMI', 'মাসিক কিস্তি'),
      F.ref('bank_account_id', 'bank_accounts', 'Disbursed into', 'যে হিসাবে বিতরণ', { required: true }),
      F.ref('account_id', 'accounts', 'Loan ledger account', 'ঋণ লেজার', { readonly: true }),
      F.money('outstanding', 'Outstanding principal', 'বকেয়া আসল', { readonly: true, list: true }),
      status(['active', 'closed'], 'active'),
      notes()
    ]
  },
  {
    name: 'loan_transactions',
    module: 'accounts',
    label: ['Loan transaction', 'ঋণ লেনদেন'],
    plural: ['Loan transactions', 'ঋণ লেনদেন'],
    titleField: 'kind',
    icon: 'ArrowRepeatAll',
    statusField: 'status',
    lockedStatuses: ['posted'],
    defaultSort: { field: 'date', dir: 'desc' },
    fields: [
      date(),
      F.ref('loan_id', 'loans', 'Loan', 'ঋণ', { required: true, list: true }),
      F.enum('kind', ['disbursement', 'principal_repayment', 'interest', 'charge'], 'Type', 'ধরন', { required: true, list: true }),
      amount(),
      F.ref('bank_account_id', 'bank_accounts', 'Bank account', 'ব্যাংক হিসাব', { required: true }),
      status(['draft', 'posted'], 'draft'),
      voucherRef(),
      notes()
    ],
    actions: [A.post(['draft'])]
  },
  {
    name: 'fixed_assets',
    module: 'accounts',
    label: ['Fixed asset', 'স্থায়ী সম্পদ'],
    plural: ['Fixed assets', 'স্থায়ী সম্পদ'],
    titleField: 'name',
    series: 'fixed_assets',
    icon: 'Laptop',
    fields: [
      code(),
      name(),
      F.enum('category', ['land', 'building', 'vehicle', 'machinery', 'furniture', 'computer', 'office_equipment', 'other'], 'Category', 'ক্যাটাগরি', { list: true }),
      F.date('purchase_date', 'Purchase date', 'ক্রয়ের তারিখ', { required: true, list: true }),
      F.money('cost', 'Cost', 'ক্রয়মূল্য', { required: true, list: true }),
      F.money('salvage', 'Salvage value', 'অবশিষ্ট মূল্য'),
      F.int('useful_life_years', 'Useful life (years)', 'ব্যবহারকাল (বছর)', { default: 5 }),
      F.enum('method', ['straight_line', 'reducing_balance'], 'Method', 'পদ্ধতি', { default: 'straight_line' }),
      F.pct('rate_pct', 'Rate % (reducing balance)', 'হার %'),
      F.money('accumulated_dep', 'Accumulated depreciation', 'পুঞ্জীভূত অবচয়', { readonly: true, list: true }),
      F.money('book_value', 'Book value', 'বই মূল্য', { readonly: true, list: true }),
      F.date('last_dep_date', 'Depreciated up to', 'অবচয় পর্যন্ত', { readonly: true }),
      F.text('location', 'Location', 'অবস্থান'),
      status(['active', 'disposed'], 'active')
    ]
  },
  {
    name: 'inter_project_transfers',
    module: 'accounts',
    label: ['Inter-project fund transfer', 'আন্তঃপ্রকল্প তহবিল স্থানান্তর'],
    plural: ['Inter-project transfers', 'আন্তঃপ্রকল্প স্থানান্তর'],
    titleField: 'code',
    series: 'inter_project_transfers',
    icon: 'ArrowSwap',
    statusField: 'status',
    lockedStatuses: ['posted'],
    fields: [
      code(),
      date(),
      F.ref('from_project_id', 'projects', 'From project', 'যে প্রকল্প থেকে', { required: true, list: true }),
      F.ref('to_project_id', 'projects', 'To project', 'যে প্রকল্পে', { required: true, list: true }),
      amount(),
      F.text('narration', 'Narration', 'বিবরণ', { span: 2 }),
      status(['draft', 'posted'], 'draft'),
      voucherRef()
    ],
    actions: [A.post(['draft'])]
  },
  {
    name: 'employees',
    module: 'hr',
    label: ['Employee', 'কর্মচারী'],
    plural: ['Employees', 'কর্মচারী'],
    titleField: 'name',
    series: 'employees',
    icon: 'PersonBoard',
    searchFields: ['code', 'name', 'mobile'],
    sections: [
      { id: 'main', label: ['Employee', 'কর্মচারী'] },
      { id: 'salary', label: ['Salary structure', 'বেতন কাঠামো'] }
    ],
    fields: [
      code({ section: 'main' }),
      name({ section: 'main' }),
      { ...nameBn(), section: 'main' },
      F.text('designation', 'Designation', 'পদবি', { list: true, section: 'main' }),
      F.ref('department_id', 'departments', 'Department', 'বিভাগ', { list: true, section: 'main' }),
      project({ section: 'main' }),
      F.date('join_date', 'Joining date', 'যোগদানের তারিখ', { section: 'main' }),
      F.date('dob', 'Date of birth', 'জন্ম তারিখ', { section: 'main' }),
      F.enum('gender', ['male', 'female', 'other'], 'Gender', 'লিঙ্গ', { section: 'main' }),
      F.enum('blood_group', ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], 'Blood group', 'রক্তের গ্রুপ', { section: 'main' }),
      F.nid('nid', 'NID', 'এনআইডি', { section: 'main' }),
      F.phone('mobile', 'Mobile', 'মোবাইল', { list: true, section: 'main' }),
      F.email('email', 'Email', 'ইমেইল', { section: 'main' }),
      address(),
      F.text('bank_account', 'Salary account', 'বেতন হিসাব', { section: 'salary' }),
      F.money('basic', 'Basic', 'মূল বেতন', { required: true, section: 'salary', sensitive: true }),
      F.money('house_rent', 'House rent', 'বাড়ি ভাড়া', { section: 'salary', sensitive: true }),
      F.money('medical', 'Medical', 'চিকিৎসা', { section: 'salary', sensitive: true }),
      F.money('conveyance', 'Conveyance', 'যাতায়াত', { section: 'salary', sensitive: true }),
      F.money('other_allowance', 'Other allowance', 'অন্যান্য ভাতা', { section: 'salary', sensitive: true }),
      F.money('gross', 'Gross salary', 'মোট বেতন', { readonly: true, list: true, section: 'salary', sensitive: true }),
      F.pct('pf_pct', 'Provident fund % of basic', 'প্রভিডেন্ট ফান্ড %', { default: 0, section: 'salary' }),
      F.money('tax_monthly', 'Monthly income tax', 'মাসিক আয়কর', { section: 'salary', sensitive: true }),
      status(['active', 'resigned', 'terminated'], 'active', { section: 'main' }),
      F.date('exit_date', 'Exit date', 'অব্যাহতির তারিখ', { section: 'main' }),
      F.image('photo', 'Photo', 'ছবি')
    ]
  },
  {
    name: 'hr_attendance',
    module: 'hr',
    label: ['Attendance', 'হাজিরা'],
    plural: ['Staff attendance', 'স্টাফ হাজিরা'],
    titleField: 'date',
    icon: 'CalendarPerson',
    defaultSort: { field: 'date', dir: 'desc' },
    uniqueTogether: [['employee_id', 'date']],
    fields: [
      date(),
      F.ref('employee_id', 'employees', 'Employee', 'কর্মচারী', { required: true, list: true }),
      F.enum('status', ['present', 'late', 'absent', 'leave', 'holiday', 'weekend', 'half_day'], 'Status', 'অবস্থা', { required: true, list: true, default: 'present' }),
      F.text('in_time', 'In', 'প্রবেশ', { list: true }),
      F.text('out_time', 'Out', 'প্রস্থান', { list: true }),
      notes()
    ]
  },
  {
    name: 'leaves',
    module: 'hr',
    label: ['Leave', 'ছুটি'],
    plural: ['Leave applications', 'ছুটির আবেদন'],
    titleField: 'type',
    icon: 'CalendarCancel',
    statusField: 'status',
    defaultSort: { field: 'from_date', dir: 'desc' },
    fields: [
      F.ref('employee_id', 'employees', 'Employee', 'কর্মচারী', { required: true, list: true }),
      F.enum('type', ['casual', 'sick', 'earned', 'maternity', 'unpaid', 'other'], 'Leave type', 'ছুটির ধরন', { required: true, list: true, default: 'casual' }),
      F.date('from_date', 'From', 'শুরু', { required: true, list: true }),
      F.date('to_date', 'To', 'শেষ', { required: true, list: true }),
      F.num('days', 'Days', 'দিন', { readonly: true, list: true }),
      F.text('reason', 'Reason', 'কারণ', { span: 2 }),
      status(['pending', 'approved', 'rejected'], 'pending')
    ],
    actions: [
      { id: 'approve_leave', label: ['Approve', 'অনুমোদন'], when: ['pending'], permission: 'approve', primary: true },
      { id: 'reject_leave', label: ['Reject', 'প্রত্যাখ্যান'], when: ['pending'], permission: 'approve' }
    ]
  },
  {
    name: 'employee_loans',
    module: 'hr',
    label: ['Salary advance / loan', 'বেতন অগ্রিম / ঋণ'],
    plural: ['Salary advances & loans', 'বেতন অগ্রিম ও ঋণ'],
    titleField: 'kind',
    icon: 'MoneyHand',
    fields: [
      date(),
      F.ref('employee_id', 'employees', 'Employee', 'কর্মচারী', { required: true, list: true }),
      F.enum('kind', ['advance', 'loan'], 'Type', 'ধরন', { required: true, list: true, default: 'advance' }),
      amount(),
      F.money('monthly_deduction', 'Monthly deduction', 'মাসিক কর্তন', { list: true }),
      F.money('recovered', 'Recovered', 'আদায়কৃত', { readonly: true, list: true }),
      F.ref('bank_account_id', 'bank_accounts', 'Paid from', 'যে হিসাব থেকে', { required: true }),
      status(['active', 'closed'], 'active'),
      voucherRef()
    ]
  },
  {
    name: 'payroll_runs',
    module: 'hr',
    label: ['Payroll', 'বেতন'],
    plural: ['Monthly payroll', 'মাসিক বেতন'],
    titleField: 'month',
    icon: 'Money',
    statusField: 'status',
    lockedStatuses: ['posted'],
    defaultSort: { field: 'month', dir: 'desc' },
    fields: [
      F.text('month', 'Month (YYYY-MM)', 'মাস (YYYY-MM)', { required: true, list: true, unique: true }),
      F.int('working_days', 'Working days', 'কর্মদিবস', { default: 26 }),
      F.ref('bank_account_id', 'bank_accounts', 'Paid from', 'যে হিসাব থেকে', { required: true }),
      F.money('total_gross', 'Gross', 'মোট', { readonly: true, list: true }),
      F.money('total_deduction', 'Deductions', 'কর্তন', { readonly: true, list: true }),
      F.money('total_net', 'Net pay', 'নিট বেতন', { readonly: true, list: true }),
      status(['draft', 'processed', 'posted'], 'draft'),
      F.lines('lines', 'payslips', 'payroll_run_id', 'Payslips', 'পে-স্লিপ'),
      voucherRef()
    ],
    actions: [{ id: 'process', label: ['Process payroll', 'বেতন প্রক্রিয়া'], when: ['draft', 'processed'], permission: 'edit', primary: true, icon: 'ArrowSync' }, A.post(['processed'])],
    prints: [
      { id: 'payslips', label: ['Payslips', 'পে-স্লিপ'] },
      { id: 'salary_sheet', label: ['Salary sheet', 'বেতন শিট'] }
    ]
  },
  {
    name: 'payslips',
    module: 'hr',
    child: true,
    parentKey: 'payroll_run_id',
    label: ['Payslip', 'পে-স্লিপ'],
    plural: ['Payslips', 'পে-স্লিপ'],
    titleField: 'employee_id',
    fields: [
      F.ref('payroll_run_id', 'payroll_runs', 'Payroll', 'বেতন', { required: true, hidden: true }),
      F.ref('employee_id', 'employees', 'Employee', 'কর্মচারী', { required: true, list: true }),
      F.num('present_days', 'Days paid', 'বেতনযোগ্য দিন', { list: true }),
      F.money('gross', 'Gross', 'মোট', { list: true }),
      F.money('absent_deduction', 'Absence', 'অনুপস্থিতি', { list: true }),
      F.money('advance_deduction', 'Advance', 'অগ্রিম', { list: true }),
      F.money('pf', 'PF', 'পিএফ', { list: true }),
      F.money('tax', 'Tax', 'কর', { list: true }),
      F.money('other_deduction', 'Other', 'অন্যান্য', { list: true }),
      F.money('net', 'Net pay', 'নিট বেতন', { readonly: true, list: true })
    ]
  }
]

