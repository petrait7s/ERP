import type { FieldDef, FieldType, ActionDef } from './types'

type Opt = Partial<FieldDef>

function mk(type: FieldType) {
  return (name: string, en: string, bn: string, o: Opt = {}): FieldDef => ({ name, type, label: [en, bn], ...o })
}

export const F = {
  text: mk('text'),
  long: (name: string, en: string, bn: string, o: Opt = {}): FieldDef => ({
    name,
    type: 'longtext',
    label: [en, bn],
    span: 4,
    ...o
  }),
  int: mk('int'),
  num: mk('number'),
  money: mk('money'),
  pct: mk('percent'),
  date: mk('date'),
  datetime: mk('datetime'),
  bool: mk('bool'),
  json: (name: string, en: string, bn: string, o: Opt = {}): FieldDef => ({
    name,
    type: 'json',
    label: [en, bn],
    hidden: true,
    ...o
  }),
  phone: mk('phone'),
  nid: mk('nid'),
  email: mk('email'),
  image: mk('image'),
  ref: (name: string, ref: string, en: string, bn: string, o: Opt = {}): FieldDef => ({
    name,
    type: 'ref',
    ref,
    label: [en, bn],
    index: true,
    ...o
  }),
  enum: (name: string, options: readonly string[], en: string, bn: string, o: Opt = {}): FieldDef => ({
    name,
    type: 'enum',
    options,
    label: [en, bn],
    ...o
  }),
  lines: (name: string, child: string, parentKey: string, en: string, bn: string, o: Opt = {}): FieldDef => ({
    name,
    type: 'lines',
    lines: child,
    parentKey,
    label: [en, bn],
    span: 4,
    ...o
  })
}

// Common fields
export const code = (o: Opt = {}) => F.text('code', 'Code / No.', 'কোড / নং', { list: true, index: true, ...o })
export const name = (o: Opt = {}) => F.text('name', 'Name', 'নাম', { required: true, list: true, ...o })
export const nameBn = () => F.text('name_bn', 'Name (Bangla)', 'নাম (বাংলা)')
export const notes = () => F.long('notes', 'Notes', 'মন্তব্য')
export const project = (o: Opt = {}) => F.ref('project_id', 'projects', 'Project', 'প্রকল্প', { list: true, ...o })
export const date = (o: Opt = {}) => F.date('date', 'Date', 'তারিখ', { required: true, list: true, index: true, ...o })
export const status = (options: readonly string[], def: string, o: Opt = {}) =>
  F.enum('status', options, 'Status', 'অবস্থা', { default: def, list: true, index: true, ...o })
export const amount = (o: Opt = {}) => F.money('amount', 'Amount', 'পরিমাণ (টাকা)', { required: true, list: true, ...o })
export const voucherRef = () => F.ref('voucher_id', 'vouchers', 'Voucher', 'ভাউচার', { readonly: true })
export const isActive = () => F.bool('is_active', 'Active', 'সক্রিয়', { default: true, list: true })
export const address = (n = 'address', en = 'Address', bn = 'ঠিকানা') => F.text(n, en, bn, { span: 2 })

export const PAY_METHODS = ['cash', 'cheque', 'bank_transfer', 'bkash', 'nagad', 'rocket', 'card', 'pay_order'] as const
export const payment = (): FieldDef[] => [
  F.enum('method', PAY_METHODS, 'Payment method', 'পরিশোধ পদ্ধতি', { required: true, default: 'cash', list: true }),
  F.ref('bank_account_id', 'bank_accounts', 'Cash / Bank account', 'নগদ / ব্যাংক হিসাব', { required: true }),
  F.text('cheque_no', 'Cheque no.', 'চেক নং'),
  F.date('cheque_date', 'Cheque date', 'চেকের তারিখ'),
  F.text('cheque_bank', 'Cheque bank', 'চেকের ব্যাংক'),
  F.text('trx_id', 'Transaction ID (bKash/Nagad/bank)', 'ট্রানজেকশন আইডি'),
  F.text('reference', 'Reference', 'রেফারেন্স')
]

export const A = {
  post: (when: readonly string[] = ['draft', 'approved']): ActionDef => ({
    id: 'post',
    label: ['Post', 'পোস্ট করুন'],
    when,
    permission: 'approve',
    confirm: ['Post this document? Ledger entries will be created and it can no longer be edited.', 'এই ডকুমেন্ট পোস্ট করবেন? লেজার এন্ট্রি তৈরি হবে এবং আর সম্পাদনা করা যাবে না।'],
    primary: true,
    icon: 'CheckmarkCircle'
  }),
  submit: (): ActionDef => ({
    id: 'submit',
    label: ['Submit for approval', 'অনুমোদনের জন্য পাঠান'],
    when: ['draft', 'rejected'],
    permission: 'edit',
    icon: 'Send',
    primary: true
  }),
  cancel: (when: readonly string[] = ['draft', 'pending_approval', 'approved']): ActionDef => ({
    id: 'cancel',
    label: ['Cancel document', 'বাতিল করুন'],
    when,
    permission: 'approve',
    confirm: ['Cancel this document?', 'এই ডকুমেন্ট বাতিল করবেন?'],
    icon: 'DismissCircle'
  }),
  reverse: (): ActionDef => ({
    id: 'reverse',
    label: ['Reverse posting', 'পোস্টিং রিভার্স'],
    when: ['posted'],
    permission: 'approve',
    confirm: ['Reverse this posting? A reversing voucher will be created.', 'পোস্টিং রিভার্স করবেন? একটি রিভার্সিং ভাউচার তৈরি হবে।'],
    icon: 'ArrowUndo'
  })
}
