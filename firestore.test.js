import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchOldBudget, firestoreConfig } from './src/budget-firestore.js'
import { emptyBudget, importBudget, parseBudgetBackup } from './src/budget.js'

const uid = 'test-user'
const project = 'sms-budget-app'
const config = `projectId: "${project}", apiKey: "AIza${'a'.repeat(35)}"`
const str = stringValue => ({ stringValue })
const num = doubleValue => ({ doubleValue })
const doc = (collection, id, fields) => ({
  name: `projects/${project}/databases/(default)/documents/users/${uid}/${collection}/${id}`, fields,
})

test('reads the authenticated old account in pages and preserves month plans without uploading ledger data', async () => {
  const calls = []
  const legacy = doc('transactions', 'txn1', {
    type: str('debit'), amount: num(900.5), date: { timestampValue: '2026-01-31T20:30:00Z' },
    merchant: str('Example'), category: str('fixed_costs'), smsRaw: str('Sensitive original message'),
  })
  const income = doc('transactions', 'txn2', {
    type: str('credit'), amount: num(80000), date: str('2026-02-01'), category: str('internal_transfer'),
  })
  const plan = doc('budgets', '2026-02', {
    income: num(88500), categories: { arrayValue: { values: [{ mapValue: { fields: { name: str('Fixed Costs'), limit: num(48675) } } }] } },
  })
  const fake = async (url, options) => {
    const endpoint = new URL(url)
    calls.push({ path: endpoint.pathname, method: options.method ?? 'GET' })
    if (endpoint.hostname === 'identitytoolkit.googleapis.com') {
      assert.equal(JSON.parse(options.body).email, 'test@example.test')
      return Response.json({ localId: uid, idToken: 'mock-token' })
    }
    assert.equal(options.headers.Authorization, 'Bearer mock-token')
    assert.equal(options.body, undefined)
    assert.match(endpoint.pathname, new RegExp('/users/' + uid + '/'))
    assert.equal(endpoint.searchParams.getAll('mask.fieldPaths').includes('smsRaw'), false)
    if (endpoint.pathname.endsWith('/budgets')) return Response.json({ documents: [plan] })
    return Response.json(endpoint.searchParams.get('pageToken')
      ? { documents: [income] } : { documents: [legacy], nextPageToken: 'page2' })
  }
  const { imported, skipped } = await fetchOldBudget(config, 'test@example.test', 'test-password', fake)
  assert.equal(calls.filter(c => c.method === 'POST').length, 1)
  assert.equal(calls.length, 4)
  assert.equal(skipped, 0)
  assert.equal(imported.transactions[0].date, '2026-02-01')
  assert.equal(imported.transactions[0].amount, 90050)
  assert.equal(imported.transactions[1].kind, 'transfer')
  assert.equal(imported.cloudPlans[0].income, 8850000)
  assert.equal(imported.cloudPlans[0].groups[0].limit, 4867500)
  assert.doesNotMatch(JSON.stringify(imported), /Sensitive original message|mock-token|test-password/)
  const merged = importBudget(emptyBudget(), imported)
  assert.deepEqual(importBudget(merged, imported), merged)
  assert.deepEqual(parseBudgetBackup(merged), merged)
})

test('rejects unrelated configurations and restores backups created before Firestore import', () => {
  assert.throws(() => firestoreConfig(config.replace(project, 'unrelated-project')))
  const apiKey = 'AIza' + 'a'.repeat(35)
  assert.equal(firestoreConfig(JSON.stringify({ projectId: project, apiKey })), apiKey)
  const older = emptyBudget()
  delete older.cloudPlans
  assert.deepEqual(parseBudgetBackup(older).cloudPlans, [])
})
test('recovers explicit legacy values and reports the reasons for remaining exclusions', async () => {
  const { firestoreImport } = await import('./src/budget-firestore.js')
  const entry = { amount: str('1,25,000.50'), type: str(' DR '), month: str('2026-02') }
  const result = firestoreImport(uid, [
    doc('transactions','legacy',entry),
    doc('transactions','zero',{ ...entry, amount:num(0) }),
    doc('transactions','unknown',{ ...entry, type:str('unknown') }),
    doc('transactions','invalid',{ ...entry, month:str('2026-99') }),
    doc('transactions','other',{ ...entry, userId:str('another-account') }),
    doc('transactions','badamount',{ ...entry, amount:str('1,2,3') }),
  ], [])
  assert.equal(result.imported.transactions[0].amount, 12500050)
  assert.equal(result.imported.transactions[0].date, '')
  assert.equal(result.imported.transactions[0].month, '2026-02')
  assert.equal(result.monthOnly, 1)
  assert.equal(result.skipped, 5)
  assert.deepEqual(Object.values(result.reasons), [1,1,1,1,1])
  assert.deepEqual(parseBudgetBackup(result.imported), result.imported)
})
