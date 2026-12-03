'use client'

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * A draggable, pannable workflow tree: cards on a dotted canvas joined by curved connectors, with a
 * flowing highlight and a stacked list on phones. The layout is data: pass nodes (design-space
 * positions) and edges between their sides. Uses the app's theme tokens, so light/dark follow the app.
 */

export type WorkflowSide = 'top' | 'bottom' | 'left' | 'right'
export type WorkflowEdgeKind = 'curve' | 'elbow' | 'dashed'
export type WorkflowNodeShape = 'card' | 'pill' | 'tag'

export interface WorkflowNode {
  id: string
  /** Design-space box (the canvas scales the whole design to fit). */
  x: number
  y: number
  w: number
  h: number
  shape?: WorkflowNodeShape
  /** Resting tilt in degrees; the card straightens once someone moves it. */
  rotate?: number
  /** Accessible name. */
  label: string
  content: ReactNode
  /** Shown under the node while it is hovered, focused or selected. */
  popover?: ReactNode
  /** Click (not a drag) or Enter opens it. Nodes without it toggle selection. */
  onOpen?: () => void
  /** Shows the "drag me" hand until anything on the canvas moves. */
  dragHint?: boolean
  /** Phone layout content; defaults to `content`. */
  mobileContent?: ReactNode
  className?: string
}

export interface WorkflowEdge {
  from: string
  to: string
  fromSide?: WorkflowSide
  toSide?: WorkflowSide
  /** Where along the side the connector attaches, 0–1 (default 0.5). */
  fromAt?: number
  toAt?: number
  kind?: WorkflowEdgeKind
  /** A light that travels along the connector. */
  flow?: boolean
  /** Draw a port circle where the connector leaves. */
  port?: boolean
}

export interface ProjectWorkflowTreeProps {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  designWidth?: number
  designHeight?: number
  animateFlow?: boolean
  interactive?: boolean
  showGrid?: boolean
  ariaLabel?: string
  onNodeSelect?: (nodeId: string | null) => void
  className?: string
}

type Point = { x: number; y: number }

const IDLE_STROKE = '#8CC2F8'
const ACTIVE_STROKE = '#38BDF8'

export const workflowSurface =
  'bg-card text-card-foreground border-border shadow-[0_1px_2px_rgba(15,23,42,0.03),0_12px_28px_-6px_rgba(15,23,42,0.08)] dark:shadow-[0_12px_28px_-6px_rgba(0,0,0,0.55)]'
const DRAGGING_CLASS = 'shadow-[0_20px_44px_-8px_rgba(15,23,42,0.16)] dark:shadow-[0_20px_44px_-8px_rgba(0,0,0,0.75)] ring-2 ring-sky-400/60'
const ACTIVE_RING = 'ring-2 ring-sky-400/65 border-sky-300 dark:border-sky-400/50'

