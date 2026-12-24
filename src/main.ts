import { Capacitor } from '@capacitor/core'
import './index.css'
import { markAppReady, syncUpdate } from './ota.ts'
import { fetchDay, fetchRecent, savedRecent } from './lottery.ts'
import type { Day } from './lottery.ts'

function requiredElement<T extends HTMLElement>(
  selector: string,
  type: new () => T,
): T {
  const el = document.querySelector(selector)
  if (!(el instanceof type)) {
    throw new Error(`Missing element: ${selector}`)
  }
  return el
}

const ui = {
  tabs: requiredElement('#day-tabs', HTMLElement),
  pickDate: requiredElement('#pick-date', HTMLElement),
  pickSub: requiredElement('#pick-sub', HTMLElement),
  pickMain: requiredElement('#pick-main', HTMLElement),
  dateInput: requiredElement('#date-input', HTMLInputElement),
  dayLabel: requiredElement('#day-label', HTMLElement),
  board: requiredElement('#board', HTMLElement),
  error: requiredElement('#error', HTMLElement),
  toast: requiredElement('#toast', HTMLElement),
}

const ROW_LABELS: [key: string, label: string, short: string][] = [
  ['g8', 'Giải tám', 'G8'],
  ['g7', 'Giải bảy', 'G7'],
  ['g6', 'Giải sáu', 'G6'],
  ['g5', 'Giải năm', 'G5'],
  ['g4', 'Giải tư', 'G4'],
  ['g3', 'Giải ba', 'G3'],
  ['g2', 'Giải nhì', 'G2'],
  ['g1', 'Giải nhất', 'G1'],
  ['db', 'Giải ĐB', 'ĐB'],
]

let recent: Day[] = []
let current: Day | undefined
let loading = false
let toastTimer = 0

function showToast(text: string) {
  ui.toast.textContent = text
  ui.toast.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    ui.toast.hidden = true
  }, 2200)
}

// d/m/yyyy -> yyyy-mm-dd for <input type="date">
function toIso(display: string): string | undefined {
  const found = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(display.trim())
  if (!found) {
    return undefined
  }
  const [, d, m, y] = found
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}

