import { budgetCategories, budgetTotals, reconcile } from './budget.js'

export function budgetScreen(context) {
  const { budget, month, currency, tab, escape, heading, primary, money } = context
  const selected = budget.transactions.filter(tx => tx.month === month && tx.currency === currency && !tx.duplicateOf)
    .sort((a,b) => (b.date || b.month).localeCompare(a.date || a.month))
  const bills = budget.bills.filter(bill => bill.month === month)
  const ambiguous = [...new Set(budget.bills.filter(b => !b.month).map(b => b.sheet))]
  const totals = budgetTotals(budget, month, currency)
  const format = value => money(value, currency)
  const { pairs, matches } = reconcile(budget)
  const fmtInr = value => money(value, 'INR')
  const workbook = budget.summaries.filter(s => s.month === month && s.received !== null)
  const firebaseCredits = budget.transactions.filter(t => t.month === month && t.source === 'firebase' && t.type === 'credit' && !t.duplicateOf)
  const cloudPlans = (budget.cloudPlans ?? []).filter(plan => plan.month === month)
  const transactionName = tx => escape(tx.title) + ' · ' + escape(tx.date || tx.month)
  const row = (title, desc, amount, action, id) => `<button type="button" class="record-row" data-action="${action}" data-id="${escape(id)}">
      <span class="record-text"><strong>${title}</strong><small>${desc}</small></span><strong>${amount}</strong></button>`
  const reviewCard = (title, description, buttons) => `<section class="chart-card budget-review"><h2>${title}</h2><p>${description}</p><div class="sheet-actions">${buttons}</div></section>`
  const action = (name, label, id) => primary(name, label, escape(id))
  return `${heading('Budget', 'Track transactions and plan monthly bills.', primary('budget-import', 'Import'))}
    <div class="budget-period"><label>Month <input id="budget-month" type="month" value="${month}" aria-label="Budget month"></label>
    <label>Currency <select id="budget-currency">${['INR','USD','EUR','GBP','CAD','AUD'].map(code => `<option ${currency === code ? 'selected' : ''}>${code}</option>`).join('')}</select></label></div>
    <div class="segments budget-tabs">${[['transactions','Transactions'],['plan','Monthly plan'],['review',`Review (${pairs.length + matches.length + ambiguous.length})`]].map(([key,label]) =>
      `<button aria-pressed="${tab === key}" data-action="budget-tab" data-id="${key}">${label}</button>`).join('')}</div>
    ${tab === 'transactions' ? `<div class="budget-summary"><div>Income<strong>${format(totals.income)}</strong></div><div>Expenses<strong>${format(totals.expenses)}</strong></div></div>
      <div class="section-heading"><h2>Transactions</h2>${primary('budget-add', 'Add transaction', '', 'add-outline')}</div>
      ${totals.unclassified ? `<p class="quiet-card">${totals.unclassified} need classification before they count in these totals.</p>` : ''}
      ${selected.length ? `<div class="rows">${selected.map(t => row(escape(t.title), [t.date || t.month, t.kind === 'unclassified' ? 'Needs classification' : escape(t.category || t.kind)].join(' · '),
        (t.type === 'credit' ? '+' : '−') + format(t.amount), 'budget-edit', t.id)).join('')}</div>` : '<p class="quiet-card">No transactions for this month and currency.</p>'}` :
    tab === 'plan' ? `
      ${cloudPlans.map(plan => `<section class="chart-card"><h2>Old app monthly plan</h2>
        ${plan.income === null ? '' : `<p>Planned income ${fmtInr(plan.income)}</p>`}
        ${plan.groups.map(group => `<details class="budget-cloud-group"><summary>${escape(group.title)}${group.limit === null ? '' : ' · ' + fmtInr(group.limit)}</summary>
          ${group.items.map(item => `<p>${escape(item.title)}${item.limit === null ? '' : ' · ' + fmtInr(item.limit)}</p>`).join('')}</details>`).join('')}</section>`).join('')}
      <div class="budget-summary"><div>Workbook paid<strong>${fmtInr(bills.filter(b=>b.status==='paid').reduce((s,b)=>s+b.amount,0))}</strong></div>
      <div>Workbook outstanding<strong>${fmtInr(bills.filter(b=>b.status==='unpaid').reduce((s,b)=>s+b.amount,0))}</strong></div></div>
      ${workbook.map(s => `<p class="quiet-card">${escape(s.sheet)} · Received ${fmtInr(s.received)}${s.balance === null ? '' : ' · Balance ' + fmtInr(s.balance)}</p>`).join('')}
      <div class="section-heading"><h2>Bills</h2></div>
      ${bills.length ? `<div class="rows">${bills.map(b => row(escape(b.title), [b.transactionId ? 'Payment linked' : b.status === 'unknown' ? 'Status unknown' : b.status,
        b.due ? 'Due ' + b.due : '', b.sheet].filter(Boolean).map(escape).join(' · '), fmtInr(b.amount), 'budget-bill', b.id)).join('')}</div>` : '<p class="quiet-card">No imported bills for this month.</p>'}
      ${budget.targets.length ? `<div class="section-heading"><h2>Workbook targets</h2></div><div class="rows">${budget.targets.map(t => `
        <div class="record-row"><span class="record-text"><strong>${escape(t.title)}</strong><small>${escape(t.group || t.note)}</small></span><strong>${t.ratio === null ? '' : Math.round(t.ratio * 100) + '%'}${t.amount === null ? '' : ' · ' + fmtInr(t.amount)}</strong></div>`).join('')}</div>` : ''}` :
    `<div class="section-heading"><h2>Import review</h2></div>
      ${pairs.map(({ id, first, second }) => reviewCard('Possible duplicate', escape(first.title) + ' · ' + first.date + ' · ' + money(first.amount, first.currency),
        action('budget-duplicate', 'Count once', id) + action('budget-distinct', 'Keep both', id))).join('')}
      ${matches.map(({ id, bill, transaction }) => reviewCard('Possible bill payment', escape(bill.title) + ' ↔ ' + transactionName(transaction) + ' · ' + fmtInr(bill.amount),
        action('budget-match', 'Link payment', id) + action('budget-distinct', 'Keep separate', id))).join('')}
      ${ambiguous.map(sheet => reviewCard('Workbook tab needs a year', escape(sheet), action('budget-date-sheet', 'Assign year', sheet))).join('')}
      ${workbook.flatMap(summary => firebaseCredits.filter(t => t.amount !== summary.received && t.kind === 'unclassified').map(t =>
        reviewCard('Received total needs review', escape(summary.sheet) + ' workbook received ' + fmtInr(summary.received) + ' · Firebase credit ' + fmtInr(t.amount),
          action('budget-edit', 'Review credit', t.id)))).join('')}
      ${!pairs.length && !matches.length && !ambiguous.length ? '<p class="quiet-card">No duplicate or workbook-date decisions pending.</p>' : ''}`}`
}

