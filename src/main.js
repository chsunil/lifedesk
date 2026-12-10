import '@ionic/core/css/core.css'
import '@ionic/core/css/normalize.css'
import '@fontsource-variable/manrope'
import '@fontsource-variable/fraunces'
import './style.css'
import { defineCustomElements } from '@ionic/core/loader'
import { addIcons } from 'ionicons'
import {
  addOutline, albumsOutline, arrowBackOutline, attachOutline,
  calendarOutline, carSportOutline, checkmarkOutline, chevronBackOutline, chevronForwardOutline,
  closeOutline, documentTextOutline, ellipsisHorizontal, gridOutline, homeOutline, notificationsOutline,
  ribbonOutline, searchOutline, settingsOutline, shieldCheckmarkOutline, trendingUpOutline, walletOutline,
} from 'ionicons/icons'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { FileViewer } from '@capacitor/file-viewer'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { LocalNotifications } from '@capacitor/local-notifications'
import { Share } from '@capacitor/share'
import { categories, views, dateKey, shiftDay, daysUntil, nextDue, upcoming, totals, validDate } from './model.js'
import { duplicateSms, normalizeSms, parseDebitSms } from './sms.js'
import { emptyBudget, parseBudgetBackup } from './budget.js'
import { budgetController } from './budget-controller.js'
import { load, save } from './store.js'

addIcons({
  addOutline, albumsOutline, arrowBackOutline, attachOutline,
  calendarOutline, carSportOutline, checkmarkOutline, chevronBackOutline, chevronForwardOutline,
  closeOutline, documentTextOutline, ellipsisHorizontal, gridOutline, homeOutline, notificationsOutline,
  ribbonOutline, searchOutline, settingsOutline, shieldCheckmarkOutline, trendingUpOutline, walletOutline,
})
defineCustomElements(window)

const native = Capacitor.isNativePlatform()
const app = document.querySelector('#app')
const today = () => dateKey()
const localDate = key => new Date(key + 'T12:00:00')
const format = (date, options) => new Intl.DateTimeFormat(undefined, options).format(date)
const pretty = key => format(localDate(key), { day: 'numeric', month: 'short', year: 'numeric' })
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const icon = name => `<ion-icon aria-hidden="true" name="${name}"></ion-icon>`
const badge = category => `<span class="badge ${category}">${icon(categories[category].icon)}</span>`
const currencies = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD']
let state
let view = 'home'
let category = ''
let query = ''
let showArchived = false
let selected = today()
let month = selected.slice(0, 7)
let agenda = false
let overdueOnly = false
let year = new Date().getFullYear()
let insightsCurrency = ''
let smsFingerprint = ''
let working = false
let modalReturn

app.innerHTML = `
  <header class="top" id="top"></header>
  <ion-content id="scroll"><main id="screen"></main></ion-content>
  <nav class="navigation" aria-label="Main navigation"></nav>
  <dialog id="modal"></dialog>
  <div id="status" role="status"></div>`
const screen = document.querySelector('#screen')
const navigation = document.querySelector('nav')
const dialog = document.querySelector('#modal')
dialog.addEventListener('close', () => {
  if (dialog.contains(status)) app.append(status)
  if (modalReturn?.isConnected) modalReturn.focus()
})
const status = document.querySelector('#status')
let toastTimer
function toast(message) {
  clearTimeout(toastTimer)
  const host = dialog.open ? dialog : app
  host.append(status)
  status.textContent = message
  status.classList.add('visible')
  toastTimer = setTimeout(() => status.classList.remove('visible'), 4800)
}
const money = (cents, currency = state.currency) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100)
const button = (action, label, glyph, id = '') => `<button type="button" class="icon-button" data-action="${action}" data-id="${id}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`
const primary = (action, label, id = '', glyph = '') => `<button type="button" class="primary" data-action="${action}" data-id="${id}">${glyph ? icon(glyph) : ''}${label}</button>`
const empty = (glyph, title, copy, action = '') => `<div class="empty">${icon(glyph)}<strong>${title}</strong><p>${copy}</p>${action}</div>`
const heading = (title, copy, action = '') => `<div class="page-heading"><div><h1>${title}</h1><p>${copy}</p></div>${action}</div>`
const section = (title, action = '') => `<div class="section-heading"><h2>${title}</h2>${action}</div>`
const textButton = (action, label, id = '') => `<button type="button" class="text-button" data-action="${action}" data-id="${id}">${label}${icon('chevron-forward-outline')}</button>`

