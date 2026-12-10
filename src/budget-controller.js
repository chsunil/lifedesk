import { Capacitor, registerPlugin } from '@capacitor/core'
import { budgetScreen, transactionFields } from './budget-ui.js'
import { budgetCategories, emptyBudget, importBudget, parseFirebase, reconcile, withLibraryPayments } from './budget.js'
import { validDate } from './model.js'

const googleAuth = registerPlugin('BudgetGoogleAuth')

export function budgetController(ui) {
  const { getState, commit, modal, dialog, primary, heading, escape, money, toast, today, render } = ui
  const current = () => getState().budget ?? emptyBudget()
  const ledger = () => withLibraryPayments(current(), getState().records, getState().currency)
  const save = (budget, after) => commit({ ...getState(), budget }, after, false)
  const set = (list, item) => list.map(value => value.id === item.id ? item : value)
  let month = today().slice(0, 7)
  let currency = 'INR'
  let tab = 'transactions'
  let preview

  function importModal() {
    preview = undefined
    modal('Import budget history', `<form id="budget-import-form">
      <p class="form-note">Select your Firebase transaction export, your Excel workbook, or both. Review the results before saving.</p>
      <label class="upload"><span>Firebase JSON</span><input aria-label="Firebase JSON" name="firebase" type="file" accept=".json,application/json"></label>
      <label class="upload"><span>Expenses workbook</span><input aria-label="Expenses workbook" name="workbook" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
      <button type="submit" class="primary full">Preview import</button></form>
      <div class="section-heading"><h3>Old SMS Budget app</h3></div>
      ${primary('budget-connect-firestore', 'Pull from Firestore')}`)
  }

  function connectFirestore() {
    preview = undefined
    modal('Pull from old Budget app', `${Capacitor.isNativePlatform() ? `<div class="settings-block">
      <p>Choose the same Google account you used in the old Budget app.</p>
      ${primary('budget-google-firestore', 'Sign in with Google')}
      </div>` : ''}<form id="budget-firestore-form">
      <p class="form-note">Connect to sms-budget-app with the same email and password. Review your account’s transactions and monthly plans before importing. Credentials are used for this pull only.</p>
      <label>Firebase environment file<input name="config" type="file" accept=".ts,.json" required aria-describedby="budget-firebase-file"></label>
      <small id="budget-firebase-file" class="form-note">Choose environment.prod.ts from the old app.</small>
      <label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <p class="form-note">This connection supports existing email and password accounts.</p>
      <button type="submit" class="primary full">Preview Firestore data</button></form>`)
  }

  async function previewFirestore(form) {
    const file = form.get('config')
    if (!file.size || file.size > 128000) throw new Error('Choose the original Firebase environment file.')
    const config = await file.text()
    const { fetchOldBudget } = await import('./budget-firestore.js')
    showFirestorePreview(await fetchOldBudget(config, form.get('email').trim(), form.get('password')))
  }

  async function previewGoogleFirestore() {
    const { fetchOldBudgetSession } = await import('./budget-firestore.js')
    let session
    try { session = await googleAuth.signIn() } catch (error) {
      if (error?.code === 'CANCELLED') return
      throw error
    }
    showFirestorePreview(await fetchOldBudgetSession(session))
  }

  function showFirestorePreview({ imported, skipped, reasons, monthOnly }) {
    if (!dialog.open) return
    const before = current()
    preview = importBudget(before, imported)
    const added = preview.transactions.length - before.transactions.length
    const changes = JSON.stringify(before.cloudPlans ?? []) !== JSON.stringify(preview.cloudPlans)
    const result = reconcile(withLibraryPayments(preview, getState().records, getState().currency))
    const latest = imported.transactions.reduce((date, item) => item.date > date ? item.date : date, '')
    modal('Review Firestore import', `<dl><div><dt>Transactions returned</dt><dd>${imported.transactions.length} · ${added} new</dd></div>
      ${latest ? `<div><dt>Latest transaction date</dt><dd>${latest}</dd></div>` : ''}
      <div><dt>Monthly plans returned</dt><dd>${imported.cloudPlans.length}</dd></div>
      <div><dt>Ledger matches to review</dt><dd>${result.pairs.length} possible duplicates · ${result.matches.length} possible bill payments</dd></div>
      ${monthOnly ? `<div><dt>Imported with month only</dt><dd>${monthOnly} entries have no confirmed transaction day.</dd></div>` : ''}
      ${skipped ? `<div><dt>Entries excluded from this import</dt><dd>${skipped} total${Object.entries(reasons).map(([label, count]) => `<br>${escape(label)} · ${count}`).join('')}</dd></div>` : ''}</dl>
      ${added || changes ? primary('budget-save-import', 'Import to Budget') : '<p>No new transactions or plan changes were returned.</p>'}`)
  }

  async function previewImport(form) {
    const firebase = form.get('firebase')
    const workbook = form.get('workbook')
    if (!firebase.size && !workbook.size) throw new Error('Choose a Firebase export or workbook.')
    if (firebase.size > 5_000_000 || workbook.size > 5_000_000) throw new Error('Each import file must be under 5 MB.')
    const inputs = []
    if (firebase.size) {
      let json
      try { json = JSON.parse((await firebase.text()).replace(/^\uFEFF/, '')) } catch { throw new Error('Could not read the Firebase JSON export.') }
      inputs.push(parseFirebase(json))
    }
    if (workbook.size) {
      const { parseWorkbook } = await import('./budget-workbook.js')
      inputs.push(await parseWorkbook(await workbook.arrayBuffer()))
    }
    if (!dialog.open) return
    const before = current()
    preview = importBudget(before, ...inputs)
    const result = reconcile(withLibraryPayments(preview, getState().records, getState().currency))
    const newItems = key => preview[key].length - before[key].length
    const sourceTransactions = inputs.reduce((sum, input) => sum + input.transactions.length, 0)
    const newTransactions = preview.transactions.slice(before.transactions.length)
    const beforeSet = new Set(before.bills.map(b=>b.id))
    const newBills = preview.bills.filter(b=>!beforeSet.has(b.id))
    const amounts = newTransactions.reduce((values, t) => ({ ...values, [t.type]: values[t.type] + t.amount }), { debit: 0, credit: 0 })
    const changed = Object.keys(before).some(key => newItems(key) > 0)
    modal('Review budget import', `<dl><div><dt>New Firebase transactions</dt><dd>${newItems('transactions')} · ${sourceTransactions - newItems('transactions')} already imported</dd></div>
      <div><dt>New Firebase amounts before review</dt><dd>${money(amounts.debit,'INR')} debits · ${money(amounts.credit,'INR')} credits</dd></div>
      <div><dt>New workbook bills and targets</dt><dd>${newItems('bills')} bills · ${newItems('targets')} targets</dd></div>
      <div><dt>Workbook rows needing details</dt><dd>${newBills.filter(b=>b.status==='unknown').length} with unknown status · ${new Set(newBills.filter(b=>!b.month).map(b=>b.sheet)).size} tabs without a year</dd></div>
      <div><dt>Ledger matches to review</dt><dd>${result.pairs.length} possible duplicates · ${result.matches.length} possible bill payments</dd></div>
      <div><dt>New Firebase category data</dt><dd>${newItems('categories')} entries · ${newItems('mappings')} mappings · ${newItems('rules')} smart rules retained for review</dd></div></dl>
      ${changed ? primary('budget-save-import', 'Import to Budget') : '<p>These files contain no new entries.</p>'}`)
  }

  function editTransaction(tx) {
    if (tx?.source === 'lifedesk') {
      modal('LifeDesk expense', `<dl><div><dt>Description</dt><dd>${escape(tx.title)}</dd></div><div><dt>Amount</dt><dd>${money(tx.amount,tx.currency)}</dd></div></dl>
        <p>Manage this payment from its linked record in Library.</p><div class="sheet-actions">${primary('detail','Open linked record',tx.recordId)}</div>`)
      return
    }
    modal(tx ? 'Review transaction' : 'Add transaction', `<form id="budget-transaction-form" data-id="${escape(tx?.id ?? '')}">
      ${transactionFields(tx ?? { date: today(), currency, amount: 0 }, getState().records, currency, escape, current().categories.map(c=>c.name))}
      <button type="submit" class="primary full">Save transaction</button></form>`)
    if (!tx) dialog.querySelector('[name=amount]').value = ''
  }

  function editBill(bill) {
    const linked = ledger().transactions.find(t => t.id === bill.transactionId && !t.duplicateOf)
    const options = current().categories.map(c=>c.name)
    modal('Workbook bill', `<form id="budget-bill-form" data-id="${escape(bill.id)}">
      <p>${escape(bill.title)} · ${escape(bill.sheet)} · ${money(bill.amount, 'INR')}</p>
      ${bill.due ? `<p class="form-note">Workbook due date ${escape(bill.due)}</p>` : ''}
      <label>Payment status<select name="status">${['paid','unpaid','unknown'].map(status=>`<option ${status === bill.status ? 'selected' : ''}>${status}</option>`).join('')}</select></label>
      <label>Category<select name="category"><option value="">Choose a category</option>${[...new Set([...budgetCategories,...options,bill.category].filter(Boolean))].map(category=>`
        <option ${category === bill.category ? 'selected' : ''}>${escape(category)}</option>`).join('')}</select></label>
      ${linked ? `<p class="form-note">Linked to ${escape(linked.title)} · ${escape(linked.date || linked.month)}</p>` : ''}
      <button type="submit" class="primary full">Save bill</button>
      ${linked ? primary('budget-unlink','Unlink payment',escape(bill.id)) :
        bill.status === 'paid' && bill.month && bill.amount > 0 ? primary('budget-record-bill','Record historical payment',escape(bill.id)) : ''}</form>`)
  }

  async function action(name, id) {
    const budget = current()
    switch (name) {
      case 'budget-tab': tab = id; render(); break
      case 'budget-import': importModal(); break
      case 'budget-connect-firestore': connectFirestore(); break
      case 'budget-google-firestore': await previewGoogleFirestore(); break
      case 'budget-save-import': {
        if (!preview) return
        const imported = preview
        const first = imported.transactions.find(t=>!budget.transactions.some(old=>old.id===t.id)) ??
          imported.bills.find(b=>b.month && !budget.bills.some(old=>old.id===b.id)) ??
          [...imported.cloudPlans].sort((a,b)=>b.month.localeCompare(a.month))[0]
        await save(imported, () => {
          if (first) month = first.month
          currency = 'INR'
          tab = 'review'
          preview = undefined
          dialog.close()
          toast('Budget history imported.')
        })
        break
      }
      case 'budget-add': editTransaction(); break
      case 'budget-edit': {
        const tx = ledger().transactions.find(t=>t.id===id)
        if (tx) editTransaction(tx)
        break
      }
      case 'budget-bill': {
        const bill = budget.bills.find(b=>b.id===id)
        if (bill) editBill(bill)
        break
      }
      case 'budget-date-sheet':
        modal('Assign workbook year', `<form id="budget-year-form" data-id="${escape(id)}">
          <p>Choose the year for the ${escape(id)} worksheet.</p><label>Year<input name="year" type="number" min="1900" max="9998" required></label>
          <button type="submit" class="primary full">Assign year</button></form>`)
        break
      case 'budget-distinct':
      case 'budget-duplicate':
      case 'budget-match': {
        const { pairs, matches } = reconcile(ledger())
        const pair = pairs.find(p=>p.id===id)
        const match = matches.find(p=>p.id===id)
        if (!pair && !match) return
        if (name === 'budget-distinct') {
          await save({ ...budget, decisions: [...budget.decisions, { id }] })
        } else if (name === 'budget-duplicate' && pair) {
          const firstBill = budget.bills.find(b=>b.transactionId===pair.first.id)
          const secondBill = budget.bills.find(b=>b.transactionId===pair.second.id)
          if (firstBill && secondBill) throw new Error('Unlink one bill payment before merging these transactions.')
          if (pair.first.kind !== 'unclassified' && pair.second.kind !== 'unclassified' && pair.first.kind !== pair.second.kind) {
            throw new Error('These transactions have different classifications. Review them before merging.')
          }
          const kept = pair.first.kind === 'unclassified' && pair.second.kind !== 'unclassified' ? pair.second : pair.first
          const ignored = kept === pair.first ? pair.second : pair.first
          const bills = budget.bills.map(b=>b.transactionId===ignored.id ? { ...b, transactionId: kept.id } : b)
          await save({ ...budget, bills, transactions: set(budget.transactions, { ...ignored, duplicateOf: kept.id }) })
        } else if (name === 'budget-match' && match) {
          const transactions = match.transaction.kind === 'unclassified'
            ? set(budget.transactions, { ...match.transaction, kind: 'expense' }) : budget.transactions
          await save({ ...budget, transactions, bills: set(budget.bills, { ...match.bill, transactionId: match.transaction.id }) })
        }
        break
      }
      case 'budget-unlink': {
        const bill = budget.bills.find(b=>b.id===id)
        if (!bill) return
        const historical = budget.transactions.find(t=>t.id===bill.transactionId && t.source==='workbook')
        // Keep the sourced payment as an independent ledger entry.
        await save({ ...budget, bills: set(budget.bills, { ...bill, transactionId: '' }) })
        if (historical) toast('Bill unlinked. The historical payment is still in Transactions.')
        break
      }
      case 'budget-record-bill': {
        const bill = budget.bills.find(b=>b.id===id)
        if (!bill || bill.transactionId || bill.status !== 'paid' || !bill.month || !bill.amount) return
        if (reconcile(ledger()).matches.some(match=>match.bill.id===id)) throw new Error('Resolve possible payments in the Review tab first.')
        const paymentId = 'workbook:' + bill.id
        const existing = budget.transactions.find(t=>t.id===paymentId)
        const payment = { id: paymentId, source:'workbook', amount:bill.amount, currency:'INR', month:bill.month, date:'',
          title:bill.title, type:'debit', kind:'expense', category:bill.category || 'Miscellaneous', recordId:'' }
        await save({ ...budget, bills:set(budget.bills,{...bill,transactionId:paymentId}),
          transactions: existing ? budget.transactions : [...budget.transactions,payment] })
        break
      }
    }
  }

  function change(element) {
    if (element.id === 'budget-month' && /^\d{4}-(0[1-9]|1[0-2])$/.test(element.value)) month = element.value
    else if (element.id === 'budget-currency') currency = element.value
    else if (dialog.open && element.type === 'file' && element.closest('#budget-import-form')) {
      element.previousElementSibling.textContent = element.files[0]?.name || (element.name === 'firebase' ? 'Firebase JSON' : 'Expenses workbook')
      return
    } else return
    render()
    document.getElementById(element.id)?.focus()
  }

  async function submit(id, form, entryId) {
    const budget = current()
    if (id === 'budget-import-form') return previewImport(form)
    if (id === 'budget-firestore-form') {
      const password = dialog.querySelector('[name=password]')
      if (password) password.value = ''
      return previewFirestore(form)
    }
    if (id === 'budget-year-form') {
      const year = Number(form.get('year'))
      if (!Number.isInteger(year) || year < 1900 || year > 9998) throw new Error('Enter a valid year.')
      const bills = budget.bills.map(b=>b.sheet===entryId && !b.month ? { ...b, month: year + '-' + b.monthNumber } : b)
      await save({ ...budget, bills }, () => { month = bills.find(b=>b.sheet===entryId).month; dialog.close() })
      return
    }
    if (id === 'budget-bill-form') {
      const bill = budget.bills.find(b=>b.id===entryId)
      const status = form.get('status')
      if (!bill || !['paid','unpaid','unknown'].includes(status)) return
      if (bill.transactionId && status !== 'paid') throw new Error('Unlink the payment before changing the paid status.')
      await save({ ...budget, bills: set(budget.bills, { ...bill, status, category: form.get('category') }) })
      return
    }

    const tx = budget.transactions.find(t=>t.id===entryId)
    const date = form.get('date')
    const title = form.get('title').trim()
    const amount = Math.round(Number(form.get('amount'))*100)
    const kind = form.get('kind')
    const type = form.get('type')
    const code = form.get('currency')
    if (!title || !Number.isSafeInteger(amount) || amount < 1 || amount > 999999999 || (date ? !validDate(date) || date > today() : !tx || tx.date)) {
      throw new Error('Enter a description, a positive amount, and a valid payment date.')
    }
    if ((kind === 'expense' && type !== 'debit') || (['income','refund'].includes(kind) && type !== 'credit')) throw new Error('Choose a classification that matches the debit or credit direction.')
    const linked = budget.bills.find(b=>b.transactionId===entryId && entryId)
    const transactionMonth = date ? date.slice(0,7) : tx.month
    if (linked && (code !== 'INR' || amount !== linked.amount || kind !== 'expense' || transactionMonth !== linked.month)) throw new Error('Unlink the bill before changing its settled payment.')
    const item = { ...tx, id:tx?.id ?? 'manual:' + crypto.randomUUID(), source:tx?.source ?? 'manual', date, title, amount, kind, type, currency:code,
      month:transactionMonth, category:form.get('category'), recordId:form.get('recordId') }
    await save({ ...budget, transactions: tx ? set(budget.transactions,item) : [...budget.transactions,item] },
      () => { month = item.month; currency = item.currency; dialog.close() })
  }

  return {
    screen: () => budgetScreen({ budget: ledger(), month, currency, tab, escape, heading, primary, money }), action, change, submit,
  }
}
