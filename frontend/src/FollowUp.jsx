import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { setDetails } from './actions.js'
import FollowFields from './FollowFields.jsx'
import { base, leave } from './motion.jsx'
import { useApp } from './ctx.jsx'

const STAY_MS = 7000
const REFILL_MS = 280

/** Quick, optional questions right after a swipe. It leaves by itself; the next swipe replaces it.
 *  The countdown line and the fade run with the Web Animations API, not CSS keyframes: Safari on iPhone
 *  resolves var() inside @keyframes badly, and a "reduce motion" setting must not freeze a timer. */
export default function FollowUp({ item, status, onDone }) {
  const { t, notify, errorText } = useApp()
  const [values, setValues] = useState({})
  const timer = useRef(null)
  const box = useRef(null)
  const bar = useRef(null)
  const anims = useRef([])

  const start = () => {
    const b = bar.current
    const f = box.current
    clearTimeout(timer.current)
    timer.current = setTimeout(onDone, STAY_MS)
    if (!b || !f || !b.animate) return
    // Refill from where the countdown had reached, so a tap shows the line growing back and the bar brightening.
    const scale = new DOMMatrix(getComputedStyle(b).transform).a
    const opacity = Number(getComputedStyle(f).opacity)
    anims.current.forEach((a) => a.cancel())
    const k = REFILL_MS / STAY_MS
    const opts = { duration: STAY_MS, easing: 'linear', fill: 'forwards' }
    anims.current = [
      b.animate([{ transform: `scaleX(${scale})` }, { transform: 'scaleX(1)', offset: k }, { transform: 'scaleX(0)' }], opts),
      f.animate([{ opacity }, { opacity: 1, offset: k }, { opacity: 1, offset: 0.6 }, { opacity: 0.15 }], opts),
    ]
  }

  useEffect(() => {
    start()
    return () => {
      clearTimeout(timer.current)
      anims.current.forEach((a) => a.cancel())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pick = async (patch) => {
    start() // an answer keeps the bar a little longer, so a second answer fits
    const before = values
    setValues({ ...values, ...patch })
    try {
      await setDetails(item, patch)
    } catch (e) {
      setValues(before)
      notify(errorText(e, 'save_failed'), 'error')
    }
  }

  return (
    <motion.div
      className="followup"
      role="group"
      aria-label={item.title}
      style={{ x: '-50%' }}
      initial={{ opacity: 0, y: 70 }}
      animate={{ opacity: 1, y: 0, transition: base }}
      exit={{ opacity: 0, y: 70, transition: leave }}
    >
      <div ref={box} className="followup__fade">
        <p className={`followup__title${item.media_type === 'tv' && status === 'watched' ? ' followup__title--sr' : ''}`}>{t(status === 'watched' ? 'fu_seen' : 'fu_not_now', { title: item.title })}</p>
        <FollowFields item={item} status={status} values={values} onPick={pick} />
        <span ref={bar} className="followup__count" aria-hidden="true" />
      </div>
    </motion.div>
  )
}
