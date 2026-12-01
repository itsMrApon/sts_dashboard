'use client'

import * as React from 'react'
import Link from 'next/link'
import { motion, MotionConfig } from 'motion/react'
import { ChevronDown, Database, Plug, RefreshCw, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * A data-flow hero: up to five sources on the left flow through "Connect" into a query card (a
 * segment and the people in it), then through "Sync" to up to four destinations on the right.
 * Hover a node or a stage to light its paths; pick a preset to change the segment.
 *
 * sts-ai: adapted from a RevOps hero block. Nodes are placed by position (any ids), the people
 * chips use initials, the navbar and logo strip are gone, and actions come from the caller.
 */

export type PipelineNode = {
  id: string
  name: string
  role: 'source' | 'destination'
  /** Short state, e.g. "128 leads" or "Not connected". */
  status: string
  category: string
  icon: React.ReactNode
  /** Dimmed: nothing there yet, or not connected. */
  muted?: boolean
}

/** One person in a segment; `href` makes the chip open them. */
export type QueryPerson = { id: string; name: string; detail?: string; href?: string }
export type QuerySegment = { text: string; bold?: boolean }

export type QueryPreset = {
  id: string
  label: string
  segments: QuerySegment[]
  people: QueryPerson[]
  /** Everyone in the segment (the chips show the first five). */
  total: number
  activeSourceIds: string[]
  activeDestinationIds: string[]
}

export type RevopsPipelineHeroProps = {
  headline: string
  subtitle?: string
  /** The main action for the active preset, under the subtitle. */
  action?: React.ReactNode
  connectLabel?: string
  syncLabel?: string
  presets: QueryPreset[]
  defaultPresetId?: string
  sources: PipelineNode[]
  destinations: PipelineNode[]
  /** Shown in the query card when a segment has nobody in it yet. */
  emptyPeople?: string
  animatePulses?: boolean
  onPresetChange?: (preset: QueryPreset) => void
  onNodeSelect?: (node: PipelineNode | null) => void
  className?: string
}

type PathSpec = { id: string; d: string; slots: number[]; side: 'left' | 'right' }

const LEFT_PATHS: PathSpec[] = [
  { id: 'left-top', d: 'M 0 44 L 164 44 Q 178 44 188 54 L 284 150 Q 294 160 308 160 L 315 160', slots: [0, 1], side: 'left' },
  { id: 'left-mid', d: 'M 0 160 L 315 160', slots: [2], side: 'left' },
  { id: 'left-bottom', d: 'M 0 276 L 164 276 Q 178 276 188 266 L 284 170 Q 294 160 308 160 L 315 160', slots: [3, 4], side: 'left' },
]
const CENTER_BRIDGE_LEFT = 'M 315 160 L 408 160'
const CENTER_BRIDGE_RIGHT = 'M 792 160 L 885 160'
const RIGHT_PATHS: PathSpec[] = [
  { id: 'right-1', d: 'M 885 160 L 936 160 Q 956 160 956 140 L 956 60 Q 956 40 976 40 L 1200 40', slots: [0], side: 'right' },
  { id: 'right-2', d: 'M 885 160 L 936 160 Q 956 160 956 140 L 956 136 Q 956 120 972 120 L 1200 120', slots: [1], side: 'right' },
  { id: 'right-3', d: 'M 885 160 L 936 160 Q 956 160 956 180 L 956 184 Q 956 200 972 200 L 1200 200', slots: [2], side: 'right' },
  { id: 'right-4', d: 'M 885 160 L 936 160 Q 956 160 956 180 L 956 260 Q 956 280 976 280 L 1200 280', slots: [3], side: 'right' },
]
const LEFT_SLOTS = [
  { left: '11%', top: '13.75%' },
  { left: '19.67%', top: '31.875%' },
  { left: '15.33%', top: '50%' },
  { left: '19.67%', top: '68.125%' },
  { left: '11%', top: '86.25%' },
]
const RIGHT_SLOTS = [
  { left: '87%', top: '12.5%' },
  { left: '87%', top: '37.5%' },
  { left: '87%', top: '62.5%' },
  { left: '87%', top: '87.5%' },
]

// The first letter or digit of each word (Bangla included); dots, emoji and symbols are skipped.
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase()

const AVATAR_TONES = [
  'bg-amber-500/20 text-amber-300',
  'bg-sky-500/20 text-sky-300',
  'bg-violet-500/20 text-violet-300',
  'bg-emerald-500/20 text-emerald-300',
  'bg-rose-500/20 text-rose-300',
]

function PersonChip({ person, index, dimmed }: { person: QueryPerson; index: number; dimmed?: boolean }) {
  const className = cn(
    'border-border inline-flex max-w-[11rem] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-sm',
    dimmed ? 'bg-background/80 text-muted-foreground' : 'bg-background/95 text-foreground',
    person.href && 'hover:border-foreground/30 hover:bg-muted focus-visible:ring-ring transition-colors focus-visible:ring-2 focus-visible:outline-none',
  )
  const title = person.detail ? `${person.name} · ${person.detail}` : person.name
  const inner = (
    <>
      <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold', AVATAR_TONES[index % AVATAR_TONES.length])}>
        {initials(person.name) || '?'}
      </span>
      <span className="truncate" dir="auto">
        {person.name}
      </span>
    </>
  )
  return person.href ? (
    <Link href={person.href} title={`Open ${title}`} className={className}>
      {inner}
    </Link>
  ) : (
    <div title={title} className={className}>
      {inner}
    </div>
  )
}

function PipelineTrack({
  d,
  highlighted,
  animatePulses,
  dashArray = '28 240',
  dashSpan = 268,
  duration = 2.7,
}: {
  d: string
  highlighted: boolean
  animatePulses: boolean
  dashArray?: string
  dashSpan?: number
  duration?: number
}) {
  return (
    <g>
      <path
        d={d}
        fill="none"
        vectorEffect="non-scaling-stroke"
        strokeWidth={highlighted ? '1.25' : '1'}
        className={cn('transition-colors duration-300', highlighted ? 'stroke-foreground/30' : 'stroke-border')}
      />
      {animatePulses && highlighted ? (
        <motion.path
          d={d}
          fill="none"
          vectorEffect="non-scaling-stroke"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray={dashArray}
          initial={{ strokeDashoffset: dashSpan }}
          animate={{ strokeDashoffset: 0 }}
          transition={{ duration, repeat: Infinity, ease: 'linear' }}
          className="stroke-violet-400/60"
        />
      ) : null}
    </g>
  )
}

function Segments({ segments }: { segments: QuerySegment[] }) {
  return (
    <>
      {segments.map((segment, index) => (
        <span key={index} className={segment.bold ? 'text-foreground font-semibold' : 'text-muted-foreground font-normal'}>
          {segment.text}
        </span>
      ))}
    </>
  )
}

export function RevopsPipelineHero({
  headline,
  subtitle,
  action,
  connectLabel = 'Connect',
  syncLabel = 'Sync',
  presets,
  defaultPresetId,
  sources,
  destinations,
  emptyPeople = 'Nobody in this segment yet.',
  animatePulses = true,
  onPresetChange,
  onNodeSelect,
  className,
}: RevopsPipelineHeroProps) {
  const [activePresetId, setActivePresetId] = React.useState<string>(defaultPresetId ?? presets[0]?.id ?? '')
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [hoveredNodeId, setHoveredNodeId] = React.useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null)
  const [hoveredStage, setHoveredStage] = React.useState<'connect' | 'sync' | null>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)

  const activePreset = presets.find((preset) => preset.id === activePresetId) ?? presets[0]
  const leftNodes = sources.slice(0, LEFT_SLOTS.length)
  const rightNodes = destinations.slice(0, RIGHT_SLOTS.length)
  const allNodes = [...leftNodes, ...rightNodes]
  const focusedNodeId = hoveredNodeId ?? selectedNodeId
  const focusedNode = allNodes.find((node) => node.id === focusedNodeId) ?? null

  // Close the preset menu on outside click or Escape.
  React.useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  if (!activePreset) return null
  const presetIndex = presets.findIndex((p) => p.id === activePreset.id)

  const selectPreset = (preset: QueryPreset) => {
    setActivePresetId(preset.id)
    setMenuOpen(false)
    onPresetChange?.(preset)
  }
  const cyclePreset = () => selectPreset(presets[(presetIndex + 1) % presets.length]!)

  const clickNode = (node: PipelineNode) => {
    const next = selectedNodeId === node.id ? null : node.id
    setSelectedNodeId(next)
    onNodeSelect?.(next ? node : null)
  }

  const nodeAt = (side: 'left' | 'right', slot: number) => (side === 'left' ? leftNodes[slot] : rightNodes[slot])
  const pathLit = (spec: PathSpec) => {
    if (hoveredStage === 'connect') return spec.side === 'left'
    if (hoveredStage === 'sync') return spec.side === 'right'
    const ids = spec.slots.map((slot) => nodeAt(spec.side, slot)?.id).filter(Boolean) as string[]
    if (focusedNodeId) return ids.includes(focusedNodeId)
    const active = spec.side === 'left' ? activePreset.activeSourceIds : activePreset.activeDestinationIds
    return ids.some((id) => active.includes(id))
  }
  const nodeLit = (node: PipelineNode) => {
    if (hoveredStage === 'connect' && node.role === 'source') return true
    if (hoveredStage === 'sync' && node.role === 'destination') return true
    if (focusedNodeId === node.id) return true
    return (node.role === 'source' ? activePreset.activeSourceIds : activePreset.activeDestinationIds).includes(node.id)
  }

  /** `coord` places the node on the diagram; null stacks it in a row (phones). */
  const nodeButton = (node: PipelineNode, coord: { left: string; top: string } | null) => {
    const selected = selectedNodeId === node.id
    return (
      <button
        key={node.id}
        type="button"
        aria-pressed={selected}
        aria-label={`${node.name} ${node.role}, ${node.status}`}
        onClick={() => clickNode(node)}
        onMouseEnter={() => setHoveredNodeId(node.id)}
        onMouseLeave={() => setHoveredNodeId(null)}
        style={coord ? { left: coord.left, top: coord.top } : undefined}
        className={cn(
          coord && 'absolute z-20 -translate-x-1/2 -translate-y-1/2',
          'bg-card flex h-10 w-10 items-center justify-center rounded-full border shadow-sm transition-[box-shadow,opacity,border-color] duration-200 hover:border-foreground/30 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-95',
          selected ? 'border-violet-400 ring-2 ring-violet-400/25' : 'border-border',
          !selected && (!nodeLit(node) || node.muted) && 'opacity-55 hover:opacity-100',
        )}
      >
        {node.icon}
      </button>
    )
  }

  const people = activePreset.people
  const promptBar = (
    <div ref={menuRef} className="border-border bg-card relative flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 shadow-[0_10px_28px_-10px_rgba(0,0,0,0.45)]">
      <button
        type="button"
        onClick={cyclePreset}
        title="Next segment"
        className="hover:text-foreground focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-2 rounded-md text-left text-[12.5px] leading-snug transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <Sparkles className="h-4 w-4 shrink-0 text-violet-400" aria-hidden />
        <span className="truncate">
          <Segments segments={activePreset.segments} />
        </span>
      </button>
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-label="Choose a segment"
        className="border-border/80 bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        {presetIndex + 1}/{presets.length}
        <ChevronDown className="h-3 w-3" aria-hidden />
      </button>
      {menuOpen ? (
        <div role="listbox" aria-label="Segments" className="border-border bg-popover text-popover-foreground absolute top-full right-0 z-40 mt-2 w-72 rounded-xl border p-1.5 shadow-lg">
          {presets.map((preset) => {
            const current = preset.id === activePreset.id
            return (
              <button
                key={preset.id}
                type="button"
                role="option"
                aria-selected={current}
                onClick={() => selectPreset(preset)}
                className={cn(
                  'focus-visible:ring-ring flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none',
                  current ? 'bg-muted text-foreground font-medium' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                <span>{preset.label}</span>
                <span className="text-muted-foreground text-[11px] tabular-nums">{preset.total}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )

  return (
    <MotionConfig reducedMotion="user">
      <section aria-label={headline} className={cn('text-foreground relative w-full overflow-x-clip', className)}>
        <div className="relative z-10 mx-auto max-w-3xl px-4 pt-2 text-center sm:px-6">
          <h1 className="mx-auto max-w-xl text-3xl font-bold tracking-tight sm:text-4xl lg:text-[44px] lg:leading-[1.08]">{headline}</h1>
          {subtitle ? <p className="text-muted-foreground mx-auto mt-3 max-w-xl text-sm leading-relaxed sm:text-[15px]">{subtitle}</p> : null}
          {action ? <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
        </div>

        {/* Desktop: the diagram. */}
        <div className="relative mx-auto mt-8 hidden h-[320px] w-full max-w-screen-2xl lg:block" aria-label="Lead pipeline">
          <svg
            viewBox="0 0 1200 320"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]"
            aria-hidden="true"
          >
            {LEFT_PATHS.map((spec) => (
              <PipelineTrack key={spec.id} d={spec.d} highlighted={pathLit(spec)} animatePulses={animatePulses} />
            ))}
            <PipelineTrack d={CENTER_BRIDGE_LEFT} highlighted animatePulses={animatePulses} dashArray="20 96" dashSpan={116} duration={1.6} />
            <PipelineTrack d={CENTER_BRIDGE_RIGHT} highlighted animatePulses={animatePulses} dashArray="20 96" dashSpan={116} duration={1.6} />
            {RIGHT_PATHS.map((spec) => (
              <PipelineTrack key={spec.id} d={spec.d} highlighted={pathLit(spec)} animatePulses={animatePulses} duration={2.9} />
            ))}
          </svg>

          {leftNodes.map((node, slot) => nodeButton(node, LEFT_SLOTS[slot]!))}

          <button
            type="button"
            onMouseEnter={() => setHoveredStage('connect')}
            onMouseLeave={() => setHoveredStage(null)}
            onClick={() => setHoveredStage((prev) => (prev === 'connect' ? null : 'connect'))}
            aria-label={`${connectLabel} stage`}
            style={{ left: '26.25%', top: '50%' }}
            className="bg-foreground text-background focus-visible:ring-ring absolute z-20 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium shadow-sm transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:outline-none active:scale-95"
          >
            <span className="bg-background/15 flex h-4 w-4 items-center justify-center rounded-full">
              <Plug className="h-2.5 w-2.5" aria-hidden />
            </span>
            {connectLabel}
          </button>

          {/* The query card: the segment and its people. */}
          <div
            style={{ left: '34%', width: '32%', top: '44px', height: '220px' }}
            className="border-border bg-card absolute z-10 rounded-2xl border shadow-[0_12px_36px_-18px_rgba(0,0,0,0.5)]"
          >
            <div className="flex h-full flex-col justify-between overflow-hidden rounded-2xl px-4 pt-3.5 pb-5">
              <div className="bg-muted/70 mx-auto h-1.5 w-14 rounded-full" aria-hidden />
              <div aria-live="polite" className="relative z-10 mt-12 flex flex-col items-center gap-2.5">
                {people.length ? (
                  <>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {people.slice(0, 3).map((person, index) => (
                        <PersonChip key={person.id} person={person} index={index} />
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 opacity-60">
                      {people.slice(3, 5).map((person, index) => (
                        <PersonChip key={person.id} person={person} index={index + 3} dimmed />
                      ))}
                      {activePreset.total > 5 ? <span className="text-muted-foreground text-[11px]">+{activePreset.total - 5} more</span> : null}
                    </div>
                  </>
                ) : (
                  <p className="text-muted-foreground max-w-[18rem] text-center text-xs">{emptyPeople}</p>
                )}
              </div>
              <div className="h-2" aria-hidden />
            </div>

            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl" aria-hidden>
              <div className="border-border/80 bg-muted/35 absolute bottom-0 left-1/2 h-16 w-16 -translate-x-1/2 translate-y-1/2 rounded-full border" />
              <div className="border-border/65 absolute bottom-0 left-1/2 h-28 w-28 -translate-x-1/2 translate-y-1/2 rounded-full border" />
              <div className="border-border/50 absolute bottom-0 left-1/2 h-40 w-40 -translate-x-1/2 translate-y-1/2 rounded-full border" />
              <div className="border-border/35 absolute bottom-0 left-1/2 h-52 w-52 -translate-x-1/2 translate-y-1/2 rounded-full border" />
            </div>

            <div className="absolute top-[28px] left-1/2 z-30 w-[116%] max-w-xl -translate-x-1/2">{promptBar}</div>

            <div className="border-border bg-card absolute bottom-0 left-1/2 z-20 flex h-11 w-11 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full border shadow-md">
              <div className="bg-foreground text-background flex h-8 w-8 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums">
                {activePreset.total > 99 ? '99+' : activePreset.total || <Database className="h-4 w-4" aria-hidden />}
              </div>
            </div>

            {focusedNode ? (
              <div
                aria-live="polite"
                className="border-border bg-card text-foreground absolute -bottom-11 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium whitespace-nowrap shadow-sm"
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', focusedNode.muted ? 'bg-muted-foreground/50' : 'bg-emerald-500')} aria-hidden />
                <span>{focusedNode.name}</span>
                <span className="text-muted-foreground">{focusedNode.category}</span>
                <span className="text-muted-foreground tabular-nums">{focusedNode.status}</span>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onMouseEnter={() => setHoveredStage('sync')}
            onMouseLeave={() => setHoveredStage(null)}
            onClick={() => setHoveredStage((prev) => (prev === 'sync' ? null : 'sync'))}
            aria-label={`${syncLabel} stage`}
            style={{ left: '73.75%', top: '50%' }}
            className="bg-foreground text-background focus-visible:ring-ring absolute z-20 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium shadow-sm transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:outline-none active:scale-95"
          >
            <span className="bg-background/15 flex h-4 w-4 items-center justify-center rounded-full">
              <RefreshCw className="h-2.5 w-2.5" aria-hidden />
            </span>
            {syncLabel}
          </button>

          {rightNodes.map((node, slot) => nodeButton(node, RIGHT_SLOTS[slot]!))}
        </div>

        {/* Phones and tablets: the same pipeline, stacked. */}
        <div className="mx-auto mt-8 flex max-w-lg flex-col items-center px-4 lg:hidden">
          <div className="flex flex-wrap items-center justify-center gap-2.5">{leftNodes.map((node) => nodeButton(node, null))}</div>
          <div className="bg-border h-5 w-px" aria-hidden />
          <div className="bg-foreground text-background inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium shadow-sm">
            <Plug className="h-3 w-3" aria-hidden />
            {connectLabel}
          </div>
          <div className="bg-border h-5 w-px" aria-hidden />
          <div className="border-border bg-card relative w-full rounded-2xl border p-4 pb-8 shadow-sm">
            {promptBar}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {people.length ? (
                people.slice(0, 5).map((person, index) => <PersonChip key={person.id} person={person} index={index} />)
              ) : (
                <p className="text-muted-foreground text-center text-xs">{emptyPeople}</p>
              )}
            </div>
            <div className="border-border bg-card absolute bottom-0 left-1/2 flex h-10 w-10 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full border shadow-md">
              <div className="bg-foreground text-background flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums">
                {activePreset.total > 99 ? '99+' : activePreset.total}
              </div>
            </div>
          </div>
          <div className="bg-border mt-5 h-5 w-px" aria-hidden />
          <div className="bg-foreground text-background inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium shadow-sm">
            <RefreshCw className="h-3 w-3" aria-hidden />
            {syncLabel}
          </div>
          <div className="bg-border h-5 w-px" aria-hidden />
          <div className="flex flex-wrap items-center justify-center gap-2.5">{rightNodes.map((node) => nodeButton(node, null))}</div>
          {focusedNode ? (
            <div className="border-border bg-card text-foreground mt-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs shadow-sm">
              <span className="font-medium">{focusedNode.name}</span>
              <span className="text-muted-foreground">{focusedNode.status}</span>
            </div>
          ) : null}
        </div>
      </section>
    </MotionConfig>
  )
}

export default RevopsPipelineHero
