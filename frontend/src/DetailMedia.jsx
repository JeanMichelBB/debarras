import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from './ctx.jsx'

export const BANNER_COUNT = 3

/** The banners at the top of the detail sheet. Swipe sideways when there is more than one. */
export function Banners({ items, title }) {
  const [at, setAt] = useState(0)
  const row = useRef(null)
  const onScroll = () => {
    const el = row.current
    if (el) setAt(Math.round(el.scrollLeft / el.clientWidth))
  }
  if (!items.length) return null
  return (
    <div className="banners">
      <div ref={row} className="banners__row" onScroll={onScroll}>
        {items.map((b, i) => (
          <img key={b.banner} src={b.banner} alt={i === 0 ? title : ''} loading={i === 0 ? 'eager' : 'lazy'} draggable="false" />
        ))}
      </div>
      {items.length > 1 && (
        <div className="banners__dots" aria-hidden="true">
          {items.map((b, i) => <i key={b.banner} className={i === at ? 'on' : ''} />)}
        </div>
      )}
    </div>
  )
}

/** A row of small pictures; a tap opens one full screen. */
export function Photos({ items, title }) {
  const { t } = useApp()
  const [open, setOpen] = useState(null)
  useEffect(() => {
    if (open === null) return undefined
    const key = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(null)
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open])
  if (!items.length) return null
  return (
    <section className="block photos">
      <h3>{t('d_photos')}</h3>
      <div className="photos__row">
        {items.map((p, i) => (
          <button key={p.thumb} type="button" className="photos__thumb" onClick={() => setOpen(i)} aria-label={`${t('d_photos')} ${i + 1}`}>
            <img src={p.thumb} alt="" loading="lazy" draggable="false" />
          </button>
        ))}
      </div>
      {open !== null && createPortal(
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={title} onClick={() => setOpen(null)}>
          <img src={items[open].full} alt={title} />
          <button type="button" className="lightbox__x" aria-label={t('taste_close')} onClick={() => setOpen(null)}>×</button>
          {items.length > 1 && (
            <>
              <button type="button" className="lightbox__nav lightbox__nav--prev" aria-label="‹" onClick={(e) => { e.stopPropagation(); setOpen((open + items.length - 1) % items.length) }}>‹</button>
              <button type="button" className="lightbox__nav lightbox__nav--next" aria-label="›" onClick={(e) => { e.stopPropagation(); setOpen((open + 1) % items.length) }}>›</button>
            </>
          )}
        </div>,
        document.body,
      )}
    </section>
  )
}