function todayIso(): string {
  const now = new Date()
  const offset = now.getTimezoneOffset() * 60 * 1000
  return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

function renderLoading() {
  ui.board.replaceChildren()
  const wrap = document.createElement('div')
  wrap.className = 'board-loading'
  const spinner = document.createElement('div')
  spinner.className = 'spinner'
  const text = document.createElement('span')
  text.textContent = 'Đang tải kết quả…'
  wrap.append(spinner, text)
  ui.board.append(wrap)
}

const WD_MAP: Record<string, string> = {
  hai: 'T2',
  ba: 'T3',
  tư: 'T4',
  năm: 'T5',
  sáu: 'T6',
  bảy: 'T7',
}

function shortWeekday(raw: string): string {
  const normalized = raw.toLowerCase().trim()
  if (normalized.includes('chủ nhật')) {
    return 'CN'
  }
  for (const [key, val] of Object.entries(WD_MAP)) {
    if (normalized.includes(key)) {
      return val
    }
  }
  return raw
}

function renderTabs() {
  ui.tabs.replaceChildren()
  const active = ui.dateInput.value
  const today = todayIso()

  for (const day of recent) {
    const iso = toIso(day.date)
    const isToday = iso === today
    const button = document.createElement('button')
    button.type = 'button'
    button.className = iso === active ? 'chip is-on' : 'chip'
    button.setAttribute('aria-selected', String(iso === active))

    const shortWd = shortWeekday(day.weekday)
    const shortDate = iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : day.date.slice(0, 5)

    const sub = document.createElement('span')
    sub.className = 'chip-sub'
    sub.textContent = isToday ? 'Nay' : shortWd

    const main = document.createElement('span')
    main.className = 'chip-main'
    main.textContent = shortDate

    button.append(sub, main)

    button.addEventListener('click', () => {
      current = day
      if (iso) {
        ui.dateInput.value = iso
      }
      ui.error.hidden = true
      renderTabs()
      renderBoard()
    })
    ui.tabs.append(button)
  }

  // a date outside the strip shows in the picker cell, year included
  const picked = active !== '' && !recent.some((day) => toIso(day.date) === active)
  ui.pickDate.classList.toggle('is-on', picked)
  ui.pickSub.textContent = picked ? active.slice(0, 4) : 'Chọn'
  ui.pickMain.textContent = picked
    ? `${active.slice(8, 10)}/${active.slice(5, 7)}`
    : 'Ngày'
}

function renderBoard() {
  const day = current
  ui.board.replaceChildren()
  if (!day) {
    ui.dayLabel.textContent = 'Xổ số miền Nam'
    return
  }

  ui.dayLabel.textContent = `Xổ số miền Nam ${day.weekday}, ${day.date}`

  const table = document.createElement('table')
  table.className = 'kq'
  table.style.setProperty('--cols', String(day.provinces.length))
  table.setAttribute('aria-label', `Kết quả xổ số miền Nam ${day.weekday}, ${day.date}`)

  const thead = document.createElement('thead')
  const headRow = document.createElement('tr')
  const corner = document.createElement('th')
  corner.className = 'corner'
  corner.scope = 'col'
  corner.setAttribute('aria-label', 'Giải')
  headRow.append(corner)
  for (const province of day.provinces) {
    const th = document.createElement('th')
    th.scope = 'col'
    th.textContent = province.name
    headRow.append(th)
  }
  thead.append(headRow)

  const tbody = document.createElement('tbody')
  for (const [key, label, short] of ROW_LABELS) {
    if (!day.provinces.some((p) => p.prizes[key]?.length)) {
      continue
    }
    const tr = document.createElement('tr')
    if (key === 'db') {
      tr.className = 'is-special'
    } else if (key === 'g8') {
      tr.className = 'is-top'
    }
    const th = document.createElement('th')
    th.scope = 'row'
    th.textContent = short
    th.setAttribute('aria-label', label)
    tr.append(th)
    for (const province of day.provinces) {
      const td = document.createElement('td')
      for (const number of province.prizes[key] ?? []) {
        const line = document.createElement('span')
        line.className = 'num'
        line.textContent = number
        td.append(line)
      }
      tr.append(td)
    }
    tbody.append(tr)
  }

  table.append(thead, tbody)
  ui.board.append(table)
}

// a picked date never enters the 7-day strip: that strip stays "the last 7 draws"
async function showDay(iso: string) {
  ui.error.hidden = true
  renderTabs()
  renderLoading()
  try {
    const day = await fetchDay(iso)
    // another day was picked while this one was loading
    if (ui.dateInput.value !== iso) {
      return
    }
    current = day
    renderBoard()
  } catch (error) {
    if (ui.dateInput.value !== iso) {
      return
    }
    current = undefined
    renderBoard()
    ui.error.textContent =
      error instanceof Error ? error.message : 'Không tải được kết quả'
    ui.error.hidden = false
  }
}

// swaps in a new 7-day list without moving the user off the day they are reading;
// someone on the newest day follows along to the new newest day
function showRecent(days: Day[]) {
  const active = ui.dateInput.value
  const wasNewest = !current || active === toIso(recent[0]?.date ?? '')
  const shown = wasNewest ? days[0] : days.find((day) => toIso(day.date) === active)
  recent = days
  if (shown) {
    current = shown
    ui.dateInput.value = toIso(shown.date) ?? ''
    ui.error.hidden = true
    renderBoard()
  }
  renderTabs()
}

async function loadRecent() {
  if (loading) {
    return
  }
  loading = true
  if (recent.length === 0) {
    const saved = savedRecent()
    if (saved.length > 0) {
      showRecent(saved)
    } else if (!current) {
      ui.error.hidden = true
      renderLoading()
    }
  }
  try {
    showRecent(await fetchRecent())
  } catch (error) {
    if (current) {
      showToast('Không cập nhật được, đang hiện kết quả đã lưu')
      return
    }
    renderBoard()
    ui.error.textContent =
      error instanceof Error ? error.message : 'Không tải được kết quả'
    ui.error.hidden = false
  } finally {
    loading = false
  }
}

ui.dateInput.addEventListener('change', () => {
  const iso = ui.dateInput.value
  if (iso) {
    void showDay(iso)
  }
})

// past days are permanent in KV; today may not have drawn yet
ui.dateInput.max = todayIso()

// updates are silent: check on launch, on every foreground return, and hourly.
// A newer bundle is downloaded and applied on the spot - no prompt, no button.
const AUTO_CHECK_MS = 60 * 60 * 1000
let autoCheckTimer = 0

async function autoUpdate() {
  if (!Capacitor.isNativePlatform() || loading) {
    return
  }
  const applied = await syncUpdate(false)
  if (applied) {
    showToast('Đã cập nhật bản mới')
  }
}

function startAutoUpdate() {
  // notifyAppReady must resolve first: if the native side times out waiting for it,
  // it rolls the current bundle back and a relaunch would re-download the same update
  void markAppReady().then(() => syncUpdate(true))
  window.clearInterval(autoCheckTimer)
  autoCheckTimer = window.setInterval(() => {
    void autoUpdate()
  }, AUTO_CHECK_MS)
}

void loadRecent()

if (Capacitor.isNativePlatform()) {
  startAutoUpdate()
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    void autoUpdate()
    void loadRecent()
  }
})
