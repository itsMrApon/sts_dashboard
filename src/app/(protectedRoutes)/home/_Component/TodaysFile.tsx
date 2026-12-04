'use client'

import React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, Brain, Clapperboard, Globe, Plug, PhoneCall, Presentation, Rocket, type LucideIcon } from 'lucide-react'
import { FrostedFolderLookbook, type FolderSheet } from '@/components/ui/frosted-folder-lookbook'
import { TaskCheckbox } from '@/components/ui/task-checkbox'
import { openTodaysFileAction, setTaskDoneAction } from '@/actions/todaysFile'
import type { CardIcon, FileCard, TodaysFileView } from '@/lib/home/todaysFile'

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

/** The card behind each list. */
const CARD_SURFACE = '#15131c'

/** Below this stage width (phones, tablets) one card at a time, swiped; wider, a 2×2 grid. */
const WIDE_STAGE = 1000
/** Portrait cards when swiping; wider cards in the 2×2 grid. Defined here so it stays stable. */
const cardRatio = (stageWidth: number) => (stageWidth < WIDE_STAGE ? 1.36 : 0.8)

function TaskCard({ card, busy, onDone }: { card: FileCard; busy: boolean; onDone: (taskId: string, done: boolean) => void }) {
  const Icon = ICONS[card.icon]
  const done = card.tasks.filter((task) => task.done).length
  return (
    // `dark` so the checkboxes draw their dark look on this dark card
    <div className="dark flex h-full flex-col p-[1.25em] text-left">
      <div className="flex items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-100">
          <Icon className="size-4 text-neutral-400" aria-hidden />
          {card.title}
        </h3>
        <span className="text-xs tabular-nums text-neutral-400">
          {done}/{card.tasks.length}
        </span>
      </div>
      <ul className="mt-4 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto">
        {card.tasks.map((task) => (
          <li key={task.id} className="flex items-start gap-2">
            <TaskCheckbox
              className="min-w-0 flex-1"
              label={task.title}
              checked={task.done}
              disabled={busy}
              onCheckedChange={(checked) => onDone(task.id, checked)}
            />
            {task.href ? (
              <Link
                href={task.href}
                aria-label={`Open: ${task.title}`}
                title="Open"
                className="-my-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-400"
              >
                <ArrowUpRight className="size-4" aria-hidden />
              </Link>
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