export function transactionFields(tx, records, currency, escape, categoryList) {
  const categories = [...new Set([...budgetCategories, ...categoryList, tx?.category].filter(Boolean))]
  return `<div class="form-grid"><label>Amount<input name="amount" type="number" min="0.01" max="9999999.99" step="0.01" required value="${tx ? (tx.amount/100).toFixed(2) : ''}"></label>
    <label>Currency<select name="currency">${['INR','USD','EUR','GBP','CAD','AUD'].map(code => `<option ${code === (tx?.currency ?? currency) ? 'selected' : ''}>${code}</option>`).join('')}</select></label></div>
    <label>Description<input name="title" maxlength="160" required value="${escape(tx?.title)}"></label>
    <label>Payment date${tx && !tx.date ? ' (optional)' : ''}<input name="date" type="date" ${tx && !tx.date ? '' : 'required'} value="${tx?.date ?? ''}"></label>
    <div class="form-grid"><label>Direction<select name="type">${['debit','credit'].map(code => `<option value="${code}" ${code === tx?.type ? 'selected' : ''}>${code === 'debit' ? 'Debit' : 'Credit'}</option>`).join('')}</select></label>
    <label>Classification<select name="kind">${[['expense','Expense'],['income','Income'],['transfer','Transfer'],['refund','Refund'],['unclassified','Unclassified']].map(([code,label]) =>
      `<option value="${code}" ${code === (tx?.kind ?? 'expense') ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div>
    <label>Category<select name="category">${categories.map(name => `<option ${name === (tx?.category ?? 'Miscellaneous') ? 'selected' : ''}>${escape(name)}</option>`).join('')}</select></label>
    <label>LifeDesk record<select name="recordId"><option value="">No linked record</option>${records.filter(r=>!r.demo).map(r => `<option value="${r.id}" ${r.id === tx?.recordId ? 'selected' : ''}>${escape(r.title)}</option>`).join('')}</select></label>`
}
