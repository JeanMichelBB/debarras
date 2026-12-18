import { EMPTY_FILTERS } from './swipeLogic.js'

const FILTERS_KEY = 'debarras_filters'
const LANG_KEY = 'debarras_lang'
const ONBOARDED_KEY = 'debarras_onboarded'
const TUTORIAL_KEY = 'debarras_tutorial'

export function loadFilters() {
  try {
    return { ...EMPTY_FILTERS, ...JSON.parse(localStorage.getItem(FILTERS_KEY) || '{}') }
  } catch {
    return { ...EMPTY_FILTERS }
  }
}
export const saveFilters = (f) => localStorage.setItem(FILTERS_KEY, JSON.stringify(f))

export const loadLang = () => localStorage.getItem(LANG_KEY)
export const saveLang = (l) => localStorage.setItem(LANG_KEY, l)

export const isOnboarded = () => localStorage.getItem(ONBOARDED_KEY) === '1'
export const markOnboarded = () => localStorage.setItem(ONBOARDED_KEY, '1')

export const isTutorialSeen = () => localStorage.getItem(TUTORIAL_KEY) === '1'
export const markTutorialSeen = () => localStorage.setItem(TUTORIAL_KEY, '1')
export const resetTutorial = () => localStorage.removeItem(TUTORIAL_KEY)

// Sheets the user opened (titles, people, studios), newest first. Kept on this device only.
const HISTORY_KEY = 'debarras_history'
const HISTORY_MAX = 30
export const historyKey = (e) => (e.type === 'detail' ? `${e.item.media_type}:${e.item.tmdb_id}` : `${e.type}:${e.id}`)

export function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
export function pushHistory(entry) {
  const { status, ...rest } = entry // a stored status would go stale
  const list = loadHistory().filter((x) => historyKey(x) !== historyKey(rest))
  list.unshift({ ...rest, at: Date.now() })
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX)))
}
export const clearHistory = () => localStorage.removeItem(HISTORY_KEY)

// Lists remembers the last tab and sort. Want to watch is the default: it is the backlog.
export const loadListsPrefs = () => ({
  tab: localStorage.getItem('debarras_lists_tab') || 'want',
  sort: localStorage.getItem('debarras_lists_sort') || 'recent',
})
export const saveListsTab = (v) => localStorage.setItem('debarras_lists_tab', v)
export const saveListsSort = (v) => localStorage.setItem('debarras_lists_sort', v)

// Guest accounts: the app asks whether to keep the progress after 15 swipes,
// then reminds again after every 20 more swipes until the guest creates a passkey.
const GUEST_SWIPES_KEY = 'debarras_guest_swipes'
const SAVE_ASKED_AT_KEY = 'debarras_save_asked_at'
export const SAVE_FIRST_AT = 15
export const SAVE_REMIND_EVERY = 20
export const bumpGuestSwipes = () => {
  const n = Number(localStorage.getItem(GUEST_SWIPES_KEY) || 0) + 1
  localStorage.setItem(GUEST_SWIPES_KEY, String(n))
  return n
}
/** True when it is time to ask (or ask again). The old "asked" flag counts as asked at swipe 15. */
export const saveAskDue = (swipes) => {
  const at = localStorage.getItem(SAVE_ASKED_AT_KEY)
  if (at === null) return swipes >= (localStorage.getItem('debarras_save_asked') === '1' ? SAVE_FIRST_AT + SAVE_REMIND_EVERY : SAVE_FIRST_AT)
  return swipes - Number(at) >= SAVE_REMIND_EVERY
}
export const markSaveAsked = (swipes) => localStorage.setItem(SAVE_ASKED_AT_KEY, String(swipes))

// Taste card: shown once at 25 swipes and once more at 100 (kept per device).
const TASTE_SEEN_KEY = 'debarras_taste_seen'
export const tasteSeen = () => Number(localStorage.getItem(TASTE_SEEN_KEY) || 0)
export const markTasteSeen = (n) => localStorage.setItem(TASTE_SEEN_KEY, String(n))
