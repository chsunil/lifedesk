import { validDate } from './model.js'

const debit = '(?:debited|spent|paid|withdrawn|deducted)'
const amount = '(?:INR\\b|Rs\\.?|₹)\\s*((?:\\d{1,3}(?:,\\d{2})*,\\d{3}|\\d+)(?:\\.\\d{1,2})?)(?![\\d,]|\\.\\d)'
const amountBeforeDebit = new RegExp(`${amount}\\s+(?:was\\s+|has been\\s+)?\\b${debit}\\b`, 'ig')
const amountAfterDebit = new RegExp(`\\b${debit}\\s+(?:(?:by|with|of)\\s+)?${amount}`, 'ig')
const excluded = /\b(?:credited|received|refund(?:ed)?|revers(?:al|ed)|failed|declined|pending|scheduled|due|payable|otp|verification code)\b/i
const balance = /\b(?:(?:avl|avail|available|closing|remaining)\.?\s+(?:bal\b|balance\b)|balance\s*[:=])/i
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export function normalizeSms(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

function paymentDate(text) {
  const iso = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
  if (iso) return validDate(iso) ? iso : ''
  const match = text.match(/\b(\d{1,2})[-/ ](\d{1,2}|[a-z]{3,9})[-/ ](\d{4}|\d{2})\b/i)
  if (!match) return ''
  const [, day, rawMonth, rawYear] = match
  const month = /^\d+$/.test(rawMonth) ? Number(rawMonth) : months.indexOf(rawMonth.slice(0, 3).toLowerCase()) + 1
  const year = rawYear.length === 2 ? '20' + rawYear : rawYear
  const date = [year, String(month).padStart(2, '0'), day.padStart(2, '0')].join('-')
  return validDate(date) ? date : ''
}

export function parseDebitSms(text) {
  const compact = text.trim().replace(/\s+/g, ' ')
  if (!compact || compact.length > 2000) return null
  const transaction = compact.split(balance)[0]
  if (excluded.test(transaction)) return null
  const matches = [...transaction.matchAll(amountBeforeDebit), ...transaction.matchAll(amountAfterDebit)]
  if (matches.length !== 1) return null
  const [whole, fraction = ''] = matches[0][1].replaceAll(',', '').split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 999999999) return null
  const merchant = transaction.match(/\b(?:towards|merchant\s*[:=]|at)\s+([a-z][\w &.'@-]*?)(?=\s+(?:on|via|ref\b|txn\b|upi\b)|[,;]|\.\s|$)/i)?.[1]
  return { cents, date: paymentDate(transaction), note: merchant?.trim().replace(/\.$/, '').slice(0, 100) ?? '' }
}

export function duplicateSms(records, payment, defaultCurrency) {
  const payments = records.flatMap(record => record.payments ?? [])
  if (payments.some(item => item.smsFingerprint === payment.smsFingerprint)) return 'exact'
  if (payments.some(item => (item.currency ?? defaultCurrency) === 'INR' &&
    item.cents === payment.cents && item.date === payment.date)) return 'likely'
  return ''
}