const SHAPE_CLASS: Record<WorkflowNodeShape, string> = {
  card: 'flex flex-col justify-between rounded-[18px] px-[17px] py-[14px]',
  pill: 'flex items-center gap-2.5 rounded-[16px] px-3.5',
  tag: 'flex items-center justify-center rounded-[10px] px-3 text-[11px] font-medium tracking-[-0.01em] text-muted-foreground',
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function verticalCurve(a: Point, b: Point) {
  const dy = Math.max(24, Math.abs(b.y - a.y) * 0.55)
  const dir = b.y >= a.y ? 1 : -1
  return `M ${a.x} ${a.y} C ${a.x} ${a.y + dy * dir}, ${b.x} ${b.y - dy * dir}, ${b.x} ${b.y}`
}

function horizontalCurve(a: Point, b: Point) {
  const dx = Math.max(24, Math.abs(b.x - a.x) * 0.5)
  const dir = b.x >= a.x ? 1 : -1
  return `M ${a.x} ${a.y} C ${a.x + dx * dir} ${a.y}, ${b.x - dx * dir} ${b.y}, ${b.x} ${b.y}`
}

function elbowPath(a: Point, b: Point) {
  const midY = a.y + clamp((b.y - a.y) * 0.48, 18, 56)
  const dx = b.x - a.x
  if (Math.abs(dx) < 6) return `M ${a.x} ${a.y} L ${b.x} ${b.y}`
  const r = clamp(Math.min(Math.abs(dx) / 2, Math.abs(midY - a.y), Math.abs(b.y - midY)), 4, 14)
  const dir = dx > 0 ? 1 : -1
  const down1 = midY >= a.y ? 1 : -1
  const down2 = b.y >= midY ? 1 : -1
  return [
    `M ${a.x} ${a.y}`,
    `L ${a.x} ${midY - r * down1}`,
    `Q ${a.x} ${midY} ${a.x + r * dir} ${midY}`,
    `L ${b.x - r * dir} ${midY}`,
    `Q ${b.x} ${midY} ${b.x} ${midY + r * down2}`,
    `L ${b.x} ${b.y}`,
  ].join(' ')
}

function dashedBranch(a: Point, b: Point) {
  const c1x = a.x - (a.x - b.x) * 0.14
  const c1y = a.y + Math.max(36, (b.y - a.y) * 0.55)
  const c2x = b.x + (a.x - b.x) * 0.08
  const c2y = b.y - Math.max(46, (b.y - a.y) * 0.62)
  const angle = Math.atan2(b.y - c2y, b.x - c2x)
  const len = 6.5
  const lx = b.x - len * Math.cos(angle - Math.PI / 5.5)
  const ly = b.y - len * Math.sin(angle - Math.PI / 5.5)
  const rx = b.x - len * Math.cos(angle + Math.PI / 5.5)
  const ry = b.y - len * Math.sin(angle + Math.PI / 5.5)
  return {
    path: `M ${a.x} ${a.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}`,
    arrow: `M ${lx.toFixed(1)} ${ly.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)} L ${rx.toFixed(1)} ${ry.toFixed(1)}`,
  }
}

function sidePoint(box: { x: number; y: number; w: number; h: number }, side: WorkflowSide, at = 0.5): Point {
  if (side === 'top') return { x: box.x + box.w * at, y: box.y }
  if (side === 'bottom') return { x: box.x + box.w * at, y: box.y + box.h }
  if (side === 'left') return { x: box.x, y: box.y + box.h * at }
  return { x: box.x + box.w, y: box.y + box.h * at }
}

/** A small "Feeds" / "Tech-Stack" style badge. */
export function WorkflowBadge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-[25px] shrink-0 items-center rounded-[7px] px-2.5 text-[10.5px] font-semibold tracking-[-0.01em]',
        'bg-[#FEF7DF] text-[#C4921E] ring-1 ring-amber-200/50 dark:bg-amber-500/12 dark:text-amber-300 dark:ring-amber-400/20',
        className,
      )}
    >
      {children}
    </span>
  )
}

