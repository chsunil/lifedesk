import assert from 'node:assert/strict'
import test from 'node:test'
import { totals } from './src/model.js'
import { duplicateSms, normalizeSms, parseDebitSms } from './src/sms.js'

test('parses INR debits without using the balance as the transaction amount', () => {
  assert.deepEqual(parseDebitSms('Rs. 1,23,456.70 debited at City Garage on 03-Dec-26. Avl Bal INR 4,991'), {
    cents: 12345670, date: '2026-12-03', note: 'City Garage',
  })
  assert.deepEqual(parseDebitSms('Your account was debited by INR 500.5 towards Water Bill on 2026-12-04'), {
    cents: 50050, date: '2026-12-04', note: 'Water Bill',
  })
  assert.deepEqual(parseDebitSms('₹500 spent. Available balance ₹1,000'), { cents: 50000, date: '', note: '' })
  assert.equal(parseDebitSms('Rs 20 debited on 31/02/26').date, '')
})

test('only proposes identifiable completed INR debits', () => {
  for (const text of [
    'INR 50 credited to account',
    'INR 50 debited and INR 20 credited',
    'INR 50 due on 01-Dec-26',
    'INR 50 debit scheduled for tomorrow',
    'Rs 50 paid, transaction failed',
    'OTP 123456 for INR 50 paid',
    'INR 1,00 debited',
    'INR 25.123 paid',
    'USD 25 paid',
    'INR 25 paid. INR 50 paid.',
  ]) assert.equal(parseDebitSms(text), null, text)
})

test('detects duplicate imports across records and keeps currencies separate in Insights', () => {
  const payment = { cents: 500, date: '2026-12-01', currency: 'INR', smsFingerprint: 'fingerprint' }
  const records = [{ category: 'vehicles', payments: [payment, { cents: 500, date: '2026-12-01' }] }]
  assert.equal(normalizeSms('  INR  5.00\nDebited  '), 'inr 5.00 debited')
  assert.equal(duplicateSms(records, { ...payment, date: '2026-12-02' }, 'USD'), 'exact')
  assert.equal(duplicateSms(records, { ...payment, smsFingerprint: 'different' }, 'USD'), 'likely')
  assert.equal(duplicateSms(records, { ...payment, cents: 600, smsFingerprint: 'different' }, 'USD'), '')
  assert.equal(duplicateSms(records, { ...payment, smsFingerprint: 'different' }, 'EUR'), 'likely')
  assert.equal(totals(records, 2026, 'INR', 'USD').total, 500)
  assert.equal(totals(records, 2026, 'USD', 'USD').count, 1)
  assert.equal(totals(records, 2026, 'INR', 'INR').total, 1000)
})