function dueLabel(record) {
  if (record.archived) return ['Archived', 'neutral']
  if (record.completed) return ['Complete', 'good']
  if (!record.due) return ['', 'neutral']
  const days = daysUntil(record.due)
  if (days < 0) return [`${-days}d overdue`, 'late']
  if (days === 0) return ['Due today', 'soon']
  if (days <= 7) return [`In ${days}d`, 'soon']
  return [pretty(record.due), 'neutral']
}
function row(record) {
  const [label, tone] = dueLabel(record)
  return `<button class="record-row" data-action="detail" data-id="${record.id}">
    ${badge(record.category)}<span class="record-text"><strong>${escape(record.title)}</strong>
    <small>${escape(record.context || categories[record.category].singular)}</small></span>
    ${label ? `<span class="pill ${tone}">${label}</span>` : ''}${icon('chevron-forward-outline')}</button>`
}
const rows = records => `<div class="rows">${records.map(row).join('')}</div>`

function home() {
  const active = upcoming(state.records)
  const late = active.filter(item => item.due < today()).length
  const soon = active.filter(item => item.due >= today() && daysUntil(item.due) <= 7).length
  const tracked = state.records.filter(item => !item.archived && item.due).length
  const percentage = tracked ? Math.round(100 * (tracked - late) / tracked) : 100
  const attention = active.filter(item => daysUntil(item.due) <= 30)
  return `<div class="welcome"><p class="eyebrow">${format(new Date(), { weekday: 'long', month: 'long', day: 'numeric' })}</p>
    <h1>Your life, in order<span>.</span></h1><p>Keep the important things within reach.</p></div>
    <section class="hero" aria-label="Due date summary">
      <div class="hero-copy"><span class="hero-label">YOUR OVERVIEW</span>
      <div class="hero-stat"><strong>${late}</strong><span>Overdue</span></div>
      <div class="hero-stat"><strong>${soon}</strong><span>Due in 7 days</span></div></div>
      <div class="ring" style="--progress:${percentage}%"><div><strong>${percentage}%</strong><small>on track</small></div></div>
    </section>
    ${section('Quick add')}${`<div class="quick">${Object.entries(categories).map(([key, value]) => `<button class="${key}" data-action="add" data-id="${key}">${icon('add-outline')}${value.singular}</button>`).join('')}</div>`}
    ${section('Needs attention', textButton('nav', 'Calendar', 'calendar'))}
    ${attention.length ? rows(attention.slice(0, 5)) : empty('checkmark-outline', 'You’re all caught up', 'Due dates for the next 30 days appear here.')}
    ${section('From your library', textButton('nav', 'Library', 'library'))}
    ${state.records.some(item => !item.archived) ? rows(state.records.filter(item => !item.archived).slice(0, 4)) : empty('albums-outline', 'Make this desk yours', 'Add your first record to get organized.', primary('add', 'Add a record', '', 'add-outline'))}`
}

