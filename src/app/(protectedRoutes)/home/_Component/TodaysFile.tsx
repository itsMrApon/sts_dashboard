'use client'

import React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, Brain, Clapperboard, Globe, Plug, PhoneCall, Presentation, Rocket, type LucideIcon } from 'lucide-react'
import { FrostedFolderLookbook, type FolderSheet } from '@/components/ui/frosted-folder-lookbook'
import { TaskCheckbox } from '@/components/ui/task-checkbox'
import { openTodaysFileAction, setTaskDoneAction } from '@/actions/todaysFile'
import type { CardIcon, FileCard, TodaysFileView } from '@/lib/home/todaysFile'
import { openLeadLink } from '@/components/messages/openMessages'

/**
 * Today's File: a frosted folder on the /home cubes. Opening it slides out four cards, each a short
 * to-do list. A new creator's first cards walk them through the app; after that, the cards are the
 * day's work. Tick a task to strike it through; the arrow opens where it is done.
 */

const TINT = '#8b5cf6'

const ICONS: Record<CardIcon, LucideIcon> = {
  lead: PhoneCall,
  project: Presentation,
  content: Clapperboard,
  brain: Brain,
  website: Globe,
  channels: Plug,
  grow: Rocket,
}

/** The card behind each list: the Brain page's near-black (its dot grid is drawn by NOTEBOOK). */
const CARD_SURFACE = '#0a0a0a'

/** Below this stage width (phones, tablets) one card at a time, swiped; wider, a 2×2 grid. */
const WIDE_STAGE = 1000
/**
 * Card height ÷ width: portrait when swiping; in the 2×2 grid wide and low, because the grid's
 * height is what runs out on laptop screens and wider cards wrap the tasks onto fewer lines, so
 * every list fits without scrolling. Defined here so it stays stable.
 */
const cardRatio = (stageWidth: number) => (stageWidth < WIDE_STAGE ? 1.36 : 0.62)

/** The Sales page's label style (its ALL · PRODUCTS · WEBINARS tabs), used for all the card text. */
const SALES_LABEL = 'font-mono text-[12px] uppercase tracking-[0.14em]'

/** A dotted notebook page: the Brain page's dot grid (same dots, spacing and strength). */
const NOTEBOOK: React.CSSProperties = {
  backgroundImage: 'radial-gradient(circle, rgb(148 163 184 / 0.105) 1.25px, transparent 1.25px)',
  backgroundSize: '20px 20px',
}

/** Spacing from roomy to tight: a card steps down only while its list would otherwise scroll. */
const DENSITY = [
  { head: 'py-[0.9em]', list: 'gap-[1.1em] py-[1em]', leading: 'leading-5' },
  { head: 'py-[0.7em]', list: 'gap-[0.65em] py-[0.65em]', leading: 'leading-5' },
  { head: 'py-[0.6em]', list: 'gap-[0.5em] py-[0.5em]', leading: 'leading-4' },
] as const

/**
 * The tightest spacing a card needs so its list fits without scrolling. Starts roomy again each time
 * the card changes size (layout size only: the folder's scaling transforms don't count).
 */
