import { emptyBudget, tabMonth } from './budget.js'

const value = cell => cell.value && typeof cell.value === 'object' && 'result' in cell.value ? cell.value.result : cell.value
const string = cell => cell.text.trim().slice(0, 160)
const amount = cell => {
  const result = value(cell)
  return typeof result === 'number' && Number.isFinite(result) && Math.abs(result) <= 999999999 ? Math.round(result * 100) : null
}

export async function parseWorkbook(bytes) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(bytes)
  const result = emptyBudget()

  for (const sheet of workbook.worksheets) {
    if (sheet.name.toLowerCase() === 'targets') {
      let group = ''
      sheet.eachRow((row, number) => {
        if (number === 1) return
        const title = string(row.getCell(1))
        const ratio = value(row.getCell(2))
        if (!title || /total assigned/i.test(title) || typeof ratio !== 'number' || ratio < 0 || ratio > 1) return
        const note = string(row.getCell(4))
        const raw = String(value(row.getCell(1)) ?? '')
        const isGroup = /\p{Extended_Pictographic}/u.test(raw.trim().slice(0, 2))
        if (isGroup) group = title
        result.targets.push({ id: 'target:' + number, title, group: isGroup ? '' : group, ratio, note, amount: amount(row.getCell(3)) })
      })
      continue
    }

    const date = tabMonth(sheet.name)
    if (!date.monthNumber) continue
    let header
    for (let r = 1; r <= Math.min(sheet.rowCount, 10) && !header; r++) {
      for (let c = 1; c <= 5; c++) {
        if (['item', 'cost', 'paid'].every((name, i) => string(sheet.getCell(r, c + i)).toLowerCase() === name)) {
          header = { row: r, col: c }
          break
        }
      }
    }
    if (!header) continue

    const hasDue = /due/.test(string(sheet.getCell(header.row, header.col + 3)).toLowerCase())
    for (let r = header.row + 1; r <= sheet.rowCount; r++) {
      const title = string(sheet.getCell(r, header.col))
      const cost = amount(sheet.getCell(r, header.col + 1))
      if (!title || cost === null || cost < 0 || /^(total|subtotal)\b/i.test(title)) continue
      const paid = string(sheet.getCell(r, header.col + 2)).toUpperCase()
      const dueCell = sheet.getCell(r, header.col + 3)
      const due = !hasDue ? '' : value(dueCell) instanceof Date ? value(dueCell).toISOString().slice(0, 10) : string(dueCell)
      result.bills.push({ id: 'bill:' + sheet.name + ':' + r, title, sheet: sheet.name, ...date, amount: cost, due,
        status: paid === 'Y' ? 'paid' : paid === 'N' ? 'unpaid' : 'unknown', category: '', transactionId: '' })
    }

    if (/^(recived|received)$/i.test(string(sheet.getCell('B1')))) {
      result.summaries.push({ id: 'summary:' + sheet.name, sheet: sheet.name, ...date, received: amount(sheet.getCell('B2')),
        paid: amount(sheet.getCell('C2')), unpaid: amount(sheet.getCell('D2')), balance: amount(sheet.getCell('E2')) })
    }
  }
  if (!result.bills.length && !result.targets.length) throw new Error('No supported monthly bill tables or Targets sheet found.')
  return result
}