function libraryResults() {
  const term = query.trim().toLocaleLowerCase()
  const records = state.records.filter(record => (!category || record.category === category) &&
    (showArchived || !record.archived) &&
    (!term || [record.title, record.context, record.reference, record.notes, record.attachment?.name, categories[record.category].name]
      .some(value => String(value ?? '').toLocaleLowerCase().includes(term))))
  if (!category && !term && !showArchived) {
    return `<div class="category-list">${Object.entries(categories).map(([key, item]) => {
      const count = state.records.filter(record => record.category === key && !record.archived).length
      return `<button class="category-row" data-action="category" data-id="${key}">${badge(key)}<span class="record-text"><strong>${item.name}</strong><small>${item.description}</small></span><b>${count}</b>${icon('chevron-forward-outline')}</button>`
    }).join('')}</div>`
  }
  return records.length ? rows(records) : empty('search-outline', term ? 'No matching records' : 'No records here yet',
    term ? 'Try a different name, reference or keyword.' : 'Add a record to keep its details in one place.',
    term ? '' : primary('add', 'Add a record', category, 'add-outline'))
}
function library() {
  return `${heading(category ? categories[category].name : 'Library', category ? categories[category].description : 'A place for everything important.', primary('add', 'Add', category, 'add-outline'))}
    ${category ? `<button class="back-link" data-action="category">${icon('arrow-back-outline')}All categories</button>` : ''}
    <label class="search">${icon('search-outline')}<input type="search" id="search" placeholder="Search ${category ? 'this category' : 'everything'}" aria-label="Search records" value="${escape(query)}"></label>
    <label class="filter"><input type="checkbox" id="archived" ${showArchived ? 'checked' : ''}> Include archived</label>
    <div id="results">${libraryResults()}</div>`
}
function calendar() {
  const due = upcoming(state.records)
  const late = due.filter(item => item.due < today())
  const visible = overdueOnly ? late : due
  const first = localDate(month + '-01')
  const offset = (first.getDay() + 6) % 7
  const size = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const selectedRecords = visible.filter(item => item.due === selected)
  return `${heading('Calendar', 'Stay ahead of what’s due.', primary('today', 'Today'))}
    <div class="segments"><button aria-pressed="${!agenda}" data-action="month-view">Month</button><button aria-pressed="${agenda}" data-action="agenda">Agenda</button></div>
    <label class="filter"><input type="checkbox" id="overdue" ${overdueOnly ? 'checked' : ''}> Overdue only</label>
    ${agenda ? (visible.length ? rows(visible) : empty('calendar-outline', 'Your agenda is clear', 'Records with due dates show up here.')) : `
      <div class="calendar-card"><div class="month-title">${button('previous-month', 'Previous month', 'chevron-back-outline')}<h2>${format(first, { month: 'long', year: 'numeric' })}</h2>${button('next-month', 'Next month', 'chevron-forward-outline')}</div>
      <div class="calendar-grid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(day => `<span>${day}</span>`).join('')}${'<span></span>'.repeat(offset)}
      ${Array.from({ length: size }, (_, i) => {
        const key = month + '-' + String(i + 1).padStart(2, '0')
        const items = visible.filter(item => item.due === key)
        return `<button class="${items.length ? (key < today() ? 'marked past' : 'marked') : ''}" data-action="day" data-id="${key}" aria-pressed="${key === selected}" aria-current="${key === today() ? 'date' : 'false'}" aria-label="${pretty(key)}, ${items.length} due">${i + 1}</button>`
      }).join('')}</div></div>
      ${section((selected === today() ? 'Today · ' : '') + pretty(selected))}
      ${selectedRecords.length ? rows(selectedRecords) : '<p class="quiet-card">Nothing scheduled for this day.</p>'}
      ${late.length ? section(`Overdue (${late.length})`) + rows(late) : ''}`}`
}
function insights() {
  const options = [...new Set([state.currency, ...state.records.flatMap(record =>
    (record.payments ?? []).map(payment => payment.currency).filter(Boolean))])]
  const currency = options.includes(insightsCurrency) ? insightsCurrency : state.currency
  const formatMoney = cents => money(cents, currency)
  const { monthly, byCategory, total, count } = totals(state.records, year, currency, state.currency)
  const biggest = Math.max(...monthly, 1)
  const active = monthly.filter(Boolean).length
  const monthNames = Array.from({ length: 12 }, (_, i) => format(new Date(2024, i, 1), { month: 'short' }))
  return `${heading('Insights', 'See where your money goes.')}
    <div class="insights-controls">${primary('sms-import', 'Import bank SMS', '', 'add-outline')}
    <div class="year-control">${button('previous-year', 'Previous year', 'chevron-back-outline')}<strong>${year}</strong>${button('next-year', 'Next year', 'chevron-forward-outline')}</div></div>
    ${options.length > 1 ? `<label class="insights-currency">Spending currency <select id="insights-currency">${options.map(code => `<option ${code === currency ? 'selected' : ''}>${code}</option>`).join('')}</select></label>` : ''}
    <div class="spend"><p>Recorded spending</p><strong>${formatMoney(total)}</strong><small>${count} ${count === 1 ? 'expense' : 'expenses'} in ${year}</small></div>
    ${total ? `<section class="chart-card"><h2>Monthly spending</h2><p>${formatMoney(Math.round(total / active))} average per month with expenses</p>
      <div class="bars">${monthly.map((amount, i) => `<button data-action="bar" data-id="${i}" aria-label="${monthNames[i]}: ${formatMoney(amount)}"><span><i style="height:${100 * amount / biggest}%"></i></span><small>${monthNames[i]}</small></button>`).join('')}</div></section>
      <section class="chart-card"><h2>Spending by category</h2>${Object.entries(byCategory).filter(([, value]) => value).sort((a, b) => b[1] - a[1]).map(([key, value]) => `<div class="breakdown">${badge(key)}<span>${categories[key].name}</span><strong>${formatMoney(value)}</strong></div>`).join('')}</section>`
      : empty('trending-up-outline', 'Start with one expense', 'Open any record and log a payment to see it here.', textButton('nav', 'Open Library', 'library'))}`
}

function render(reset = false) {
  document.querySelector('#top').innerHTML = `<button class="wordmark" data-action="nav" data-id="home" aria-label="LifeDesk home"><span>${icon('albums-outline')}</span>LifeDesk</button>${button('settings', 'Settings', 'settings-outline')}`
  screen.innerHTML = ({ home, library, calendar, insights, budget: budget.screen })[view]()
  navigation.innerHTML = Object.entries(views).map(([key, [label, glyph]]) => `<button data-action="nav" data-id="${key}" ${view === key ? 'aria-current="page"' : ''}><span>${icon(glyph)}</span>${label}</button>`).join('')
  if (reset) document.querySelector('#scroll').scrollToTop?.()
}

function modal(title, html) {
  if (!dialog.open) modalReturn = document.activeElement
  if (dialog.contains(status)) app.append(status)
  dialog.innerHTML = `<div class="sheet"><div class="sheet-header"><h2 id="modal-title">${title}</h2>${button('close', 'Close', 'close-outline')}</div>${html}</div>`
  dialog.setAttribute('aria-labelledby', 'modal-title')
  if (!dialog.open) dialog.showModal()
  else dialog.querySelector('.sheet-header button').focus()
}

