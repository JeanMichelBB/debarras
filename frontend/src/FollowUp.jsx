import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { setDetails } from './actions.js'
import FollowFields from './FollowFields.jsx'
import { base, leave } from './motion.jsx'
import { useApp } from './ctx.jsx'

const STAY_MS = 7000

/** Quick, optional questions right after a swipe. It leaves by itself; the next swipe replaces it. */
export default function FollowUp({ item, status, onDone }) {
  const { t, notify, errorText } = useApp()
  const [values, setValues] = useState({})
  const timer = useRef(null)
  const [run, setRun] = useState(0) // a new number restarts the countdown bar and the fade
  const fade = useRef(null)
  const [from, setFrom] = useState({ bar: 1, op: 1 }) // where the bar and the opacity were when an answer came in
  const arm = () => {
    // Refill from where the countdown had reached, so a tap shows the bar growing back and the bar brightening.
    const el = fade.current
    if (el) {
      const bar = el.querySelector('.followup__count')
      setFrom({ bar: new DOMMatrix(getComputedStyle(bar).transform).a, op: Number(getComputedStyle(el).opacity) })
    }
    setRun((n) => n + 1)
    clearTimeout(timer.current)
    timer.current = setTimeout(onDone, STAY_MS)
  }
  useEffect(() => {
    arm()
    return () => clearTimeout(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pick = async (patch) => {
    arm() // an answer keeps the bar a little longer, so a second answer fits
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
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0, transition: base }}
      exit={{ opacity: 0, y: 8, transition: leave }}
    >
      <div ref={fade} className={`followup__fade${run % 2 ? ' odd' : ''}`} style={{ '--stay': `${STAY_MS}ms`, '--from-bar': from.bar, '--from-op': from.op }}>
        <p className="followup__title">{t(status === 'watched' ? 'fu_seen' : 'fu_not_now', { title: item.title })}</p>
        <FollowFields item={item} status={status} values={values} onPick={pick} />
        <span className={`followup__count${run % 2 ? ' odd' : ''}`} aria-hidden="true" />
      </div>
    </motion.div>
  )
}
