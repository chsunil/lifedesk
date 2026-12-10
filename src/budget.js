import { validDate } from './model.js'

export const budgetCategories = ['Food & Dining', 'Groceries', 'Transportation', 'Fuel', 'Utilities', 'Shopping',
  'Entertainment', 'Health', 'Education', 'Bills & Subscriptions', 'Investments', 'Miscellaneous']
export const emptyBudget = () => ({ transactions: [], bills: [], targets: [], summaries: [], mappings: [], rules: [], categories: [], decisions: [], cloudPlans: [] })
const text = v => typeof v === 'string' ? v.trim().slice(0, 160) : ''
const ruleValue = v => {
  const encoded = JSON.stringify(v)
  return encoded && encoded.length <= 4096 ? encoded : ''
}
const monthKey = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v)
const cents = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 999999999 ? Math.round(v * 100) : null
const types = ['debit', 'credit']
const currencies = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD']
const dateMonths = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']

export function tabMonth(name) {
  const match = name.trim().match(/^([a-z]+)(?:\s+(\d{2}|\d{4}))?$/i)
  if (!match) return { month: '', monthNumber: '' }
  const index = dateMonths.indexOf(match[1].slice(0, 3).toLowerCase())
  if (index < 0) return { month: '', monthNumber: '' }
  const monthNumber = String(index + 1).padStart(2, '0')
  const year = match[2]?.length === 2 ? '20' + match[2] : match[2]
  return { month: year ? year + '-' + monthNumber : '', monthNumber }
}

export function parseFirebase(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Choose a Firebase JSON export.')
  const full = Object.hasOwn(data, 'transactions')
  const source = full ? data.transactions : data
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('The Firebase transactions node is missing.')
  const result = emptyBudget()
  for (const [key, value] of Object.entries(source)) {
    const amount = cents(value?.amount)
    if (!key || key.length > 200 || amount === null || amount === 0 || !types.includes(value?.type) || !validDate(value.date)) {
      throw new Error('A Firebase transaction has an unsupported ID, amount, date, or type.')
    }
    result.transactions.push({ id: 'firebase:' + key, source: 'firebase', amount: Math.abs(amount), currency: 'INR',
      date: value.date, month: value.date.slice(0, 7), type: value.type, title: text(value.description) || 'Imported transaction',
      category: text(value.categoryName) || 'Miscellaneous', kind: 'unclassified', recordId: '' })
  }
  if (full) {
    const read = name => Object.entries(data[name] ?? {}).filter(([key, value]) => key.length <= 200 && value && typeof value === 'object')
    result.categories = read('categories').map(([id, v]) => ({ id, name: text(v.name ?? v.category), subcategory: text(v.subcategory), limit: cents(v.budgetLimit) })).filter(c => c.name)
    result.mappings = read('merchant_mappings').map(([id, v]) => ({ id, merchant: text(v.merchantName), pattern: text(v.pattern), category: text(v.categoryName) })).filter(m => m.merchant && m.category)
    result.rules = read('smartRules').map(([id, v]) => ({ id, name: text(v.name), enabled: v.enabled === true,
      condition: ruleValue(v.condition), action: ruleValue(v.action) })).filter(r => r.name && r.condition && r.action)
  }
  return result
}

export function importBudget(current, ...sources) {
  const next = emptyBudget()
  for (const key of Object.keys(next)) {
    const values = new Map((current[key] ?? []).map(value => [value.id, value]))
    for (const source of sources) {
      for (const value of source[key]) {
        if (!values.has(value.id) || key === 'cloudPlans') values.set(value.id, value)
      }
    }
    next[key] = [...values.values()]
  }
  return next
}

export function conflictId(bill, transaction) {
  return JSON.stringify([bill, transaction].sort())
}
const normalized = value => value.trim().replace(/\s+/g, ' ').toLowerCase()

export function reconcile(budget) {
  const decisions = new Set(budget.decisions.map(item => item.id))
  const transactions = budget.transactions.filter(t => !t.duplicateOf)
  const pairs = []
  const groups = new Map()
  for (const tx of transactions) {
    if (!['firebase', 'firestore'].includes(tx.source) || !tx.date) continue
    const k = JSON.stringify([tx.date, tx.type, tx.currency, tx.amount, normalized(tx.title)])
    const group = groups.get(k) ?? []
    for (const previous of group) {
      const id = conflictId(previous.id, tx.id)
      if (!decisions.has(id)) pairs.push({ id, first: previous, second: tx })
    }
    group.push(tx)
    groups.set(k, group)
  }
  const linked = new Set(budget.bills.map(bill => bill.transactionId).filter(Boolean))
  const matches = []
  const byMonthAmount = new Map()
  for (const transaction of transactions) {
    if (transaction.currency !== 'INR' || transaction.type !== 'debit' || transaction.source === 'workbook' || linked.has(transaction.id) ||
      !['expense', 'unclassified'].includes(transaction.kind)) continue
    const key = transaction.month + ':' + transaction.amount
    const candidates = byMonthAmount.get(key) ?? []
    candidates.push(transaction)
    byMonthAmount.set(key, candidates)
  }
  for (const bill of budget.bills) {
    if (bill.status !== 'paid' || !bill.month || bill.transactionId || bill.amount <= 0) continue
    for (const tx of byMonthAmount.get(bill.month + ':' + bill.amount) ?? []) {
      const id = conflictId(bill.id, tx.id)
      if (!decisions.has(id)) matches.push({ id, bill, transaction: tx })
    }
  }
  return { pairs, matches }
}