/** A 25px icon tile with a tooltip; `muted` greys it out (e.g. a service that is off). */
export function WorkflowChip({
  label,
  children,
  color,
  muted = false,
}: {
  label: string
  children: ReactNode
  /** Tile background; leave empty for the card surface. */
  color?: string
  muted?: boolean
}) {
  const [hovered, setHovered] = useState(false)
  return (
    <span className="relative inline-flex" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <span
        role="img"
        aria-label={label}
        className={cn(
          'relative flex h-[25px] w-[25px] shrink-0 items-center justify-center rounded-[7px] text-white transition-transform duration-150 hover:-translate-y-0.5',
          color ? 'shadow-[0_1px_3px_rgba(15,23,42,0.16)]' : 'bg-background text-foreground ring-border shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1',
          muted && 'opacity-35 grayscale',
        )}
        style={color ? { backgroundColor: color } : undefined}
      >
        {children}
      </span>
      <span className="pointer-events-none absolute -top-7 left-1/2 z-50 -translate-x-1/2">
        <AnimatePresence>
          {hovered && (
            <motion.span
              initial={{ opacity: 0, y: 4, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 3, scale: 0.94 }}
              transition={{ duration: 0.14 }}
              className="block rounded-md bg-zinc-900 px-2 py-0.5 text-[10px] font-medium tracking-[-0.01em] whitespace-nowrap text-white shadow-md dark:bg-zinc-100 dark:text-zinc-900"
            >
              {label}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </span>
  )
}

/** A round avatar: initials on a soft tone (sm 21px, lg 42px), or any icon as children. */
export function WorkflowAvatar({
  name,
  tone = 'amber',
  size = 'sm',
  children,
}: {
  name: string
  tone?: 'amber' | 'violet' | 'rose' | 'sky' | 'emerald'
  size?: 'sm' | 'lg'
  children?: ReactNode
}) {
  const tones = {
    amber: 'bg-[#FBF0DA] text-amber-800 ring-amber-200/70 dark:bg-amber-950/60 dark:text-amber-200 dark:ring-amber-700/40',
    violet: 'bg-[#EEE9FB] text-violet-800 ring-violet-200/70 dark:bg-violet-950/60 dark:text-violet-200 dark:ring-violet-700/40',
    rose: 'bg-[#FBE9E7] text-rose-800 ring-rose-200/70 dark:bg-rose-950/60 dark:text-rose-200 dark:ring-rose-700/40',
    sky: 'bg-sky-50 text-sky-800 ring-sky-200/70 dark:bg-sky-950/60 dark:text-sky-200 dark:ring-sky-700/40',
    emerald: 'bg-emerald-50 text-emerald-800 ring-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-200 dark:ring-emerald-700/40',
  }
  // Array.from keeps a Bangla (or emoji) first character whole.
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?'
  return (
    <span
      title={name}
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ring-1',
        size === 'lg' ? 'h-[42px] w-[42px] text-[15px]' : 'h-[21px] w-[21px] text-[10px]',
        tones[tone],
      )}
    >
      {children ?? <span aria-hidden="true">{initial}</span>}
      <span className="sr-only">{name}</span>
    </span>
  )
}

function DragHand() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute -top-3.5 right-6 flex h-7 w-7 items-center justify-center drop-shadow-sm">
      <svg viewBox="0 0 28 28" className="h-[23px] w-[23px]" fill="none">
        <path
          d="M9.5 14.5v-5a1.6 1.6 0 0 1 3.2 0v3.2m0-4.4a1.6 1.6 0 0 1 3.2 0v4.4m0-3.5a1.6 1.6 0 0 1 3.2 0v4.2m0-2.4a1.6 1.6 0 0 1 3.1.5v4.3c0 4-2.8 6.8-6.8 6.8h-1.6c-2.8 0-4.6-1.4-6-3.7l-1.9-3.1a1.5 1.5 0 0 1 2.4-1.8l1.2 1.3v-3.2Z"
          fill="#FFFFFF"
          stroke="#111827"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

