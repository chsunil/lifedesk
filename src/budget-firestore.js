import { emptyBudget } from './budget.js'
import { validDate } from './model.js'

const project = 'sms-budget-app'
const authEndpoint = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword'
const root = 'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents'
const clean = value => typeof value === 'string' ? value.trim().slice(0, 160) : ''
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
const formatDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
const money = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 999999999 ? Math.round(Math.abs(value) * 100) : null
const skipLabels = {
  zero: 'Zero-value transactions', amount: 'Missing or invalid amounts', direction: 'Unrecognized debit or credit direction',
  date: 'Missing or invalid dates and months', owner: 'Account mismatch', plan: 'Invalid monthly plan dates',
}

function transactionAmount(amount) {
  if (typeof amount === 'string') {
    const text = amount.trim()
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(text)) return null
    return money(Number(text.replaceAll(',', '')))
  }
  return money(amount)
}

export function firestoreConfig(text) {
  const field = name => text.match(new RegExp('\\b' + name + '["\']?\\s*:\\s*["\']([^"\']+)["\']'))?.[1]
  const apiKey = field('apiKey')
  if (field('projectId') !== project || !/^AIza[\w-]{35}$/.test(apiKey ?? '')) {
    throw new Error('Choose the original SMS Budget app Firebase environment file for sms-budget-app.')
  }
  return apiKey
}

function value(field) {
  if (!field) return undefined
  if ('mapValue' in field) return fields(field.mapValue.fields)
  if ('arrayValue' in field) return (field.arrayValue.values ?? []).map(value)
  if ('integerValue' in field) return Number(field.integerValue)
  return field.doubleValue ?? field.stringValue ?? field.timestampValue ?? field.booleanValue
}
const fields = input => Object.fromEntries(Object.entries(input ?? {}).map(([key, field]) => [key, value(field)]))

function documentId(document, uid, collection) {
  const path = 'projects/' + project + '/databases/(default)/documents/users/' + uid + '/' + collection + '/'
  const id = typeof document?.name === 'string' && document.name.startsWith(path) ? document.name.slice(path.length) : ''
  if (!id || id.includes('/') || id.length > 220) throw new Error('Firestore returned an unexpected document path.')
  return id
}

export function firestoreImport(uid, transactions, budgets) {
  const imported = emptyBudget()
  let skipped = 0
  let monthOnly = 0
  const reasons = {}
  function skip(reason) {
    skipped++
    const label = skipLabels[reason]
    reasons[label] = (reasons[label] ?? 0) + 1
  }
  for (const document of transactions) {
    const id = documentId(document, uid, 'transactions')
    const item = fields(document.fields)
    const amount = transactionAmount(item.amount)
    const direction = typeof item.type === 'string' ? item.type.trim().toLowerCase() : ''
    const type = direction === 'dr' ? 'debit' : direction === 'cr' ? 'credit' : direction
    let date = item.date
    if (typeof date === 'string' && date.includes('T') && !Number.isNaN(Date.parse(date))) {
      const parts = Object.fromEntries(formatDate.formatToParts(new Date(date)).map(part => [part.type, part.value]))
      date = [parts.year, parts.month, parts.day].join('-')
    }
    if (item.userId && item.userId !== uid) { skip('owner'); continue }
    if (amount === null) { skip('amount'); continue }
    if (amount === 0) { skip('zero'); continue }
    if (!['debit', 'credit'].includes(type)) { skip('direction'); continue }
    if (!validDate(date)) date = ''
    const month = date ? date.slice(0, 7) : item.month
    if (typeof month !== 'string' || !monthPattern.test(month)) { skip('date'); continue }
    if (!date) monthOnly++
    const kind = item.category === 'internal_transfer' ? 'transfer' : type === 'credit'
      ? (item.category === 'income' ? 'income' : 'unclassified')
      : ['savings', 'uncategorized', undefined, ''].includes(item.category) ? 'unclassified' : 'expense'
    imported.transactions.push({ id: 'firestore:' + uid + ':' + id, source: 'firestore', amount, date, month,
      title: clean(item.merchant) || clean(item.subcategory) || 'Firestore transaction', category: clean(item.subcategory ?? item.category),
      type, kind, currency: 'INR', recordId: '' })
  }
  for (const document of budgets) {
    const id = documentId(document, uid, 'budgets')
    const item = fields(document.fields)
    const month = item.month || id
    if (item.userId && item.userId !== uid) { skip('owner'); continue }
    if (typeof month !== 'string' || !monthPattern.test(month)) { skip('plan'); continue }
    const groups = Array.isArray(item.categories) ? item.categories.slice(0, 100).map(group => ({
      title: clean(group?.name), limit: money(group?.limit),
      items: Array.isArray(group?.subcategories) ? group.subcategories.slice(0, 100).map(child => ({
        title: clean(child?.name), limit: money(child?.limit),
      })).filter(child => child.title) : [],
    })).filter(group => group.title) : []
    imported.cloudPlans.push({ id: 'firestore-plan:' + uid + ':' + id, month, income: money(item.income), groups })
  }
  return { imported, skipped, reasons, monthOnly }
}

async function request(url, options, fetcher, message) {
  let response
  try {
    response = await fetcher(url, { ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(25000) })
  } catch { throw new Error('Firebase could not be reached. Check your connection and try again.') }
  if (!response.ok) throw new Error(message)
  return response.json()
}

export async function fetchOldBudget(config, email, password, fetcher = fetch) {
  const apiKey = firestoreConfig(config)
  const session = await request(authEndpoint + '?key=' + encodeURIComponent(apiKey), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  }, fetcher, 'Could not sign in. Use the old app’s existing email and password account.')
  return fetchOldBudgetSession({ uid: session.localId, idToken: session.idToken }, fetcher)
}

export async function fetchOldBudgetSession({ uid, idToken }, fetcher = fetch) {
  if (typeof uid !== 'string' || !/^[\w-]{1,128}$/.test(uid) || typeof idToken !== 'string') {
    throw new Error('Firebase did not return an authenticated user.')
  }
  async function list(collection, allowedFields) {
    const documents = []
    let pageToken
    const seen = new Set()
    do {
      const params = new URLSearchParams({ pageSize: '200' })
      for (const key of allowedFields) params.append('mask.fieldPaths', key)
      if (pageToken) params.set('pageToken', pageToken)
      const page = await request(root + '/users/' + encodeURIComponent(uid) + '/' + collection + '?' + params, {
        headers: { Authorization: 'Bearer ' + idToken },
      }, fetcher, 'Firestore denied access or the old app collection is unavailable. Check the account and project configuration.')
      documents.push(...(page.documents ?? []))
      pageToken = page.nextPageToken
      if (pageToken && (seen.has(pageToken) || documents.length >= 10000 || seen.size >= 50)) {
        throw new Error('The history is too large to preview in one import.')
      }
      seen.add(pageToken)
    } while (pageToken)
    return documents
  }
  const [transactions, budgets] = await Promise.all([
    list('transactions', ['userId','amount','type','date','month','category','subcategory','merchant']),
    list('budgets', ['userId','month','income','categories']),
  ])
  return firestoreImport(uid, transactions, budgets)
}
