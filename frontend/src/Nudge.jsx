import { useEffect } from 'react'
import { motion } from 'framer-motion'
import { base, leave } from './motion.jsx'
import { useApp } from './ctx.jsx'

/** A small award-style card over the top of the pile. It never blocks a swipe.
 *  A tap on it runs `onOpen`. It leaves by itself after `ms`. */
export default function Nudge({ icon = '★', title, hint, ms = 9000, onOpen, onDone }) {
  const { t } = useApp()
  useEffect(() => {
    const id = setTimeout(onDone, ms)
    return () => clearTimeout(id)
  }, [onDone, ms])
  return (
    <motion.div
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
    </motion.div>
  )
}