const ProjectWorkflowTree = React.forwardRef<HTMLDivElement, ProjectWorkflowTreeProps>(
  (
    {
      nodes,
      edges,
      designWidth = 780,
      designHeight = 600,
      animateFlow = true,
      interactive = true,
      showGrid = true,
      ariaLabel = 'Interactive workflow canvas',
      onNodeSelect,
      className,
    },
    ref,
  ) => {
    const reduceMotion = useReducedMotion()
    const motionEnabled = animateFlow && !reduceMotion

    const canvasRef = useRef<HTMLDivElement | null>(null)
    const [canvasSize, setCanvasSize] = useState({ w: designWidth, h: designHeight })
    const [deltas, setDeltas] = useState<Record<string, Point>>({})
    const [pan, setPan] = useState<Point>({ x: 0, y: 0 })
    const [zOrders, setZOrders] = useState<Record<string, number>>({})
    const [draggingId, setDraggingId] = useState<string | null>(null)
    const [isPanning, setIsPanning] = useState(false)
    const [selected, setSelected] = useState<string | null>(null)
    const [hovered, setHovered] = useState<string | null>(null)
    const [hasMoved, setHasMoved] = useState(false)

    const topZ = useRef(24)
    const dragMeta = useRef<{ id: string; startX: number; startY: number; originDx: number; originDy: number; moved: boolean } | null>(null)
    const panMeta = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null)

    useEffect(() => {
      const el = canvasRef.current
      if (!el) return
      const update = () => {
        const rect = el.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) setCanvasSize({ w: rect.width, h: rect.height })
      }
      update()
      const observer = new ResizeObserver(update)
      observer.observe(el)
      return () => observer.disconnect()
    }, [])

    // The whole design scales down to fit narrow canvases; dragging divides by the same scale.
    const scale = Math.min(1, (canvasSize.w - 24) / designWidth, (canvasSize.h - 24) / designHeight)
    const originX = Math.round((canvasSize.w - designWidth * scale) / 2) + pan.x
    const originY = Math.max(12, Math.round((canvasSize.h - designHeight * scale) / 2)) + pan.y

    const boxOf = (node: WorkflowNode) => {
      const delta = deltas[node.id] ?? { x: 0, y: 0 }
      return { x: node.x + delta.x, y: node.y + delta.y, w: node.w, h: node.h }
    }
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const active = draggingId ?? hovered ?? selected

    const bringToFront = useCallback((id: string) => {
      topZ.current += 1
      const next = topZ.current
      setZOrders((prev) => ({ ...prev, [id]: next }))
    }, [])

    const activate = useCallback(
      (node: WorkflowNode) => {
        if (!interactive) return
        if (node.onOpen) {
          node.onOpen()
          return
        }
        bringToFront(node.id)
        setSelected((prev) => {
          const next = prev === node.id ? null : node.id
          onNodeSelect?.(next)
          return next
        })
      },
      [interactive, bringToFront, onNodeSelect],
    )

    const onNodeDown = (node: WorkflowNode, e: React.PointerEvent<HTMLDivElement>) => {
      if (!interactive) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      bringToFront(node.id)
      setDraggingId(node.id)
      const delta = deltas[node.id] ?? { x: 0, y: 0 }
      dragMeta.current = { id: node.id, startX: e.clientX, startY: e.clientY, originDx: delta.x, originDy: delta.y, moved: false }
    }

    const onNodeMove = (node: WorkflowNode, e: React.PointerEvent<HTMLDivElement>) => {
      const meta = dragMeta.current
      if (!meta || meta.id !== node.id) return
      const dx = (e.clientX - meta.startX) / scale
      const dy = (e.clientY - meta.startY) / scale
      if (!meta.moved && Math.hypot(dx, dy) > 4) {
        meta.moved = true
        setHasMoved(true)
      }
      if (!meta.moved) return
      const nextX = clamp(node.x + meta.originDx + dx, -40, designWidth - node.w + 40)
      const nextY = clamp(node.y + meta.originDy + dy, -20, designHeight - node.h + 40)
      setDeltas((prev) => ({ ...prev, [node.id]: { x: nextX - node.x, y: nextY - node.y } }))
    }

    const onNodeUp = (node: WorkflowNode, e: React.PointerEvent<HTMLDivElement>) => {
      const meta = dragMeta.current
      if (!meta || meta.id !== node.id) return
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
      dragMeta.current = null
      setDraggingId(null)
      if (!meta.moved && e.type === 'pointerup') activate(node)
    }

    const onCanvasDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!interactive || e.target !== e.currentTarget) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setIsPanning(true)
      panMeta.current = { startX: e.clientX, startY: e.clientY, originX: pan.x, originY: pan.y, moved: false }
    }

    const onCanvasMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const meta = panMeta.current
      if (!meta) return
      const dx = e.clientX - meta.startX
      const dy = e.clientY - meta.startY
      if (!meta.moved && Math.hypot(dx, dy) > 4) {
        meta.moved = true
        setHasMoved(true)
      }
      if (meta.moved) setPan({ x: clamp(meta.originX + dx, -360, 360), y: clamp(meta.originY + dy, -220, 220) })
    }

    const onCanvasUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const meta = panMeta.current
      if (!meta) return
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
      panMeta.current = null
      setIsPanning(false)
      if (!meta.moved && selected !== null) {
        setSelected(null)
        onNodeSelect?.(null)
      }
    }

    const reset = () => {
      setDeltas({})
      setPan({ x: 0, y: 0 })
      setZOrders({})
      setHasMoved(false)
      setSelected(null)
      onNodeSelect?.(null)
    }

    const edgeActive = (edge: WorkflowEdge) => active !== null && (edge.from === active || edge.to === active)

    return (
      <div
        ref={ref}
        role="region"
        aria-label={ariaLabel}
        // Phones get the stacked list, which grows with its cards; only the canvas is clipped to the box.
        className={cn('relative w-full antialiased select-none md:h-full md:min-h-[420px] md:overflow-hidden', className)}
      >
        {showGrid && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-75 dark:opacity-35"
            style={{
              backgroundImage: 'radial-gradient(circle, rgba(148, 163, 184, 0.30) 1.25px, transparent 1.25px)',
              backgroundSize: '20px 20px',
              backgroundPosition: `${pan.x % 20}px ${pan.y % 20}px`,
            }}
          />
        )}

        {/* Desktop/tablet: the canvas. */}
        <div
          ref={canvasRef}
          onPointerDown={onCanvasDown}
          onPointerMove={onCanvasMove}
          onPointerUp={onCanvasUp}
          onPointerCancel={onCanvasUp}
          className={cn('relative hidden h-full w-full overflow-hidden md:block', interactive && (isPanning ? 'cursor-grabbing' : 'cursor-grab'))}
          style={{ touchAction: 'none' }}
        >
          <div
            className="pointer-events-none absolute"
            style={{ left: originX, top: originY, width: designWidth, height: designHeight, transform: `scale(${scale})`, transformOrigin: '0 0' }}
          >
            <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" fill="none" aria-hidden="true">
              {edges.map((edge) => {
                const fromNode = byId.get(edge.from)
                const toNode = byId.get(edge.to)
                if (!fromNode || !toNode) return null
                const a = sidePoint(boxOf(fromNode), edge.fromSide ?? 'bottom', edge.fromAt)
                const b = sidePoint(boxOf(toNode), edge.toSide ?? 'top', edge.toAt)
                const on = edgeActive(edge)
                const stroke = on ? ACTIVE_STROKE : IDLE_STROKE
                const width = on ? 2 : 1.6
                const key = `${edge.from}-${edge.to}`
                const horizontal = edge.fromSide === 'left' || edge.fromSide === 'right'
                const kind = edge.kind ?? 'curve'

                if (kind === 'dashed') {
                  const branch = dashedBranch(a, { x: b.x, y: b.y - 6 })
                  return (
                    <g key={key}>
                      <motion.path
                        d={branch.path}
                        stroke={stroke}
                        strokeWidth={width}
                        strokeDasharray="4.5 4.5"
                        strokeLinecap="round"
                        animate={motionEnabled ? { strokeDashoffset: [0, -18] } : undefined}
                        transition={motionEnabled ? { duration: 1.8, repeat: Infinity, ease: 'linear' } : undefined}
                      />
                      <path d={branch.arrow} stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                  )
                }

                const d = kind === 'elbow' ? elbowPath(a, b) : horizontal ? horizontalCurve(a, b) : verticalCurve(a, b)
                return (
                  <g key={key}>
                    <path d={d} stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
                    {edge.flow && motionEnabled ? (
                      <motion.path
                        d={d}
                        stroke={ACTIVE_STROKE}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeDasharray="24 260"
                        animate={{ strokeDashoffset: [284, 0] }}
                        transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
                        opacity={0.72}
                      />
                    ) : null}
                    {edge.port !== false ? <circle cx={a.x} cy={a.y} r="3.8" className="fill-card" stroke={stroke} strokeWidth="1.75" /> : null}
                  </g>
                )
              })}
            </svg>

            {nodes.map((node, index) => {
              const box = boxOf(node)
              const moved = Math.hypot(box.x - node.x, box.y - node.y) > 10
              const isActive = active === node.id
              const tilt = node.rotate ? (draggingId === node.id ? 1.5 : moved ? 0 : node.rotate) : 0
              return (
                <div
                  key={node.id}
                  role={interactive ? 'button' : undefined}
                  tabIndex={interactive ? 0 : undefined}
                  aria-label={node.label}
                  aria-pressed={interactive && !node.onOpen ? selected === node.id : undefined}
                  onPointerDown={(e) => onNodeDown(node, e)}
                  onPointerMove={(e) => onNodeMove(node, e)}
                  onPointerUp={(e) => onNodeUp(node, e)}
                  onPointerCancel={(e) => onNodeUp(node, e)}
                  onPointerEnter={() => setHovered(node.id)}
                  onPointerLeave={() => setHovered((prev) => (prev === node.id ? null : prev))}
                  onFocus={() => setHovered(node.id)}
                  onBlur={() => setHovered((prev) => (prev === node.id ? null : prev))}
                  onKeyDown={(e) => {
                    if (interactive && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      activate(node)
                    }
                  }}
                  style={{
                    left: box.x,
                    top: box.y,
                    width: box.w,
                    height: box.h,
                    zIndex: isActive && node.popover ? 60 : (zOrders[node.id] ?? 10 + index),
                    touchAction: 'none',
                    transform: tilt ? `rotate(${tilt}deg)` : undefined,
                  }}
                  className={cn(
                    'pointer-events-auto absolute border text-left transition-[box-shadow,transform] duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400',
                    SHAPE_CLASS[node.shape ?? 'card'],
                    workflowSurface,
                    isActive && ACTIVE_RING,
                    draggingId === node.id && DRAGGING_CLASS,
                    interactive ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
                    node.className,
                  )}
                >
                  {node.dragHint && interactive && !hasMoved ? <DragHand /> : null}
                  {node.content}
                  <AnimatePresence>
                    {node.popover && isActive && draggingId !== node.id ? (
                      <motion.div
                        initial={{ opacity: 0, y: -4, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.97 }}
                        transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 380, damping: 30, mass: 0.85 }}
                        className={cn(
                          'text-muted-foreground pointer-events-none absolute top-[calc(100%+8px)] left-0 w-full min-w-[240px] rounded-xl border p-3 text-[11.5px] leading-relaxed',
                          workflowSurface,
                        )}
                      >
                        {node.popover}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>

          <AnimatePresence>
            {interactive && hasMoved && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 6, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.95 }}
                transition={{ duration: 0.16 }}
                onClick={(e) => {
                  e.stopPropagation()
                  reset()
                }}
                aria-label="Reset canvas layout"
                className={cn(
                  'text-muted-foreground hover:text-foreground absolute bottom-4 left-4 z-[70] inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium tracking-[-0.01em] backdrop-blur-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400',
                  workflowSurface,
                )}
              >
                <RotateCcw className="h-3 w-3" />
                Reset canvas
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* Phones: the same nodes as a stacked tree. */}
        <ol className="relative flex w-full flex-col items-center px-4 py-6 md:hidden">
          {nodes.map((node, index) => {
            const inner = node.mobileContent ?? node.content
            const shape = node.shape ?? 'card'
            // Each node keeps its own row/column layout, just full width.
            const layout =
              shape === 'pill'
                ? cn('flex items-center gap-2.5 px-4 py-3', node.className?.includes('justify-between') && 'justify-between')
                : shape === 'tag'
                  ? 'text-muted-foreground w-auto px-3 py-1 text-[11px] font-medium'
                  : 'flex flex-col gap-3 p-4'
            const card = cn('w-full max-w-[340px] rounded-2xl border text-left', workflowSurface, layout)
            return (
              <li key={node.id} className="flex w-full flex-col items-center">
                {index > 0 ? <span aria-hidden="true" className="h-4 w-0.5 bg-sky-300/80" /> : null}
                {node.onOpen ? (
                  <button type="button" aria-label={node.label} onClick={node.onOpen} className={cn(card, 'focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:outline-none')}>
                    {inner}
                  </button>
                ) : (
                  <div aria-label={node.label} className={card}>
                    {inner}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    )
  },
)

ProjectWorkflowTree.displayName = 'ProjectWorkflowTree'

export { ProjectWorkflowTree }
export default ProjectWorkflowTree
