import assert from 'node:assert/strict'
import test from 'node:test'
import { dateKey, daysUntil, nextDue, totals, upcoming } from './src/model.js'

test('due dates use calendar days and preserve month-end and leap-day anchors', () => {
  assert.equal(dateKey(new Date(2026, 0, 9)), '2026-01-09')
  assert.equal(daysUntil('2026-03-09', '2026-03-07'), 2)
  assert.equal(nextDue('2026-01-31', 'monthly', '2026-01-31'), '2026-02-28')
  assert.equal(nextDue('2026-02-28', 'monthly', '2026-02-28', 31), '2026-03-31')
  assert.equal(nextDue('2024-02-29', 'yearly', '2027-03-01'), '2028-02-29')
  assert.equal(nextDue('2026-03-01', 'weekly', '2026-03-15'), '2026-03-22')
})

test('archived and completed records leave the calendar but retain expenses', () => {
  const records = [
    { title: 'A', due: '2026-10-02', completed: true, category: 'documents', payments: [{ cents: 101, date: '2026-09-01' }] },
    { title: 'B', due: '2026-09-03', archived: true, category: 'insurance', payments: [{ cents: 409, date: '2026-09-12' }, { cents: 99, date: '2025-09-12' }] },
    { title: 'C', due: '2026-09-12', category: 'vehicles' },
    { title: 'D', due: '2026-08-12', category: 'household' },
  ]
  assert.deepEqual(upcoming(records).map(record => record.title), ['D', 'C'])
  const summary = totals(records, 2026)
  assert.equal(summary.total, 510)
  assert.equal(summary.monthly[8], 510)
  assert.equal(summary.byCategory.insurance, 409)
})