export function budgetTotals(budget, month, currency) {
  const transactions = budget.transactions.filter(t => t.month === month && t.currency === currency && !t.duplicateOf)
  const bills = currency === 'INR' ? budget.bills.filter(b => b.month === month) : []
  return {
    income: transactions.filter(t => t.kind === 'income').reduce((sum, t) => sum + t.amount, 0),
    expenses: transactions.filter(t => t.kind === 'expense').reduce((sum, t) => sum + t.amount, 0),
    unclassified: transactions.filter(t => t.kind === 'unclassified').length,
    workbookPaid: bills.filter(b => b.status === 'paid').reduce((sum,b) => sum + b.amount, 0),
    workbookUnpaid: bills.filter(b => b.status === 'unpaid').reduce((sum,b) => sum + b.amount, 0),
  }
}

export function parseBudgetBackup(data) {
  const fail = () => { throw new Error('This backup contains an invalid Budget ledger.') }
  const shape = emptyBudget()
  if (!data || typeof data !== 'object') fail()
  for (const key of Object.keys(shape)) {
    if (key === 'cloudPlans' && data[key] === undefined) continue
    if (!Array.isArray(data[key]) || data[key].length > 50000) fail()
    const ids = new Set()
    for (const value of data[key]) {
      if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id || value.id.length > 500 || ids.has(value.id)) fail()
      ids.add(value.id)
    }
    shape[key] = data[key]
  }
  const label = v => typeof v === 'string' && v.length <= 200
  const amount = v => Number.isSafeInteger(v) && v >= 0 && v <= 99999999900
  const optionalAmount = v => v === null || amount(v)
  const month = v => typeof v === 'string' && monthKey(v)
  for (const t of shape.transactions) {
    if (!label(t.title) || !label(t.category) || !label(t.recordId) || !amount(t.amount) || !t.amount || !month(t.month) ||
      !currencies.includes(t.currency) || !types.includes(t.type) || !['expense','income','transfer','refund','unclassified'].includes(t.kind) ||
      !['manual','firebase','firestore','workbook','lifedesk'].includes(t.source) || (t.date !== '' && (!validDate(t.date) || t.date.slice(0, 7) !== t.month)) ||
      (t.duplicateOf !== undefined && typeof t.duplicateOf !== 'string')) fail()
  }
  for (const b of shape.bills) if (!label(b.title) || !label(b.sheet) || !label(b.due) || !label(b.category) ||
    typeof b.transactionId !== 'string' || !amount(b.amount) || !['paid','unpaid','unknown'].includes(b.status) ||
    !/^(0[1-9]|1[0-2])$/.test(b.monthNumber) || (b.month !== '' && !month(b.month))) fail()
  for (const t of shape.targets) if (!label(t.title) || !label(t.group) || !label(t.note) || !optionalAmount(t.amount) ||
    (t.ratio !== null && (!Number.isFinite(t.ratio) || t.ratio < 0 || t.ratio > 1))) fail()
  for (const s of shape.summaries) if (!label(s.sheet) || (s.month !== '' && !month(s.month)) ||
    !optionalAmount(s.received) || !optionalAmount(s.paid) || !optionalAmount(s.unpaid) ||
    (s.balance !== null && !Number.isSafeInteger(s.balance))) fail()
  for (const c of shape.categories) if (!label(c.name) || !label(c.subcategory) || !optionalAmount(c.limit)) fail()
  for (const m of shape.mappings) if (!label(m.merchant) || !label(m.pattern) || !label(m.category)) fail()
  for (const r of shape.rules) if (!label(r.name) || typeof r.enabled !== 'boolean' ||
    ![r.condition, r.action].every(v => typeof v === 'string' && v.length <= 4096)) fail()
  for (const plan of shape.cloudPlans) {
    if (!month(plan.month) || !optionalAmount(plan.income) || !Array.isArray(plan.groups) || plan.groups.length > 100) fail()
    for (const group of plan.groups) {
      if (!group || !label(group.title) || !optionalAmount(group.limit) || !Array.isArray(group.items) || group.items.length > 100 ||
        !group.items.every(item => item && label(item.title) && optionalAmount(item.limit))) fail()
    }
  }
  return shape
}
export function withLibraryPayments(budget, records, currency) {
  const transactions = records.filter(record => !record.demo).flatMap(record =>
    (record.payments ?? []).map(payment => ({ id: 'library:' + record.id + ':' + payment.id, source: 'lifedesk',
      amount: payment.cents, currency: payment.currency ?? currency, date: payment.date, month: payment.date.slice(0, 7),
      type: 'debit', title: payment.note || record.title, category: '', kind: 'expense', recordId: record.id })))
  return { ...budget, transactions: [...budget.transactions, ...transactions] }
}
