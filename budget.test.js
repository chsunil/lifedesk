import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { budgetTotals, emptyBudget, importBudget, parseBudgetBackup, parseFirebase, reconcile, tabMonth } from './src/budget.js'
import { parseWorkbook } from './src/budget-workbook.js'

const feb = '2026-02'
const bank = { amount: -2500, date: '2026-02-12', description: 'Housing payment', type: 'debit' }

test('imports workbook bill states, date precision, targets and original monthly summaries', async () => {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Feb 2026')
  sheet.addRows([['Total a List', 'Recived', 'Paid', 'Need To Pay', 'Balance'],
    ['', 8000, { formula: 'SUM(B4:B4)', result: 2500 }, 300, 5500],
    ['Item', 'Cost', 'Paid', 'due date'], ['EMI', 2500, 'Y', '15th'], ['Internet', 300, 'N'], ['Check', 500, '']])
  const undated = workbook.addWorksheet('April')
  undated.addRows([['Item', 'Cost', 'Paid'], ['Internet', 300, 'N']])
  const targets = workbook.addWorksheet('Targets')
  targets.addRows([['Category', '%', 'Amount', 'Notes'], ['Household', 0.2, 1600, 'Target']])
  const source = await parseWorkbook(await workbook.xlsx.writeBuffer())
  assert.deepEqual(source.bills.map(b => b.status), ['paid', 'unpaid', 'unknown', 'unpaid'])
  assert.equal(source.bills[0].due, '15th')
  assert.equal(source.bills[3].month, '')
  assert.equal(source.summaries[0].paid, 250000)
  assert.equal(source.targets[0].ratio, 0.2)
  assert.equal(tabMonth('Sept 22').month, '2022-09')
})

test('flags ambiguous duplicates, makes source reimports idempotent, and restores ledger data', () => {
  const firebase = parseFirebase({ transactions: { one: bank, two: { ...bank }, credit: {
    ...bank, amount: 9000, type: 'credit', description: 'Transfer received',
  } } })
  const workbook = emptyBudget()
  workbook.bills.push({ id: 'bill:Feb 2026:4', title: 'EMI', sheet: 'Feb 2026', monthNumber: '02', month: feb,
    amount: 250000, status: 'paid', due: '15th', category: '', transactionId: '' })
  const imported = importBudget(emptyBudget(), firebase, workbook)
  assert.equal(reconcile(imported).pairs.length, 1)
  assert.equal(reconcile(imported).matches.length, 2)
  const reviewed = structuredClone(imported)
  reviewed.transactions[0].kind = 'expense'
  reviewed.transactions[1].duplicateOf = reviewed.transactions[0].id
  reviewed.bills[0].transactionId = reviewed.transactions[0].id
  assert.deepEqual(importBudget(reviewed, firebase, workbook), reviewed)
  assert.deepEqual(reconcile(reviewed), { pairs: [], matches: [] })
  const totals = budgetTotals(reviewed, feb, 'INR')
  assert.equal(totals.expenses, 250000)
  assert.equal(totals.income, 0)
  assert.deepEqual(parseBudgetBackup(JSON.parse(JSON.stringify(reviewed))), reviewed)
  assert.throws(() => parseFirebase({ transactions: { bad: { ...bank, date: '2026-02-31' } } }))
})
