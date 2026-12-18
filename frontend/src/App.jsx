import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, getToken, setOnUnauthorized, setToken } from './api.js'
import { normalizeLang, translate } from './i18n.js'
import { bumpGuestSwipes, isOnboarded, isTutorialSeen, loadLang, markSaveAsked, markTasteSeen, saveAskDue, markTutorialSeen, pushHistory, resetTutorial, saveLang, tasteSeen } from './storage.js'
import { EVT_SWIPE, EVT_UNDO } from './actions.js'
import { AppCtx } from './ctx.jsx'
import AuthScreen from './AuthScreen.jsx'
import Onboarding from './Onboarding.jsx'
import Tutorial from './Tutorial.jsx'
import AppSkeleton from './Skeleton.jsx'
import Sort from './Sort.jsx'
import Lists from './Lists.jsx'
import Collections from './Collections.jsx'
import Taste from './Taste.jsx'
import FollowUp from './FollowUp.jsx'
import Settings from './Settings.jsx'
import DetailSheet from './DetailSheet.jsx'
import { HistorySheet, PersonSheet, Trail } from './Explore.jsx'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { base, snap, soft } from './motion.jsx'
import { IconButton, Sheet, Toast } from './ui.jsx'
import { AboutSheet } from './Credits.jsx'
import SaveProgress from './SaveProgress.jsx'
import Nudge from './Nudge.jsx'

// Dev only: add ?skeleton to the address to hold the full-app skeleton for testing.
const HOLD_SKELETON = import.meta.env.DEV && new URLSearchParams(window.location.search).has('skeleton')

// Dev only: add ?onboarding to the address to open the first-run filters page for testing.
const FORCE_ONBOARDING = import.meta.env.DEV && new URLSearchParams(window.location.search).has('onboarding')

// Dev only: add ?taste or ?save to the address to show that nudge at once.
const FORCE_TASTE = import.meta.env.DEV && new URLSearchParams(window.location.search).has('taste')
const FORCE_SAVE = import.meta.env.DEV && new URLSearchParams(window.location.search).has('save')

