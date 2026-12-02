'use client'

/**
 * Curved slide-in panel, adapted from the "curved-menu" component: a sheet that slides in from the
 * right with a curved leading edge that straightens as it lands. The original full-screen nav
 * (white, big numbered links, social footer) is reduced to the panel itself, themed with the app's
 * colours, so any content can live inside (Messages uses it). Uses `motion` (framer-motion's
 * current package name, already a dependency).
 */

import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react'
import { useEffect, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

const EASE = [0.76, 0, 0.24, 1] as const

/** A swipe right this far (px), or this fast (px/s), closes the panel. */
const SWIPE_CLOSE_DISTANCE = 90
const SWIPE_CLOSE_VELOCITY = 500
/** Touches that start here scroll or edit sideways themselves, so they never drag the panel. */
const NO_SWIPE = 'input, textarea, select, pre, table, [contenteditable="true"], [data-no-swipe]'

const SLIDE = {
  initial: { x: 'calc(100% + 100px)' },
  enter: { x: '0', transition: { duration: 0.8, ease: EASE } },
  exit: { x: 'calc(100% + 100px)', transition: { duration: 0.8, ease: EASE } },
}

/** The curved leading edge: bulges out while sliding in, flat once open. */
function Curve() {
  const [height] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight))
  const initialPath = `M100 0 L200 0 L200 ${height} L100 ${height} Q-100 ${height / 2} 100 0`
  const targetPath = `M100 0 L200 0 L200 ${height} L100 ${height} Q100 ${height / 2} 100 0`
  const curve = {
    initial: { d: initialPath },
    enter: { d: targetPath, transition: { duration: 1, ease: EASE } },
    exit: { d: initialPath, transition: { duration: 0.8, ease: EASE } },
  }
  return (
    <svg aria-hidden className="pointer-events-none absolute top-0 -left-[99px] h-full w-[100px] stroke-none" style={{ fill: 'var(--background)' }}>
      <motion.path variants={curve} initial="initial" animate="enter" exit="exit" />
    </svg>
  )
}

/** The original 3-line toggle: a white square with three black bars that turn into an X. */
export function MenuToggle({
  active,
  onClick,
  label,
  className,
  style,
  ref,
}: {
  active: boolean
  onClick: () => void
  label: string
  className?: string
  style?: CSSProperties
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      style={style}
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={active}
      className={cn('z-50 flex size-8 cursor-pointer items-center justify-center rounded-none bg-white', className)}
    >
      <span className="relative flex h-3 w-4 flex-col items-center justify-between">
        <span className={cn('block h-0.5 w-4 bg-black transition-transform duration-300', active && 'translate-y-[5px] rotate-45')} />
        <span className={cn('block h-0.5 w-4 bg-black transition-opacity duration-300', active && 'opacity-0')} />
        <span className={cn('block h-0.5 w-4 bg-black transition-transform duration-300', active && '-translate-y-[5px] -rotate-45')} />
      </span>
    </button>
  )
}

