'use client'

import Link from 'next/link'
import { useAnimate, useReducedMotion } from 'motion/react'
import type { FocusEvent, MouseEvent, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A grid of logo tiles that fill with the primary colour from the side the pointer comes in on, and
 * empty towards the side it leaves by. Each row is its own grid, so rows hold 2, 3 or 4 tiles of
 * different widths. A tile is a link (href) or a button (onSelect); keyboard focus fills it too.
 */

export type ClipPathTile = {
  id: string
  /** Read out and shown as a tooltip: the tile itself shows only its logo. */
  label: string
  /** A logo drawn in currentColor, so it stays black and white and inverts on hover. */
  icon: ReactNode
  /** Faded until it is connected. */
  muted?: boolean
  href?: string
  onSelect?: () => void
}

const NO_CLIP = 'polygon(0 0, 100% 0, 100% 100%, 0% 100%)'
const BOTTOM_RIGHT_CLIP = 'polygon(0 0, 100% 0, 0 0, 0% 100%)'
const TOP_RIGHT_CLIP = 'polygon(0 0, 0 100%, 100% 100%, 0% 100%)'
const BOTTOM_LEFT_CLIP = 'polygon(100% 100%, 100% 0, 100% 100%, 0 100%)'
const TOP_LEFT_CLIP = 'polygon(0 0, 100% 0, 100% 100%, 100% 0)'

type Side = 'left' | 'right' | 'top' | 'bottom'

const ENTRANCE: Record<Side, string[]> = {
  left: [BOTTOM_RIGHT_CLIP, NO_CLIP],
  bottom: [BOTTOM_RIGHT_CLIP, NO_CLIP],
  top: [BOTTOM_RIGHT_CLIP, NO_CLIP],
  right: [TOP_LEFT_CLIP, NO_CLIP],
}

const EXIT: Record<Side, string[]> = {
  left: [NO_CLIP, TOP_RIGHT_CLIP],
  bottom: [NO_CLIP, TOP_RIGHT_CLIP],
  top: [NO_CLIP, TOP_RIGHT_CLIP],
  right: [NO_CLIP, BOTTOM_LEFT_CLIP],
}

const COLS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' }

/**
 * `fillHeight`: below md the rows stretch to fill the height the grid is given (put it in a flex
 * column with flex-1); from md up every row keeps its fixed height.
 */
export function ClipPathLinks({ rows, className, fillHeight = false }: { rows: ClipPathTile[][]; className?: string; fillHeight?: boolean }) {
  return (
    <div className={cn('border-border divide-border divide-y border', fillHeight && 'flex flex-col md:block', className)}>
      {rows.map((row, index) => (
        <div
          key={index}
          className={cn('divide-border grid divide-x', COLS[row.length] ?? 'grid-cols-3', fillHeight && 'min-h-20 flex-1 md:min-h-0 md:flex-none')}
        >
          {row.map((tile) => (
            <LinkBox key={tile.id} tile={tile} fillHeight={fillHeight} />
          ))}
        </div>
      ))}
    </div>
  )
}

function nearestSide(event: MouseEvent<HTMLElement>): Side {
  const box = event.currentTarget.getBoundingClientRect()
  const distances: Array<[Side, number]> = [
    ['left', Math.abs(box.left - event.clientX)],
    ['right', Math.abs(box.right - event.clientX)],
    ['top', Math.abs(box.top - event.clientY)],
    ['bottom', Math.abs(box.bottom - event.clientY)],
  ]
  return distances.sort((a, b) => a[1] - b[1])[0]![0]
}

function TileLogo({ tile }: { tile: ClipPathTile }) {
  return (
    <span
      className={cn(
        'grid place-items-center [&_svg]:size-7 sm:[&_svg]:size-9 md:[&_svg]:size-10',
        tile.muted && 'opacity-40',
      )}
    >
      {tile.icon}
    </span>
  )
}

function LinkBox({ tile, fillHeight }: { tile: ClipPathTile; fillHeight: boolean }) {
  const [scope, animate] = useAnimate<HTMLSpanElement>()
  const reduceMotion = useReducedMotion()
  const options = { duration: reduceMotion ? 0 : 0.3 }

  const enter = (side: Side) => {
    if (scope.current) animate(scope.current, { clipPath: ENTRANCE[side] }, options)
  }
  const leave = (side: Side) => {
    if (scope.current) animate(scope.current, { clipPath: EXIT[side] }, options)
  }

  const handlers = {
    onMouseEnter: (e: MouseEvent<HTMLElement>) => enter(nearestSide(e)),
    onMouseLeave: (e: MouseEvent<HTMLElement>) => leave(nearestSide(e)),
    onFocus: (e: FocusEvent<HTMLElement>) => e.currentTarget.matches(':focus-visible') && enter('left'),
    onBlur: () => leave('right'),
  }
  const className = cn(
    'text-foreground bg-background relative grid w-full place-content-center outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:ring-inset',
    fillHeight ? 'h-full md:h-36' : 'h-20 sm:h-28 md:h-36',
  )
  const label = tile.label

  const content = (
    <>
      <TileLogo tile={tile} />
      <span
        ref={scope}
        aria-hidden
        style={{ clipPath: BOTTOM_RIGHT_CLIP }}
        className="bg-primary text-primary-foreground pointer-events-none absolute inset-0 grid place-content-center"
      >
        <TileLogo tile={{ ...tile, muted: false }} />
      </span>
    </>
  )

  if (tile.href) {
    return (
      <Link href={tile.href} aria-label={label} title={label} className={className} {...handlers}>
        {content}
      </Link>
    )
  }
  return (
    <button type="button" aria-label={label} title={label} onClick={tile.onSelect} className={className} {...handlers}>
      {content}
    </button>
  )
}