const contextLabels = {
  documents: ['Issuer', 'Document number'], warranties: ['Brand or retailer', 'Serial or receipt number'], insurance: ['Insurer', 'Policy number'],
  vehicles: ['Vehicle', 'Registration or odometer'], household: ['Provider or location', 'Account or reference'],
}
function edit(record, chosen = 'documents') {
  const value = record ?? {}
  chosen = value.category || chosen || 'documents'
  modal(record ? 'Edit record' : 'New record', `<form id="record-form" data-id="${value.id ?? ''}">
    <label>Category<select name="category" id="record-category">${Object.entries(categories).map(([key, item]) => `<option value="${key}" ${chosen === key ? 'selected' : ''}>${item.name}</option>`).join('')}</select></label>
    <label>Title<input name="title" required maxlength="100" value="${escape(value.title)}" placeholder="Give this record a name"></label>
    <div class="form-grid"><label><span id="context-label">${contextLabels[chosen][0]}</span><input name="context" maxlength="100" value="${escape(value.context)}"></label>
    <label><span id="reference-label">${contextLabels[chosen][1]}</span><input name="reference" maxlength="100" value="${escape(value.reference)}"></label></div>
    <div class="form-grid"><label><span id="due-label">${categories[chosen].date}</span><input type="date" name="due" min="1900-01-01" max="9998-12-31" value="${value.due ?? ''}"></label>
    <label>Repeat<select name="repeat">${['none', 'weekly', 'monthly', 'yearly'].map(option => `<option ${(value.repeat || 'none') === option ? 'selected' : ''}>${option}</option>`).join('')}</select></label></div>
    <label>Notes<textarea name="notes" maxlength="3000" rows="3" placeholder="Add details you’ll want to find later">${escape(value.notes)}</textarea></label>
    <label class="upload">${icon('attach-outline')}<span id="file-label">${escape(value.attachment?.name || 'Attach a PDF or image')}</span><input name="attachment" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif"></label>
    ${value.attachment ? '<label class="filter"><input type="checkbox" name="removeAttachment"> Remove existing attachment</label>' : ''}
    <small class="form-note">One attachment per record, up to 15 MB.</small>
    <button class="primary full" type="submit">Save record</button></form>`)
}
function detail(record) {
  const [label, tone] = dueLabel(record)
  modal(escape(record.title), `<div class="detail-category">${badge(record.category)}<strong>${categories[record.category].name}</strong>${label ? `<span class="pill ${tone}">${label}</span>` : ''}</div>
    <dl>${[[contextLabels[record.category][0], record.context], [contextLabels[record.category][1], record.reference],
      [categories[record.category].date, record.due && pretty(record.due)], ['Repeat', record.repeat !== 'none' && record.repeat], ['Notes', record.notes]]
      .filter(([, value]) => value).map(([key, value]) => `<div><dt>${key}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
    ${record.attachment ? `<button class="attachment" data-action="attachment" data-id="${record.id}">${icon('attach-outline')}<span>${escape(record.attachment.name)}</span>${icon('chevron-forward-outline')}</button>` : ''}
    ${section('Expenses', textButton('expense', 'Log expense', record.id))}
    ${record.payments?.length ? `<div class="payments">${[...record.payments].sort((a, b) => b.date.localeCompare(a.date)).map(payment => `<div><span><strong>${escape(payment.note || 'Expense')}</strong><small>${pretty(payment.date)}</small></span><b>${money(payment.cents, payment.currency)}</b>${button('remove-expense', 'Delete expense', 'close-outline', record.id + ':' + payment.id)}</div>`).join('')}</div>` : '<p class="form-note">No expenses recorded yet.</p>'}
    <div class="sheet-actions">
    ${record.due && !record.archived ? primary('complete', record.completed ? 'Reopen' : record.repeat === 'none' ? 'Mark complete' : 'Complete & advance', record.id) : ''}
    ${primary('edit', 'Edit record', record.id)}
    <button class="secondary" data-action="archive" data-id="${record.id}">${record.archived ? 'Restore' : 'Archive'}</button>
    <button class="danger" data-action="confirm-delete" data-id="${record.id}">Delete record</button></div>`)
}
function settings() {
  modal('Settings', `<div class="settings">
    <label>Display currency<select id="currency">${currencies.map(code => `<option ${code === state.currency ? 'selected' : ''}>${code}</option>`).join('')}</select></label>
    <small class="form-note">This sets the currency for manual expenses. Bank SMS imports keep their original currency.</small>
    <label class="filter"><input id="reminders" type="checkbox" ${state.reminders ? 'checked' : ''} ${native ? '' : 'disabled'}> Android reminders</label>
    <small class="form-note">${native ? 'Receive a reminder on the due date, around 9 AM.' : 'Reminders are available in the Android app.'}</small>
    <div class="settings-block"><h3>Device storage</h3><p>LifeDesk keeps records and attachments on this device. Export a backup before uninstalling or switching devices. Backups contain your records and attachments in readable form.</p>
    <div class="sheet-actions">${primary('export', 'Export backup')}<label class="secondary import">Import backup<input type="file" id="import" accept=".json,application/json"></label></div></div>
    ${state.records.some(item => item.demo) ? `<div class=settings-block><h3>Sample records</h3>${textButton('clear-demo', 'Remove sample records')}</div>` : ''}
    ${state.records.length ? '' : `<div class="settings-block"><h3>Explore LifeDesk</h3><p>Load sample records to try the calendar and spending views.</p>${primary('demo', 'Load sample records')}</div>`}
    </div>`)
}
async function reminders() {
  if (!native) return
  const { notifications } = await LocalNotifications.getPending()
  if (notifications.length) await LocalNotifications.cancel({ notifications })
  if (!state.reminders) return
  const upcomingAlerts = upcoming(state.records).filter(item => !item.demo).map((item, index) => ({
    id: index + 1, title: 'LifeDesk reminder', body: 'A record is due today. Open LifeDesk for details.',
    isExactNotification: false,
    schedule: { at: new Date(item.due + 'T09:00:00'), allowWhileIdle: true }, extra: { recordId: item.id },
  })).filter(item => item.schedule.at > new Date())
  if (upcomingAlerts.length) await LocalNotifications.schedule({ notifications: upcomingAlerts })
}

async function commit(next, after = () => dialog.close(), syncReminders = true) {
  await save(next)
  state = next
  after()
  render()
  if (syncReminders) {
    try { await reminders() } catch { toast('Saved. Android reminders could not be updated.') }
  }
}
const update = (item, after = () => detail(item)) => commit({ ...state, records: state.records.map(record => record.id === item.id ? item : record) }, after)
const remove = id => commit({ ...state, records: state.records.filter(item => item.id !== id) })
const types = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' }
const extension = name => name.split('.').at(-1).toLowerCase()
const maxFile = 15 * 1024 * 1024
const maxBackup = 100 * 1024 * 1024
function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
async function shareFile(blob, filename) {
  if (native) {
    const { uri } = await Filesystem.writeFile({ path: filename, data: await base64(blob), directory: Directory.Cache })
    await Share.share({ files: [uri], title: filename })
  } else {
    const url = URL.createObjectURL(blob)
    const link = Object.assign(document.createElement('a'), { href: url, download: filename })
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
}
async function openAttachment(record) {
  const { blob, name } = record.attachment
  if (!native) return shareFile(blob, name)
  const filename = 'LifeDesk-' + record.id + '.' + extension(name)
  const { uri } = await Filesystem.writeFile({ path: filename, data: await base64(blob), directory: Directory.Cache })
  try {
    await FileViewer.openDocumentFromLocalPath({ path: decodeURIComponent(new URL(uri).pathname) })
  } catch {
    await Share.share({ files: [uri], title: name })
  }
}
async function exportBackup() {
  const records = []
  for (const { attachment, ...item } of state.records) {
    if (attachment) item.attachment = { name: attachment.name, data: await base64(attachment.blob) }
    records.push(item)
  }
  const backup = new Blob([JSON.stringify({ version: 2, currency: state.currency, records, budget: state.budget ?? emptyBudget() })], { type: 'application/json' })
  if (backup.size > maxBackup) throw new Error('This library is too large for a single backup (100 MB maximum).')
  await shareFile(backup, 'LifeDesk-backup-' + today() + '.json')
}

const validId = value => typeof value === 'string' && /^[\da-f-]{36}$/i.test(value)
const shortText = (value, length) => typeof value === 'string' && value.length <= length
function parseBackup(data) {
  const check = condition => { if (!condition) throw new Error('This file is not a valid LifeDesk backup.') }
  check([1, 2].includes(data?.version) && currencies.includes(data.currency) && Array.isArray(data.records))
  const seen = new Set()
  const records = data.records.map(item => {
    check(item && validId(item.id) && !seen.has(item.id) && Object.hasOwn(categories, item.category))
    seen.add(item.id)
    const { id, category, title, context, reference, notes, due, repeat, anchor, completed, archived, payments, demo } = item
    check(shortText(title, 100) && title.trim() && shortText(context, 100) && shortText(reference, 100) && shortText(notes, 3000))
    check((due === '' || validDate(due)) && ['none', 'weekly', 'monthly', 'yearly'].includes(repeat) && (repeat === 'none' || due))
    check(Number.isInteger(anchor) && anchor >= 0 && anchor <= 31 && (repeat === 'none' || anchor >= 1) && typeof completed === 'boolean' && typeof archived === 'boolean' && Array.isArray(payments))
    const paymentIds = new Set()
    const safePayments = payments.map(payment => {
      check(payment && validId(payment.id) && !paymentIds.has(payment.id) && validDate(payment.date) &&
        Number.isInteger(payment.cents) && payment.cents > 0 && payment.cents <= 999999999 && shortText(payment.note, 100))
      paymentIds.add(payment.id)
      const { currency, smsFingerprint } = payment
      check(currency === undefined || currencies.includes(currency))
      check(smsFingerprint === undefined || (currency === 'INR' && typeof smsFingerprint === 'string' && /^[a-f0-9]{64}$/.test(smsFingerprint)))
      return { id: payment.id, date: payment.date, cents: payment.cents, note: payment.note,
        ...(currency && { currency }), ...(smsFingerprint && { smsFingerprint }) }
    })
    const result = { id, category, title, context, reference, notes, due, repeat, anchor, completed, archived, payments: safePayments, demo: demo === true }
    if (item.attachment) {
      const { name, data: encoded } = item.attachment
      check(shortText(name, 255) && Object.hasOwn(types, extension(name)) && shortText(encoded, 4 * Math.ceil(maxFile / 3)))
      let bytes
      try { bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0)) } catch { check(false) }
      check(bytes.length > 0 && bytes.length <= maxFile)
      result.attachment = { name, blob: new Blob([bytes], { type: types[extension(name)] }) }
    }
    return result
  })
  return { records, currency: data.currency, budget: data.version === 2 ? parseBudgetBackup(data.budget) : emptyBudget() }
}
function samples() {
  return [
    ['documents', 'Driving licence', 'Motor vehicle department', -12, 0],
    ['insurance', 'Home insurance', 'Annual policy', 5, 64000],
    ['vehicles', 'Scheduled service', 'Family car', 12, 21550],
    ['household', 'Replace water filter', 'Kitchen', -3, 3850],
    ['warranties', 'Coffee machine', 'Two-year cover', 67, 24900],
    ['household', 'Check smoke detectors', 'Upstairs and hallway', 3, 0],
  ].map(([category, title, context, offset, cents], index) => {
    const due = shiftDay(today(), offset)
    const date = dateKey(new Date(new Date().getFullYear(), Math.max(0, new Date().getMonth() - index * 2), 1))
    return { id: crypto.randomUUID(), category, title, context, reference: '', notes: '', due,
      repeat: category === 'household' ? 'monthly' : 'none', anchor: Number(due.slice(8)), archived: false, completed: false,
      demo: true, payments: cents ? [{ id: crypto.randomUUID(), date, cents, note: '' }] : [] }
  })
}
function expense(record) {
  modal('Log expense', `<form id="expense-form" data-id="${record.id}">
    <label>Amount (${state.currency})<input type="number" name="amount" required step="0.01" min="0.01" max="9999999.99" inputmode="decimal" placeholder="0.00"></label>
    <label>Paid on<input type="date" name="date" min="1900-01-01" max="${today()}" required value="${today()}"></label>
    <label>Description<input name="note" maxlength="100" placeholder="Optional"></label>
    <button type="submit" class="primary full">Save expense</button></form>`)
}
function smsImport() {
  smsFingerprint = ''
  if (!state.records.some(record => !record.archived && !record.demo)) {
    modal('Import bank SMS', '<p>Add a record in Library first so the imported expense has a place to go.</p>' +
      '<div class="sheet-actions">' + primary('sms-library', 'Open Library') + '</div>')
    return
  }
  modal('Import bank SMS', `<form id="sms-form">
    <p class="form-note">Paste one INR debit alert from your messaging app. LifeDesk processes it on this device.</p>
    <label>Bank SMS<textarea name="sms" maxlength="2000" rows="5" required placeholder="Paste your bank alert"></textarea></label>
    <button type="submit" class="primary full">Review expense</button></form>`)
}
function reviewSms(payment) {
  const records = state.records.filter(record => !record.archived && !record.demo)
  modal('Review imported expense', `<form id="sms-expense-form">
    <label>Amount (INR)<input type="number" name="amount" required step="0.01" min="0.01" max="9999999.99" inputmode="decimal" value="${(payment.cents / 100).toFixed(2)}"></label>
    <label>Paid on<input type="date" name="date" min="1900-01-01" max="${today()}" required value="${payment.date <= today() ? payment.date : ''}"></label>
    <label>Merchant or description<input name="note" maxlength="100" value="${escape(payment.note)}"></label>
    <label>Link to record<select name="record" required><option value="">Choose a record</option>
      ${records.map(record => `<option value="${record.id}">${escape(record.title)} · ${categories[record.category].name}</option>`).join('')}</select></label>
    <p class="form-note">Check the amount and payment date before saving.</p>
    <div id="duplicate-sms"></div>
    <button type="submit" class="primary full">Save imported expense</button></form>`)
}
function confirm(title, message, callback) {
  modal(title, `<p>${escape(message)}</p><div class="sheet-actions">${primary('close', 'Cancel')}<button class="danger" id="confirm">Confirm</button></div>`)
  dialog.querySelector('#confirm').onclick = () => run(callback)
}
async function run(callback) {
  if (working) return
  working = true
  app.setAttribute('aria-busy', 'true')
  try { await callback() }
  catch (error) { toast(error?.message || 'Something went wrong. Try again.') }
  finally { working = false; app.removeAttribute('aria-busy') }
}
function navigate(target) {
  view = target
  if (target === 'library') { category = ''; query = ''; showArchived = false }
  render(true)
  const title = screen.querySelector('h1')
  title.tabIndex = -1
  title.focus({ preventScroll: true })
}
const budget = budgetController({ getState: () => state, commit, modal, dialog, primary, heading, escape, money, toast, today, render })
function changeMonth(amount) {
  const first = localDate(month + '-01')
  first.setMonth(first.getMonth() + amount)
  selected = dateKey(first)
  month = selected.slice(0, 7)
  render()
}
app.addEventListener('click', event => {
  const target = event.target.closest('[data-action]')
  if (!target || !state || working) return
  const { action, id } = target.dataset
  if (action.startsWith('budget-')) {
    run(() => budget.action(action, id))
    return
  }
  const record = state.records.find(item => item.id === id)
  switch (action) {
    case 'sms-import': smsImport(); break
    case 'sms-library': dialog.close(); navigate('library'); break
    case 'nav': navigate(id); break
    case 'category': category = id || ''; query = ''; render(true); break
    case 'add': edit(null, id); break
    case 'detail': detail(record); break
    case 'edit': edit(record); break
    case 'close': dialog.close(); break
    case 'settings': settings(); break
    case 'expense': expense(record); break
    case 'archive': run(() => update({ ...record, archived: !record.archived }, () => dialog.close())); break
    case 'complete': run(() => update(record.repeat === 'none' ? { ...record, completed: !record.completed }
      : { ...record, due: nextDue(record.due, record.repeat, today(), record.anchor), completed: false })); break
    case 'confirm-delete': confirm('Delete record?', 'This permanently deletes the record, its expenses and attachment.', () => remove(id)); break
    case 'remove-expense': {
      const [recordId, paymentId] = id.split(':')
      const owner = state.records.find(item => item.id === recordId)
      confirm('Delete expense?', 'This removes the expense from the record and spending totals.',
        () => update({ ...owner, payments: owner.payments.filter(item => item.id !== paymentId) }))
      break
    }
    case 'attachment': run(() => openAttachment(record)); break
    case 'today': selected = today(); month = selected.slice(0, 7); agenda = false; render(); break
    case 'month-view': agenda = false; render(); break
    case 'agenda': agenda = true; render(); break
    case 'day': selected = id; render(); screen.querySelector('[aria-pressed="true"][data-action="day"]')?.focus(); break
    case 'previous-month': changeMonth(-1); break
    case 'next-month': changeMonth(1); break
    case 'previous-year': year--; render(); break
    case 'next-year': year++; render(); break
    case 'bar': toast(target.getAttribute('aria-label')); break
    case 'export': run(exportBackup); break
    case 'demo': run(() => commit({ ...state, records: samples() })); break
    case 'clear-demo': confirm('Remove sample records?', 'This deletes all sample records and their expenses.', () => commit({ ...state, records: state.records.filter(item => !item.demo) })); break
  }
})
app.addEventListener('input', event => {
  if (event.target.id === 'search') {
    query = event.target.value
    document.querySelector('#results').innerHTML = libraryResults()
  }
})
app.addEventListener('change', event => {
  const element = event.target
  budget.change(element)
  if (element.id === 'insights-currency') {
    insightsCurrency = element.value
    render()
    document.querySelector('#insights-currency')?.focus()
  }
  if (element.id === 'archived') { showArchived = element.checked; render(); document.querySelector('#archived').focus() }
  if (element.id === 'overdue') { overdueOnly = element.checked; render(); document.querySelector('#overdue').focus() }
  if (element.id === 'record-category') {
    const key = element.value
    document.querySelector('#context-label').textContent = contextLabels[key][0]
    document.querySelector('#reference-label').textContent = contextLabels[key][1]
    document.querySelector('#due-label').textContent = categories[key].date
  }
  if (element.name === 'attachment' && element.files[0]) document.querySelector('#file-label').textContent = element.files[0].name
  if (working) return
  if (element.id === 'currency') run(() => commit({ ...state, currency: element.value }, settings))
  if (element.id === 'reminders') run(async () => {
    if (element.checked && (await LocalNotifications.requestPermissions()).display !== 'granted') {
      element.checked = false
      toast('Allow LifeDesk notifications in Android settings to enable reminders.')
      return
    }
    await commit({ ...state, reminders: element.checked }, settings)
  })
  if (element.id === 'import' && element.files[0]) run(async () => {
    const file = element.files[0]
    element.value = ''
    if (file.size > maxBackup) throw new Error('Backups must be under 100 MB to import.')
    let data
    try { data = JSON.parse(await file.text()) } catch { throw new Error('This file is not a valid LifeDesk backup.') }
    const restored = parseBackup(data)
    confirm('Restore backup?', `Replace this device’s Library and Budget with the backup? It contains ${restored.records.length} records and ${restored.budget.transactions.length} standalone transactions.`, () => commit({ ...state, ...restored }))
  })
})
app.addEventListener('submit', event => {
  event.preventDefault()
  const form = event.target
  const data = new FormData(form)
  if (form.id.startsWith('budget-')) {
    run(() => budget.submit(form.id, data, form.dataset.id))
    return
  }
  const record = state.records.find(item => item.id === form.dataset.id)
  run(async () => {
    if (form.id === 'sms-form') {
      const text = data.get('sms')
      const parsed = parseDebitSms(text)
      if (!parsed) throw new Error('No supported INR debit found. Paste one completed debit alert, or log the expense manually.')
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeSms(text)))
      smsFingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      if (duplicateSms(state.records, { smsFingerprint }, state.currency) === 'exact') throw new Error('This SMS has already been imported.')
      reviewSms(parsed)
      return
    }
    if (form.id === 'expense-form' || form.id === 'sms-expense-form') {
      const payment = { id: crypto.randomUUID(), cents: Math.round(Number(data.get('amount')) * 100), date: data.get('date'), note: data.get('note').trim() }
      if (!validDate(payment.date) || payment.date > today() || !Number.isInteger(payment.cents) || payment.cents < 1 || payment.cents > 999999999) throw new Error('Enter a valid amount and payment date.')
      if (form.id === 'expense-form') {
        await update({ ...record, payments: [...record.payments, payment] })
        return
      }
      const owner = state.records.find(item => item.id === data.get('record') && !item.archived && !item.demo)
      if (!owner || !smsFingerprint) throw new Error('Choose an active record to save this expense.')
      Object.assign(payment, { currency: 'INR', smsFingerprint })
      const duplicate = duplicateSms(state.records, payment, state.currency)
      if (duplicate === 'exact') throw new Error('This SMS has already been imported.')
      if (duplicate === 'likely' && data.get('allowDuplicate') !== payment.date + ':' + payment.cents) {
        const warning = form.querySelector('#duplicate-sms')
        warning.innerHTML = `<label class="filter"><input type="checkbox" name="allowDuplicate" value="${payment.date}:${payment.cents}"> An INR expense has this amount and date. Save as a separate expense.</label>`
        warning.querySelector('input').focus()
        return
      }
      await update({ ...owner, payments: [...owner.payments, payment] }, () => {
        insightsCurrency = 'INR'
        year = Number(payment.date.slice(0, 4))
        smsFingerprint = ''
        dialog.close()
        toast('Imported expense saved.')
      })
      return
    }
    const title = data.get('title').trim()
    const due = data.get('due')
    const repeat = data.get('repeat')
    if (!title) throw new Error('Enter a title for this record.')
    if ((due && !validDate(due)) || (!due && repeat !== 'none')) throw new Error('Enter a valid due date to set a repeat schedule.')
    let attachment = data.has('removeAttachment') ? undefined : record?.attachment
    const file = data.get('attachment')
    if (file.name) {
      const ext = extension(file.name)
      if (!Object.hasOwn(types, ext) || !file.size || file.size > maxFile) throw new Error('Choose a PDF or supported image up to 15 MB.')
      const name = file.name.length <= 255 ? file.name : file.name.slice(0, 254 - ext.length) + '.' + ext
      attachment = { name, blob: file.slice(0, file.size, types[ext]) }
    }
    const item = { ...record, id: record?.id ?? crypto.randomUUID(), title, due, repeat, category: data.get('category'),
      context: data.get('context').trim(), reference: data.get('reference').trim(), notes: data.get('notes').trim(),
      anchor: record && due === record.due ? record.anchor : Number(due.slice(8)),
      completed: due === record?.due && repeat === record?.repeat ? record.completed : false,
      archived: record?.archived ?? false, payments: record?.payments ?? [], attachment }
    if (record) await update(item)
    else await commit({ ...state, records: [item, ...state.records] })
  })
})

try {
  state = await load()
  render()
  if (native) {
    App.addListener('backButton', () => {
      if (working) return
      if (dialog.open) dialog.close()
      else if (view === 'library' && category) { category = ''; query = ''; render(true) }
      else if (view !== 'home') navigate('home')
      else App.minimizeApp()
    })
    App.addListener('resume', () => { if (!working) render() })
    LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
      const record = state.records.find(item => item.id === notification.extra?.recordId)
      if (record) detail(record)
    })
  }
} catch {
  screen.innerHTML = empty('albums-outline', 'LifeDesk couldn’t open', 'Close and reopen the app to retry.')
}