export default function App() {
  const [lang, setLangState] = useState(() => normalizeLang(loadLang()))
  const [token, setTokenState] = useState(getToken())
  const [user, setUser] = useState(null)
  const [bootError, setBootError] = useState(false)
  const [onboarding, setOnboarding] = useState(FORCE_ONBOARDING)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [saveNudge, setSaveNudge] = useState(FORCE_SAVE) // the passkey offer is a small card too, not a sheet
  const [saveOpen, setSaveOpen] = useState(false) // a guest is offered to keep their progress
  const [followUp, setFollowUp] = useState(null) // quick questions after a swipe: stars, why, series progress
  const [tasteNudge, setTasteNudge] = useState(FORCE_TASTE) // a small card over the pile offers the taste card; it never blocks a swipe
  const [tasteOpen, setTasteOpen] = useState(false) // the taste card: at 25 swipes, again at 100, or from Settings
  const [panel, setPanel] = useState(null) // 'lists' | 'collections' | 'settings': the sheet opened from the bottom bar
  const [stack, setStack] = useState([]) // sheets opened on top of it: titles, people, history
  const [closeSignal, setCloseSignal] = useState(0)
  const [wantCount, setWantCount] = useState(0)
  const [showGuide, setShowGuide] = useState(() => !isTutorialSeen())
  const [similar, setSimilar] = useState(null) // { kind, label, query, n } asks Sort to show a themed pile
  const [toast, setToast] = useState(null)
  const [actionsSlot, setActionsSlot] = useState(null) // where the Sort screen puts its filter and undo buttons in the bar
  const toastTimer = useRef(null)

  const t = useCallback((key, vars) => translate(lang, key, vars), [lang])

  const setLang = useCallback((l) => {
    const next = normalizeLang(l)
    saveLang(next)
    setLangState(next)
  }, [])

  // `action` ({ label, run }) adds one button to the toast, for a quick follow-up such as "Worth a rewatch".
  const notify = useCallback((text, kind = 'info', action = null) => {
    clearTimeout(toastTimer.current)
    setToast({ text, kind, action, id: Math.random() })
    toastTimer.current = setTimeout(() => setToast(null), action ? 5000 : 3500)
  }, [])

  const errorText = useCallback(
    (e, fallbackKey = 'error_generic') =>
      e?.code === 'network' ? t('e_network')
      : e?.code === 'session' ? t('e_session')
      : e?.code === 'rate' ? t('e_too_many')
      : t(fallbackKey),
    [t],
  )

  const signOut = useCallback(() => {
    setToken(null)
    setTokenState(null)
    setUser(null)
    setStack([])
    setPanel(null)
    setSimilar(null)
    setOnboarding(false)
  }, [])

  // Any 401 from the API signs the user out.
  useEffect(() => {
    setOnUnauthorized(() => {
      signOut()
      notify(translate(loadLang() || 'en', 'e_session'), 'error')
    })
  }, [signOut, notify])

  const refreshUser = useCallback(async () => {
    const u = await api.me()
    setUser(u)
    setLang(u.lang)
    return u
  }, [setLang])

  const boot = useCallback(() => {
    setBootError(false)
    refreshUser().catch((e) => {
      if (e?.status !== 401) setBootError(true)
    })
  }, [refreshUser])

  useEffect(() => {
    if (token) boot()
  }, [token, boot])

  // "Lists" count in the bar: titles waiting in Want to watch.
  useEffect(() => {
    if (!user) return undefined
    const load = () => api.stats().then((r) => setWantCount(r.want || 0)).catch(() => {})
    // The taste card opens once at 25 decisions and once more at 100, counted on the server.
    const onSwipe = (e) => {
      api.stats().then((r) => {
        setWantCount(r.want || 0)
        if (e.detail?.source !== 'deck') return
        const total = (r.want || 0) + (r.watched || 0) + (r.not_now || 0)
        const level = total >= 100 ? 100 : total >= 25 ? 25 : 0
        if (level > tasteSeen()) {
          markTasteSeen(level)
          setTasteNudge(true)
        }
      }).catch(() => {})
    }
    load()
    window.addEventListener(EVT_SWIPE, onSwipe)
    window.addEventListener(EVT_UNDO, load)
    return () => {
      window.removeEventListener(EVT_SWIPE, onSwipe)
      window.removeEventListener(EVT_UNDO, load)
    }
  }, [user])

  // After a Seen or Not now swipe, the follow-up questions appear. Want has none. Undo or the next swipe clears them.
  useEffect(() => {
    if (!user) return undefined
    const onSwipe = (e) => {
      const { status, item, source } = e.detail || {}
      if (source !== 'deck') return
      setFollowUp(status === 'want' ? null : { item, status, n: Math.random() })
    }
    const clear = () => setFollowUp(null)
    window.addEventListener(EVT_SWIPE, onSwipe)
    window.addEventListener(EVT_UNDO, clear)
    return () => {
      window.removeEventListener(EVT_SWIPE, onSwipe)
      window.removeEventListener(EVT_UNDO, clear)
    }
  }, [user])

  // The taste card and the save prompt come first: they clear the follow-up bar instead of sitting under it.
  useEffect(() => {
    if (tasteOpen || saveOpen || aboutOpen) setFollowUp(null)
  }, [tasteOpen, saveOpen, aboutOpen])

  // A guest is asked after 15 swipes whether to keep their progress, then reminded after every 20 more.
  const isGuest = !!user?.guest
  useEffect(() => {
    if (!isGuest) return undefined
    const onSwipe = () => {
      const n = bumpGuestSwipes()
      if (saveAskDue(n)) {
        markSaveAsked(n)
        setSaveNudge(true)
      }
    }
    window.addEventListener(EVT_SWIPE, onSwipe)
    return () => window.removeEventListener(EVT_SWIPE, onSwipe)
  }, [isGuest])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const onAuthed = ({ token: tk, isNew, recovered }) => {
    setToken(tk)
    setTokenState(tk)
    if (isNew && !isOnboarded()) setOnboarding(true)
    if (recovered) notify(translate(lang, 'recovery_after'))
  }

  // Sheets: the bar opens one panel; anything opened from inside it stacks on top.
  // Closing or saving pops one level, so you land back on the sheet you came from.
  const closeAll = useCallback(() => {
    setStack([])
    setPanel(null)
  }, [])
  const popSheet = useCallback(() => setStack((s) => s.slice(0, -1)), [])
  const push = useCallback((entry) => {
    if (entry.type === 'detail' || entry.type === 'person') pushHistory(entry)
    setStack((s) => {
      const top = s[s.length - 1]
      const same = top && top.type === entry.type && (entry.type === 'detail' ? top.item.tmdb_id === entry.item.tmdb_id && top.item.media_type === entry.item.media_type : top.id === entry.id)
      return same ? s : [...s, entry]
    })
  }, [])
  const openDetails = useCallback((item, status = null) => {
    const slim = { media_type: item.media_type, tmdb_id: item.tmdb_id, title: item.title, year: item.year, poster: item.poster }
    push({ type: 'detail', item: slim, status, name: item.title, icon: item.poster || null })
  }, [push])
  const openPerson = useCallback((p) => push({ type: 'person', id: p.id, name: p.name, icon: p.photo || null, photo: p.photo || null }), [push])
  const openFromHistory = useCallback((e) => push(e), [push])
  const showPile = useCallback((kind, label, query) => {
    closeAll()
    setSimilar({ kind, label, query, n: Date.now() })
  }, [closeAll])
  const showSimilar = useCallback((item) => showPile('title', item.title, { like: `${item.media_type}:${item.tmdb_id}` }), [showPile])
  const showPersonPile = useCallback((p) => showPile('person', p.name, { person: p.id }), [showPile])
  const showCompanyPile = useCallback((c) => showPile('company', c.name, { company: c.id }), [showPile])
  // Coming soon is its own pile: it never mixes into the normal one. Up and left only; Seen is off.
  const showSoon = useCallback(() => showPile('soon', t('soon_open'), { source: 'soon', limit: 30 }), [showPile, t])
  // The titles flagged "Worth a rewatch", as a pile of their own.
  const showRewatch = useCallback(() => showPile('rewatch', t('l_rewatch_pile'), { source: 'rewatch', limit: 30 }), [showPile, t])
  const showTaste = useCallback(() => {
    setTasteOpen(false)
    showPile('taste', t('taste_title'), { source: 'related', limit: 20 })
  }, [showPile, t])
  const openPanel = useCallback((name) => {
    setCloseSignal((n) => n + 1)
    setStack([])
    setPanel(name)
  }, [])
  const togglePanel = useCallback((name) => {
    setCloseSignal((n) => n + 1)
    setStack([])
    setPanel((p) => (p === name && stack.length === 0 ? null : name))
  }, [stack.length])

  const ctx = useMemo(() => ({ t, lang, notify, errorText }), [t, lang, notify, errorText])

  let body
  if (HOLD_SKELETON) body = <AppSkeleton />
  else if (!token) body = <AuthScreen onAuthed={onAuthed} />
  else if (bootError)
    body = (
      <main className="auth">
        <p className="notice notice--error">{t('e_network')}</p>
        <button type="button" className="btn btn--primary" onClick={boot}>{t('retry')}</button>
      </main>
    )
  else if (!user)
    body = <AppSkeleton />
  else if (onboarding) body = <Onboarding onDone={() => setOnboarding(false)} />
  else {
    const full = [
      ...(panel ? [{ type: 'panel', name: { lists: t('nav_lists'), collections: t('nav_collections'), settings: t('nav_settings') }[panel], icon: null }] : []),
      ...stack,
    ]
    const jump = (i) => setStack(full.slice(panel ? 1 : 0, i + 1))
    const trail = full.length > 1 ? <Trail entries={full} onJump={jump} onBack={popSheet} /> : null
    body = (
      <div className="shell">
        <header className="topbar">
          <div className="topbar__row">
            <span className="wordmark">{t('app_name')}</span>
            <button type="button" className="linkbtn" onClick={() => setAboutOpen(true)}>{t('auth_about')}</button>
          </div>
        </header>
        <div className="screens">
          <Sort active sheetOpen={!!panel || stack.length > 0 || tasteOpen} openDetails={openDetails} actionsSlot={actionsSlot} similar={similar} closeSignal={closeSignal} onBeforeFilters={closeAll} onSoon={showSoon} />
        </div>
        <motion.nav className="dock" aria-label="Main" initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={soft}>
          <motion.button type="button" className={`dock__lists${panel === 'lists' ? ' on' : ''}`} aria-pressed={panel === 'lists'} onClick={() => togglePanel('lists')} whileTap={{ scale: 0.94 }} transition={snap}>
            {panel === 'lists' && <motion.span layoutId="dock-pill" className="dock__pill" style={{ borderRadius: 999 }} transition={base} />}
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>
            <span>{t('nav_lists')}</span>
            {wantCount > 0 && <small>{wantCount}</small>}
          </motion.button>
          <div className="dock__right">
            <span ref={setActionsSlot} className="topbar__slot" />
            <IconButton icon="gear" label={t('nav_settings')} on={panel === 'settings'} pill onClick={() => togglePanel('settings')} />
          </div>
        </motion.nav>
        <AnimatePresence>
          {tasteNudge && !panel && stack.length === 0 && !tasteOpen && !saveOpen && !aboutOpen ? (
            <Nudge key="taste-nudge" title={t('taste_nudge')} hint={t('taste_nudge_hint')} onOpen={() => { setTasteNudge(false); setTasteOpen(true) }} onDone={() => setTasteNudge(false)} />
          ) : saveNudge && !tasteNudge && !panel && stack.length === 0 && !tasteOpen && !saveOpen && !aboutOpen ? (
            <Nudge key="save-nudge" icon="↑" ms={12000} title={t('save_title')} hint={t('save_nudge_hint')} onOpen={() => { setSaveNudge(false); setSaveOpen(true) }} onDone={() => setSaveNudge(false)} />
          ) : null}
        </AnimatePresence>
        <AnimatePresence>
          {followUp && !panel && stack.length === 0 && !tasteOpen && !saveOpen && !aboutOpen && <FollowUp key={followUp.n} item={followUp.item} status={followUp.status} onDone={() => setFollowUp(null)} />}
        </AnimatePresence>
        {showGuide && !panel && stack.length === 0 && <Tutorial onDone={() => { markTutorialSeen(); setShowGuide(false) }} />}
        <AnimatePresence>
          {aboutOpen && <AboutSheet key="about" onClose={() => setAboutOpen(false)} />}
          {saveOpen && <SaveProgress key="save" onClose={() => setSaveOpen(false)} onSaved={refreshUser} />}
          {panel === 'lists' && (
            <Sheet key="lists" onClose={closeAll} title={t('nav_lists')} wide tall covered={stack.length > 0}>
              <h2 className="sheet__title">{t('nav_lists')}</h2>
              <Lists openDetails={openDetails} guest={isGuest} onSave={() => setSaveOpen(true)} onCollections={() => openPanel('collections')} onRewatch={showRewatch} />
            </Sheet>
          )}
          {panel === 'collections' && (
            <Sheet key="collections" onClose={closeAll} title={t('nav_collections')} wide tall covered={stack.length > 0}>
              <h2 className="sheet__title">{t('nav_collections')}</h2>
              <Collections openDetails={openDetails} />
            </Sheet>
          )}
          {panel === 'settings' && (
            <Settings key="settings" onSave={() => setSaveOpen(true)} user={user} setLang={setLang} refreshUser={refreshUser} signOut={signOut} onClose={closeAll} covered={stack.length > 0}
              onHistory={() => push({ type: 'history', name: t('h_title'), icon: null })}
              onTaste={() => setTasteOpen(true)}
              onShowGuide={() => { resetTutorial(); setShowGuide(true); closeAll() }} />
          )}
          {stack.map((e, i) => {
            const top = i === stack.length - 1
            const head = top ? trail : null
            const covered = !top
            if (e.type === 'detail') {
              return <DetailSheet key={`${i}:${e.item.media_type}:${e.item.tmdb_id}`} item={e.item} status={e.status} onClose={popSheet} onSimilar={showSimilar} onPerson={openPerson} onCompany={showCompanyPile} onOpen={openDetails} head={head} covered={covered} />
            }
            if (e.type === 'person') {
              return <PersonSheet key={`${i}:p${e.id}`} person={e} onClose={popSheet} onOpen={openDetails} onMore={showPersonPile} head={head} covered={covered} />
            }
            return <HistorySheet key={`${i}:h`} onClose={popSheet} onOpen={openFromHistory} head={head} covered={covered} />
          })}
          {tasteOpen && <Taste key="taste" onClose={() => setTasteOpen(false)} onMore={showTaste} />}
        </AnimatePresence>
      </div>
    )
  }

  return (
    <AppCtx.Provider value={ctx}>
      <MotionConfig reducedMotion="user">
        {body}
        <Toast toast={toast} onAction={() => { toast?.action?.run(); setToast(null) }} />
      </MotionConfig>
    </AppCtx.Provider>
  )
}