export function CurvedPanel({
  open,
  onClose,
  title,
  children,
  className,
  anchor,
}: {
  open: boolean
  onClose: () => void
  /** Accessible name of the panel. */
  title: string
  children: ReactNode
  className?: string
  /**
   * The button that opened the panel. The panel's X lands exactly on it, and the content starts
   * below it, so the toggle looks like one button that turned into an X.
   */
  anchor?: RefObject<HTMLElement | null>
}) {
  // Rendered into <body> so it sits above everything, not inside the caller's stacking context
  // (the header is a sticky z-30 layer; the bottom nav would otherwise draw over the panel).
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const [spot, setSpot] = useState<{ top: number; right: number; width: number; contentTop: number } | null>(null)

  // The part of the screen you can see. When a phone keyboard opens, the browser shrinks this (not
  // the page), then scrolls the page to keep the text box in view, which pushed the header and X
  // off the top. The panel's contents follow the visible area (the panel stays full screen behind
  // them, so the app never shows through), keeping header, messages and box all on screen.
  const [visible, setVisible] = useState<{ height: number; top: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!open || !vv) return
    let frame = 0
    const sync = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // Full height while no keyboard is up, so desktop and normal phone views are unchanged.
        const keyboard = window.innerHeight - vv.height > 80
        setVisible(keyboard ? { height: Math.round(vv.height), top: Math.round(vv.offsetTop) } : null)
      })
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      cancelAnimationFrame(frame)
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
      setVisible(null)
    }
  }, [open])

  // Swipe right to close, like a phone sheet: touch only (a mouse drag still selects text), and the
  // panel follows the finger so the page behind never gets the gesture.
  const drag = useDragControls()
  const startSwipe = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') return
    if ((event.target as Element | null)?.closest(NO_SWIPE)) return
    drag.start(event)
  }
  const endSwipe = (_: unknown, info: PanInfo) => {
    if (info.offset.x > SWIPE_CLOSE_DISTANCE || info.velocity.x > SWIPE_CLOSE_VELOCITY) onClose()
  }

  // Escape closes; the page behind does not scroll while the panel is open.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    // Lock both: the page scrolls on <html> in most browsers, so locking <body> alone let swipes and
    // scrollIntoView move the page behind the panel (and the X with it).
    const root = document.documentElement
    const overflow = document.body.style.overflow
    const rootOverflow = root.style.overflow
    const rootOverscroll = root.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    root.style.overflow = 'hidden'
    root.style.overscrollBehavior = 'none'
    // Measured after the scroll lock, which can remove the scrollbar and shift the header.
    const measure = () => {
      const rect = anchor?.current?.getBoundingClientRect()
      if (!rect || !rect.width) return setSpot(null)
      // An anchor scrolled off screen would put the X out of reach: keep the last good spot.
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) return
      setSpot({
        top: rect.top,
        right: document.documentElement.clientWidth - rect.right,
        width: rect.width,
        contentTop: rect.bottom + 16,
      })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', measure)
      document.body.style.overflow = overflow
      root.style.overflow = rootOverflow
      root.style.overscrollBehavior = rootOverscroll
    }
  }, [open, onClose, anchor])

  if (!mounted) return null
  return createPortal(
    <AnimatePresence mode="wait">
      {open ? (
        <>
          <motion.div
            key="backdrop"
            aria-hidden
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.4 } }}
            exit={{ opacity: 0, transition: { duration: 0.6, delay: 0.2 } }}
          />
          <motion.div
            key="panel"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            variants={SLIDE}
            initial="initial"
            animate="enter"
            exit="exit"
            drag="x"
            dragControls={drag}
            dragListener={false}
            dragDirectionLock
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={{ left: 0, right: 0.9 }}
            dragMomentum={false}
            onPointerDown={startSwipe}
            onDragEnd={endSwipe}
            // pan-y: the browser keeps vertical scrolling; sideways moves come to the swipe instead of
            // going back a page or scrolling what's behind. overscroll-contain keeps scrolls in here.
            // The panel itself always fills the screen (its background covers the app, keyboard or not);
            // only its contents move into the visible part while a keyboard is up (below).
            style={{ touchAction: 'pan-y' }}
            className={cn(
              'bg-background fixed inset-y-0 right-0 z-50 flex min-h-[100dvh] w-screen flex-col overscroll-contain',
              className,
            )}
          >
            <MenuToggle
              active
              onClick={onClose}
              label={`Close ${title}`}
              className="absolute"
              style={{ top: (spot ? spot.top : 8) + (visible?.top ?? 0), right: spot ? spot.right : 8 }}
            />
            {/* --panel-top: where content may start below the X. --panel-row: the top of a 48px row
                centred on the X, so a header can share the X's row; --panel-x-space: how much of that
                row's right end the X covers. The content pads with them itself, so each column can
                fill that space in its own colour. */}
            <div
              className="flex min-h-0 flex-1 flex-col"
              style={
                {
                  // Keyboard up: the contents fill just the visible area, so the header, the messages
                  // and the box above the keyboard all stay on screen.
                  ...(visible ? { position: 'absolute', left: 0, right: 0, top: visible.top, height: visible.height } : {}),
                  '--panel-top': `${spot ? spot.contentTop : 48}px`,
                  '--panel-row': `${spot ? Math.max(0, spot.top - 8) : 0}px`,
                  '--panel-x-space': `${spot ? spot.right + spot.width + 8 : 48}px`,
                } as CSSProperties
              }
            >
              {children}
            </div>
            <Curve />
          </motion.div>
        </>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}

export default CurvedPanel
