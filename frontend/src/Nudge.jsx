import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { base, leave } from './motion.jsx'
import { useApp } from './ctx.jsx'

/** A small award-style card over the top of the pile. It never blocks a swipe.
 *  A tap on it runs `onOpen`. It leaves by itself after `ms`, and the gold border runs out to show the time left.
 *  The timer starts once: the callback is kept in a ref, so a re-render of the app does not restart it. */
export default function Nudge({ icon = '★', title, hint, ms = 4000, onOpen, onDone }) {
  const { t } = useApp()
  const done = useRef(onDone)
  done.current = onDone
  const ring = useRef(null)
  const box = useRef(null)
  const [paths, setPaths] = useState(null)
  // Two lines run from the left middle over the top and under the bottom to the right middle. They shrink back from the right.
  useLayoutEffect(() => {
    const w = box.current.offsetWidth, h = box.current.offsetHeight // layout size: the entrance scale must not count
    const o = 0.75, r = 15.25, R = w - o, B = h - o, m = h / 2
    setPaths([
      `M${o} ${m}V${o + r}A${r} ${r} 0 0 1 ${o + r} ${o}H${R - r}A${r} ${r} 0 0 1 ${R} ${o + r}V${m}`,
      `M${o} ${m}V${B - r}A${r} ${r} 0 0 0 ${o + r} ${B}H${R - r}A${r} ${r} 0 0 0 ${R} ${B - r}V${m}`,
    ])
  }, [])
  useEffect(() => {
    const id = setTimeout(() => done.current(), ms)
    // The border runs out from the right toward the left.
    const as = [...(ring.current?.querySelectorAll('path') || [])].map((p) => p.animate?.([{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }], { duration: ms, easing: 'linear', fill: 'forwards' }))
    return () => {
      clearTimeout(id)
      as.forEach((a) => a?.cancel())
    }
  }, [ms, paths])
  return (
    <motion.div
      ref={box}
      className="nudge"
      style={{ x: '-50%' }}
      initial={{ opacity: 0, y: -14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: base }}
      exit={{ opacity: 0, y: -8, transition: leave }}
    >
      <button type="button" className="nudge__main" onClick={onOpen}>
        <span className="nudge__badge" aria-hidden="true">{icon}</span>
        <span className="nudge__text">
          <strong>{title}</strong>
          <span>{hint}</span>
        </span>
      </button>
      <button type="button" className="nudge__x" onClick={onDone} aria-label={t('taste_close')}>×</button>
      <svg ref={ring} className="nudge__ring" aria-hidden="true">
        {paths && paths.map((d) => <path key={d} d={d} pathLength="1" strokeDasharray="1" />)}
      </svg>
    </motion.div>
  )
}
