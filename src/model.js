export const categories = {
  documents: { name: 'Documents', singular: 'Document', description: 'Passports, licences & certificates', icon: 'document-text-outline', date: 'Expiry date' },
  warranties: { name: 'Warranties', singular: 'Warranty', description: 'Products, receipts & cover', icon: 'ribbon-outline', date: 'Warranty ends' },
  insurance: { name: 'Insurance', singular: 'Policy', description: 'Policies, premiums & renewals', icon: 'shield-checkmark-outline', date: 'Renewal date' },
  vehicles: { name: 'Vehicles', singular: 'Vehicle record', description: 'Service, registration & upkeep', icon: 'car-sport-outline', date: 'Next due date' },
  household: { name: 'Household', singular: 'Household task', description: 'Chores, services & bills', icon: 'home-outline', date: 'Due date' },
}

export const views = {
  home: ['Home', 'grid-outline'],
  library: ['Library', 'albums-outline'],
  calendar: ['Calendar', 'calendar-outline'],
  budget: ['Budget', 'wallet-outline'],
  insights: ['Insights', 'trending-up-outline'],
}

export function dateKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, i) => String(part).padStart(i ? 2 : 4, '0')).join('-')
}

export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= '1900-01-01' && value <= '9998-12-31' && dateKey(new Date(value + 'T12:00:00')) === value
}

export function shiftDay(key, days) {
  const date = new Date(key + 'T12:00:00')
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

export function daysUntil(key, from = dateKey()) {
  return Math.round((Date.parse(key) - Date.parse(from)) / 86400000)
}

export function nextDue(key, repeat, today = dateKey(), anchor = Number(key.slice(8))) {
  if (repeat === 'weekly') return shiftDay(key, 7 * Math.max(1, Math.floor(daysUntil(today, key) / 7) + 1))
  const [year, month] = key.split('-').map(Number)
  const step = repeat === 'yearly' ? 12 : 1
  let offset = step
  while (true) {
    const last = new Date(year, month - 1 + offset + 1, 0).getDate()
    const next = dateKey(new Date(year, month - 1 + offset, Math.min(last, anchor), 12))
    if (next > today) return next
    offset += step
  }
}

export function upcoming(records) {
  return records.filter(record => record.due && !record.completed && !record.archived)
    .sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title))
}

export function totals(records, year, currency, defaultCurrency) {
  const monthly = Array(12).fill(0)
  const byCategory = Object.fromEntries(Object.keys(categories).map(key => [key, 0]))
  let count = 0
  for (const record of records) {
    for (const payment of record.payments ?? []) {
      if (!payment.date.startsWith(year + '-')) continue
      if (currency && (payment.currency ?? defaultCurrency) !== currency) continue
      count++
      monthly[Number(payment.date.slice(5, 7)) - 1] += payment.cents
      byCategory[record.category] += payment.cents
    }
  }
  return { monthly, byCategory, count, total: monthly.reduce((sum, amount) => sum + amount, 0) }
}