function useFitDensity(cardRef: React.RefObject<HTMLDivElement | null>, listRef: React.RefObject<HTMLUListElement | null>, contentKey: string) {
  const [fit, setFit] = React.useState({ size: '', density: 0 })

  React.useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const size = `${Math.round(entry.contentRect.width)}x${Math.round(entry.contentRect.height)}`
      setFit((current) => (current.size === size ? current : { size, density: 0 }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [cardRef])

  // new tasks or ticks can change the wrapping too
  React.useLayoutEffect(() => {
    setFit((current) => ({ ...current, density: 0 }))
  }, [contentKey])

  React.useLayoutEffect(() => {
    const list = listRef.current
    if (list && list.scrollHeight > list.clientHeight + 1 && fit.density < DENSITY.length - 1) {
      setFit((current) => ({ ...current, density: current.density + 1 }))
    }
  }, [fit, listRef])

  return DENSITY[fit.density]
}

function TaskCard({ card, busy, onDone }: { card: FileCard; busy: boolean; onDone: (taskId: string, done: boolean) => void }) {
  const Icon = ICONS[card.icon]
  const done = card.tasks.filter((task) => task.done).length
  const cardRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLUListElement>(null)
  const density = useFitDensity(cardRef, listRef, card.tasks.map((task) => task.title).join('|'))
  return (
    // `dark` so the checkboxes draw their dark look on this dark card
    <div ref={cardRef} className="dark flex h-full flex-col text-left" style={NOTEBOOK}>
      <div className={`flex shrink-0 items-center gap-[0.8em] border-b border-white/15 px-[1.25em] ${density.head}`}>
        <Icon className="size-4 shrink-0 text-neutral-400" aria-hidden />
        <h3 className={`min-w-0 flex-1 truncate font-medium text-neutral-100 ${SALES_LABEL}`}>{card.title}</h3>
        <span className={`tabular-nums text-neutral-400 ${SALES_LABEL}`}>
          {done}/{card.tasks.length}
        </span>
      </div>
      {/* Lines of one task sit close; tasks are spaced well apart, so each reads as one item. */}
      {/* Scrolls only if even the tightest spacing can't fit (a very short window). */}
      <ul ref={listRef} className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${density.list}`}>
        {card.tasks.map((task) => (
          <li key={task.id} className="flex items-start gap-2 pl-[1.25em] pr-[0.85em]">
            <TaskCheckbox
              className="min-w-0 flex-1"
              labelClassName={`${SALES_LABEL} ${density.leading}`}
              label={task.title}
              checked={task.done}
              disabled={busy}
              onCheckedChange={(checked) => onDone(task.id, checked)}
            />
            {task.href ? (
              <span className={`flex shrink-0 items-center ${density.leading === 'leading-4' ? 'h-4' : 'h-5'}`}>
                <Link
                  href={task.href}
                  onClick={(event) => openLeadLink(event, task.href ?? '')}
                  aria-label={`Open: ${task.title}`}
                  title="Open"
                  className="inline-flex size-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-400"
                >
                  <ArrowUpRight className="size-4" aria-hidden />
                </Link>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * `intro` (the /home headline) sits above the folder on phones. On wide screens it sits at the
 * left of the folder's stage, with the closed folder on the right; opening the file spreads the
 * four cards in one row across the whole width, so the intro fades out until it is closed.
 */
export default function TodaysFile({ intro }: { intro?: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  const [file, setFile] = React.useState<TodaysFileView | null>(null)
  const [failed, setFailed] = React.useState<string | null>(null)
  const [busyCard, setBusyCard] = React.useState<string | null>(null)
  const wrapRef = React.useRef<HTMLDivElement>(null)
  // wide stages put the intro at the left of the closed folder; narrower ones put it above
  const [wide, setWide] = React.useState(false)

  React.useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= WIDE_STAGE))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  React.useEffect(() => {
    let alive = true
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    openTodaysFileAction({ timeZone })
      .then((result) => {
        if (!alive) return
        if (result.ok) setFile(result.data)
        else setFailed(result.error)
      })
      .catch(() => alive && setFailed('Couldn’t open today’s file.'))
    return () => {
      alive = false
    }
  }, [])

  /** Ticks at once, saves, and puts the tick back if the save fails. */
  const setDone = React.useCallback(
    async (cardId: string, taskId: string, done: boolean) => {
      if (!file) return
      const before = file
      setFile({
        ...file,
        cards: file.cards.map((card) =>
          card.id === cardId ? { ...card, tasks: card.tasks.map((task) => (task.id === taskId ? { ...task, done } : task)) } : card,
        ),
      })
      setBusyCard(cardId)
      const result = await setTaskDoneAction({ day: file.day, cardId, taskId, done }).catch(() => null)
      setBusyCard(null)
      if (result?.ok) setFile(result.data)
      else {
        setFile(before)
        toast.error(result?.error ?? 'Couldn’t save. Try again.')
      }
    },
    [file],
  )

  const sheets: FolderSheet[] = React.useMemo(
    () =>
      (file?.cards ?? []).map((card) => ({
        title: card.title,
        surface: CARD_SURFACE,
        content: <TaskCard card={card} busy={busyCard === card.id} onDone={(taskId, done) => setDone(card.id, taskId, done)} />,
      })),
    [file, busyCard, setDone],
  )

  const tasks = file?.cards.flatMap((card) => card.tasks) ?? []
  const doneCount = tasks.filter((task) => task.done).length
  const total = tasks.length
  const finished = total > 0 && doneCount === total
  const starting = file?.kind === 'start'

  return (
    <div ref={wrapRef} className="relative w-full">
      {intro ? (
        <div
          className={`transition-opacity duration-300 ${
            wide ? `absolute left-0 top-1/2 z-10 max-w-[42%] -translate-y-1/2 ${open ? 'pointer-events-none opacity-0' : ''}` : 'mb-6'
          }`}
          aria-hidden={(wide && open) || undefined}
        >
          {intro}
        </div>
      ) : null}
      <FrostedFolderLookbook
        title={file ? (starting ? 'Getting started' : `File ${String(file.number).padStart(2, '0')}`) : 'Today’s file'}
        subtitle={
          failed ??
          (!file ? 'Opening…' : finished ? (starting ? 'Done. Daily tasks start tomorrow' : 'Filed. New one tomorrow') : `${total - doneCount} tasks to go`)
        }
        line={file ? `${file.dateLabel}${file.streak > 0 ? ` · ${file.streak}-day streak` : ''}` : undefined}
        footer={file ? (finished ? 'All done' : `${doneCount} of ${total} done`) : undefined}
        wordmark={starting ? 'Start' : 'Today'}
        sheets={sheets}
        openLabel={starting ? 'Open your getting started file' : 'Open today’s file'}
        closeLabel="Close the file"
        tint={TINT}
        background="transparent"
        closedSide="end"
        swipeOnPhones
        compactBelow={WIDE_STAGE}
        wideColumns={2}
        sheetRatio={cardRatio}
        openHint={false}
        onOpenChange={setOpen}
        // phones keep their height; bigger screens give the cards more room
        height="var(--today-h)"
        className="rounded-2xl [--today-h:clamp(540px,74svh,660px)] md:[--today-h:clamp(560px,80svh,820px)] lg:[--today-h:clamp(600px,84svh,900px)]"
      />
    </div>
  )
}
