import { AnimatePresence, motion } from 'framer-motion'
import { Stars } from './ui.jsx'
import { base, leave } from './motion.jsx'
import { useApp } from './ctx.jsx'

export const PROGRESS = ['finished', 'watching', 'dropped']
export const REASONS = ['unknown', 'not_interested', 'later']

/** The optional questions after a decision. Seen: stars, worth a rewatch, and for a series how far you got.
 *  Not now: why. `values` holds the saved answers, `onPick(patch)` saves one. */
export default function FollowFields({ item, status, values, onPick }) {
  const { t } = useApp()
  if (status === 'watched') {
    const tv = item.media_type === 'tv'
    // A series asks how far you got first. Stars and rewatch come after Finished (movies show them at once).
    const rate = !tv || values.progress === 'finished'
    return (
      <div className="follow">
        {tv && (
          <div className="seg">
            {PROGRESS.map((p) => (
              <button key={p} type="button" className={values.progress === p ? 'on' : ''} onClick={() => onPick({ progress: p })}>{t(`p_${p}`)}</button>
            ))}
          </div>
        )}
        <AnimatePresence initial={false}>
          {rate && (
            <motion.div key="rate" style={{ overflow: 'hidden' }} initial={{ height: 0, opacity: 0, y: -8 }} animate={{ height: 'auto', opacity: 1, y: 0, transition: base }} exit={{ height: 0, opacity: 0, transition: leave }}>
              <div className="follow__row">
                <Stars value={values.rating} onChange={(n) => onPick({ rating: n })} />
                <button type="button" className={`chip rewatch${values.rewatch ? ' on' : ''}`} aria-pressed={!!values.rewatch} onClick={() => onPick({ rewatch: !values.rewatch })}>
                  {t('d_rewatch')}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    )
  }
  if (status === 'not_now') {
    return (
      <div className="follow">
        <div className="seg">
          {REASONS.map((r) => (
            <button key={r} type="button" className={values.not_now_reason === r ? 'on' : ''} onClick={() => onPick({ not_now_reason: r })}>{t(`r_${r}`)}</button>
          ))}
        </div>
      </div>
    )
  }
  return null
}
