import type { EntityDef } from './types'
import { F, code, name, nameBn, notes, isActive, address, status } from './dsl'

export const adminEntities: EntityDef[] = [
  {
    name: 'companies',
    module: 'admin',
    global: true,
    label: ['Company', 'কোম্পানি'],
    plural: ['Companies', 'কোম্পানিসমূহ'],
    titleField: 'name',
    icon: 'Building',
    fields: [
      name(),
      nameBn(),
      F.text('short_code', 'Short code', 'সংক্ষিপ্ত কোড', { list: true }),
      address(),
      F.text('address_bn', 'Address (Bangla)', 'ঠিকানা (বাংলা)', { span: 2 }),
      F.phone('phone', 'Phone', 'ফোন', { list: true }),
      F.email('email', 'Email', 'ইমেইল'),
      F.text('website', 'Website', 'ওয়েবসাইট'),
      F.text('tin', 'TIN', 'টিআইএন'),
      F.text('bin', 'VAT BIN', 'ভ্যাট বিআইএন'),
      F.text('trade_license', 'Trade licence', 'ট্রেড লাইসেন্স'),
      F.text('rehab_no', 'REHAB membership no.', 'রিহ্যাব সদস্য নং'),
      F.image('logo', 'Logo', 'লোগো'),
      F.long('letterhead_note', 'Letterhead footer note', 'লেটারহেড ফুটার'),
      isActive()
    ]
  },
  {
    name: 'branches',
    module: 'admin',
    label: ['Branch', 'শাখা'],
    plural: ['Branches', 'শাখাসমূহ'],
    titleField: 'name',
    icon: 'BuildingMultiple',
    fields: [name(), code(), address(), F.phone('phone', 'Phone', 'ফোন', { list: true }), F.text('manager', 'Manager', 'ব্যবস্থাপক'), isActive()]
  },
  {
    name: 'roles',
    module: 'admin',
    global: true,
    label: ['Role', 'রোল'],
    plural: ['Roles & permissions', 'রোল ও অনুমতি'],
    titleField: 'name',
    icon: 'ShieldKeyhole',
    navHidden: true,
    fields: [
      name(),
      F.text('description', 'Description', 'বিবরণ', { list: true, span: 2 }),
      F.json('permissions', 'Permissions', 'অনুমতি'),
      F.bool('is_system', 'System role', 'সিস্টেম রোল', { readonly: true, list: true })
    ]
  },
  {
    name: 'users',
    module: 'admin',
    global: true,
    label: ['User', 'ব্যবহারকারী'],
    plural: ['Users', 'ব্যবহারকারী'],
    titleField: 'full_name',
    icon: 'People',
    navHidden: true,
    fields: [
      F.text('username', 'Username', 'ইউজারনেম', { required: true, unique: true, list: true }),
      F.text('full_name', 'Full name', 'পূর্ণ নাম', { required: true, list: true }),
      F.ref('role_id', 'roles', 'Role', 'রোল', { required: true, list: true }),
      F.email('email', 'Email', 'ইমেইল'),
      F.phone('phone', 'Mobile', 'মোবাইল', { list: true }),
      F.enum('language', ['en', 'bn'], 'Language', 'ভাষা', { default: 'en' }),
      F.json('project_access', 'Project access (empty = all)', 'প্রকল্প অ্যাক্সেস'),
      F.text('password_hash', 'Password hash', 'পাসওয়ার্ড', { hidden: true }),
      F.text('pin_hash', 'PIN hash', 'পিন', { hidden: true }),
      F.int('failed_attempts', 'Failed attempts', 'ব্যর্থ চেষ্টা', { hidden: true, default: 0 }),
      F.datetime('locked_until', 'Locked until', 'লক থাকবে', { hidden: true }),
      F.datetime('last_login', 'Last login', 'শেষ লগইন', { readonly: true, list: true }),
      F.bool('must_change_password', 'Must change password', 'পাসওয়ার্ড বদলাতে হবে', { hidden: true, default: false }),
      isActive()
    ]
  },
  {
    name: 'fiscal_years',
    module: 'accounts',
    label: ['Financial year', 'অর্থবছর'],
    plural: ['Financial years', 'অর্থবছর'],
    titleField: 'name',
    icon: 'CalendarLtr',
    navHidden: true,
    fields: [
      name({ help: ['e.g. 2025-26', 'যেমন ২০২৫-২৬'] }),
      F.date('start_date', 'Start date', 'শুরুর তারিখ', { required: true, list: true }),
      F.date('end_date', 'End date', 'শেষ তারিখ', { required: true, list: true }),
      F.bool('is_closed', 'Closed', 'বন্ধ', { list: true, readonly: true })
    ]
  },
  {
    name: 'fiscal_periods',
    module: 'accounts',
    label: ['Accounting period', 'হিসাব পিরিয়ড'],
    plural: ['Accounting periods', 'হিসাব পিরিয়ড'],
    titleField: 'name',
    icon: 'LockClosed',
    navHidden: true,
    defaultSort: { field: 'start_date', dir: 'asc' },
    fields: [
      F.ref('fiscal_year_id', 'fiscal_years', 'Financial year', 'অর্থবছর', { required: true, list: true }),
      name(),
      F.date('start_date', 'Start', 'শুরু', { required: true, list: true }),
      F.date('end_date', 'End', 'শেষ', { required: true, list: true }),
      F.bool('is_locked', 'Locked', 'লক', { list: true })
    ]
  },
  {
    name: 'number_series',
    module: 'admin',
    label: ['Number series', 'নম্বর সিরিজ'],
    plural: ['Number series', 'নম্বর সিরিজ'],
    titleField: 'series',
    icon: 'NumberSymbol',
    navHidden: true,
    noDelete: true,
    fields: [
      F.text('series', 'Series', 'সিরিজ', { required: true, list: true, readonly: true }),
      F.text('prefix', 'Prefix', 'প্রিফিক্স', { required: true, list: true }),
      F.int('next_number', 'Next number', 'পরবর্তী নম্বর', { required: true, list: true, default: 1 }),
      F.int('padding', 'Digits', 'অঙ্ক', { default: 5, list: true }),
      F.bool('include_year', 'Include year', 'বছর যুক্ত', { default: true, list: true })
    ]
  },
  {
    name: 'settings',
    module: 'admin',
    global: true,
    label: ['Setting', 'সেটিং'],
    plural: ['Settings', 'সেটিংস'],
    titleField: 'key',
    navHidden: true,
    readOnly: true,
    fields: [F.text('key', 'Key', 'কী', { required: true, index: true }), F.json('value', 'Value', 'মান')]
  },
  {
    name: 'audit_log',
    module: 'admin',
    label: ['Audit entry', 'অডিট এন্ট্রি'],
    plural: ['Audit log', 'অডিট লগ'],
    titleField: 'summary',
    icon: 'History',
    readOnly: true,
    navHidden: true,
    defaultSort: { field: 'at', dir: 'desc' },
    fields: [
      F.datetime('at', 'Time', 'সময়', { list: true, index: true }),
      F.text('user_name', 'User', 'ব্যবহারকারী', { list: true }),
      F.text('action', 'Action', 'কাজ', { list: true }),
      F.text('entity', 'Record type', 'রেকর্ডের ধরন', { list: true, index: true }),
      F.text('record_id', 'Record ID', 'রেকর্ড আইডি', { index: true }),
      F.text('summary', 'Summary', 'সারাংশ', { list: true, span: 2 }),
      F.json('changes', 'Changes', 'পরিবর্তন'),
      F.text('prev_hash', 'Previous hash', 'পূর্ববর্তী হ্যাশ', { hidden: true }),
      F.text('hash', 'Hash', 'হ্যাশ', { hidden: true })
    ]
  },
  {
    name: 'approval_rules',
    module: 'admin',
    label: ['Approval rule', 'অনুমোদন নিয়ম'],
    plural: ['Approval rules', 'অনুমোদন নিয়ম'],
    titleField: 'name',
    icon: 'TaskListLtr',
    navHidden: true,
    fields: [
      name(),
      F.enum(
        'entity',
        ['purchase_orders', 'purchase_bills', 'vouchers', 'bookings', 'cancellations', 'ra_bills', 'requisitions', 'vendor_payments', 'contractor_payments', 'transfers'],
        'Document type',
        'ডকুমেন্টের ধরন',
        { required: true, list: true }
      ),
      F.money('min_amount', 'Applies from amount', 'ন্যূনতম পরিমাণ', { list: true, default: 0 }),
      F.ref('level1_role_id', 'roles', 'Level 1 approver role', 'স্তর ১ অনুমোদনকারী', { required: true, list: true }),
      F.ref('level2_role_id', 'roles', 'Level 2 approver role', 'স্তর ২ অনুমোদনকারী', { list: true }),
      F.ref('level3_role_id', 'roles', 'Level 3 approver role', 'স্তর ৩ অনুমোদনকারী'),
      isActive()
    ]
  },
  {
    name: 'approval_requests',
    module: 'admin',
    label: ['Approval request', 'অনুমোদন অনুরোধ'],
    plural: ['Approvals inbox', 'অনুমোদন ইনবক্স'],
    titleField: 'title',
    icon: 'MailInbox',
    readOnly: true,
    navHidden: true,
    defaultSort: { field: 'created_at', dir: 'desc' },
    fields: [
      F.text('entity', 'Document type', 'ডকুমেন্টের ধরন', { list: true, index: true }),
      F.text('record_id', 'Record', 'রেকর্ড', { index: true }),
      F.text('title', 'Title', 'শিরোনাম', { list: true, span: 2 }),
      F.money('amount', 'Amount', 'পরিমাণ', { list: true }),
      status(['pending', 'approved', 'rejected', 'cancelled'], 'pending'),
      F.int('current_level', 'Level', 'স্তর', { list: true, default: 1 }),
      F.int('total_levels', 'Total levels', 'মোট স্তর', { default: 1 }),
      F.ref('rule_id', 'approval_rules', 'Rule', 'নিয়ম'),
      F.text('requested_by_name', 'Requested by', 'অনুরোধকারী', { list: true }),
      F.ref('delegated_to', 'users', 'Delegated to', 'প্রতিনিধি'),
      F.json('history', 'History', 'ইতিহাস')
    ]
  },
  {
    name: 'notifications',
    module: 'admin',
    label: ['Notification', 'নোটিফিকেশন'],
    plural: ['Notifications', 'নোটিফিকেশন'],
    titleField: 'title',
    icon: 'Alert',
    navHidden: true,
    readOnly: true,
    defaultSort: { field: 'created_at', dir: 'desc' },
    fields: [
      F.ref('user_id', 'users', 'User', 'ব্যবহারকারী'),
      F.enum('kind', ['installment_due', 'overdue', 'permit_expiry', 'low_stock', 'approval', 'cheque_due', 'reminder', 'system', 'hold_expiry', 'document_expiry'], 'Kind', 'ধরন', { list: true }),
      F.text('title', 'Title', 'শিরোনাম', { list: true, span: 2 }),
      F.text('body', 'Details', 'বিস্তারিত', { span: 4 }),
      F.text('entity', 'Record type', 'রেকর্ডের ধরন'),
      F.text('record_id', 'Record', 'রেকর্ড'),
      F.date('due_date', 'Due', 'নির্ধারিত তারিখ', { list: true }),
      F.text('dedupe_key', 'Key', 'কী', { hidden: true, index: true }),
      F.bool('is_read', 'Read', 'পঠিত', { list: true })
    ]
  },
  {
    name: 'reminders',
    module: 'admin',
    label: ['Reminder', 'রিমাইন্ডার'],
    plural: ['Reminders', 'রিমাইন্ডার'],
    titleField: 'title',
    icon: 'Clock',
    navHidden: true,
    defaultSort: { field: 'due_date', dir: 'asc' },
    fields: [
      F.text('title', 'Title', 'শিরোনাম', { required: true, list: true, span: 2 }),
      F.date('due_date', 'Due date', 'তারিখ', { required: true, list: true }),
      F.ref('user_id', 'users', 'For user', 'ব্যবহারকারী', { list: true }),
      F.text('entity', 'Record type', 'রেকর্ডের ধরন'),
      F.text('record_id', 'Record', 'রেকর্ড'),
      F.bool('is_done', 'Done', 'সম্পন্ন', { list: true }),
      notes()
    ]
  },
  {
    name: 'documents',
    module: 'admin',
    label: ['Document', 'ডকুমেন্ট'],
    plural: ['Document manager', 'ডকুমেন্ট ম্যানেজার'],
    titleField: 'title',
    icon: 'DocumentFolder',
    readOnly: true,
    navHidden: true,
    defaultSort: { field: 'created_at', dir: 'desc' },
    fields: [
      F.text('title', 'Title', 'শিরোনাম', { required: true, list: true, span: 2 }),
      F.enum('category', ['agreement', 'deed', 'kyc', 'photo', 'drawing', 'permit', 'invoice', 'receipt', 'contract', 'report', 'other'], 'Category', 'ক্যাটাগরি', { list: true, default: 'other' }),
      F.text('entity', 'Record type', 'রেকর্ডের ধরন', { list: true, index: true }),
      F.text('record_id', 'Record', 'রেকর্ড', { index: true }),
      F.text('file_name', 'File name', 'ফাইলের নাম', { list: true }),
      F.text('stored_name', 'Stored name', 'সংরক্ষিত নাম', { hidden: true }),
      F.text('mime', 'Type', 'ধরন'),
      F.int('size', 'Size (bytes)', 'আকার', { list: true }),
      F.int('doc_version', 'Version', 'ভার্সন', { default: 1, list: true }),
      F.text('group_id', 'Version group', 'ভার্সন গ্রুপ', { hidden: true, index: true }),
      F.text('sha256', 'Checksum', 'চেকসাম', { hidden: true }),
      F.date('expiry_date', 'Expiry date', 'মেয়াদ শেষ', { list: true }),
      F.text('caption', 'Caption', 'ক্যাপশন', { span: 2 })
    ]
  },
  {
    name: 'report_presets',
    module: 'admin',
    label: ['Report preset', 'রিপোর্ট প্রিসেট'],
    plural: ['Report presets', 'রিপোর্ট প্রিসেট'],
    titleField: 'name',
    navHidden: true,
    fields: [
      name(),
      F.text('report_id', 'Report', 'রিপোর্ট', { required: true, list: true }),
      F.json('params', 'Parameters', 'প্যারামিটার'),
      F.text('schedule', 'Scheduled export (daily/weekly/monthly)', 'নির্ধারিত এক্সপোর্ট', { list: true }),
      F.text('export_folder', 'Export folder', 'এক্সপোর্ট ফোল্ডার'),
      F.text('export_format', 'Export format', 'এক্সপোর্ট ফরম্যাট'),
      F.datetime('last_run', 'Last run', 'শেষ রান', { readonly: true, list: true }),
      F.ref('user_id', 'users', 'Owner', 'মালিক')
    ]
  },
  {
    name: 'saved_views',
    module: 'admin',
    label: ['Saved view', 'সংরক্ষিত ভিউ'],
    plural: ['Saved views', 'সংরক্ষিত ভিউ'],
    titleField: 'name',
    navHidden: true,
    fields: [
      name(),
      F.text('entity', 'Record type', 'রেকর্ডের ধরন', { required: true, index: true }),
      F.json('config', 'Config', 'কনফিগ'),
      F.ref('user_id', 'users', 'User', 'ব্যবহারকারী'),
      F.bool('is_default', 'Default', 'ডিফল্ট')
    ]
  },
  {
    name: 'print_templates',
    module: 'admin',
    label: ['Print template', 'প্রিন্ট টেমপ্লেট'],
    plural: ['Print templates', 'প্রিন্ট টেমপ্লেট'],
    titleField: 'name',
    icon: 'Print',
    navHidden: true,
    fields: [
      F.text('template_key', 'Template', 'টেমপ্লেট', { required: true, list: true, readonly: true }),
      name(),
      F.enum('language', ['en', 'bn'], 'Language', 'ভাষা', { list: true, default: 'en' }),
      F.long('body', 'HTML body with {{placeholders}}', 'বডি (HTML)', { help: ['Use {{field}} placeholders. Leave empty to use the built-in template.', '{{field}} প্লেসহোল্ডার ব্যবহার করুন।'] }),
      isActive()
    ]
  },
  {
    name: 'tax_rates',
    module: 'accounts',
    label: ['Tax rate', 'কর হার'],
    plural: ['VAT / AIT / TDS rates', 'ভ্যাট / এআইটি / টিডিএস হার'],
    titleField: 'name',
    icon: 'ReceiptMoney',
    navHidden: true,
    fields: [
      name(),
      F.enum('kind', ['vat', 'vds', 'ait', 'tds', 'sd'], 'Tax type', 'করের ধরন', { required: true, list: true }),
      F.pct('rate', 'Rate %', 'হার %', { required: true, list: true }),
      F.text('section', 'Section / Service code', 'ধারা / সেবা কোড', { list: true }),
      F.enum('applies_to', ['purchase', 'contractor', 'service', 'sales', 'salary', 'rent', 'all'], 'Applies to', 'প্রযোজ্য', { list: true, default: 'all' }),
      isActive()
    ]
  },
  {
    name: 'departments',
    module: 'hr',
    label: ['Department', 'বিভাগ'],
    plural: ['Departments', 'বিভাগসমূহ'],
    titleField: 'name',
    icon: 'Organization',
    fields: [name(), code(), F.text('head', 'Head of department', 'বিভাগীয় প্রধান', { list: true }), notes()]
  }
]
