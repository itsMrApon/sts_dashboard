'use client'

import React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, Brain, Check, Clapperboard, PenLine, PhoneCall, Presentation, RotateCcw, type LucideIcon } from 'lucide-react'
import { FrostedFolderLookbook, type FolderSheet } from '@/components/ui/frosted-folder-lookbook'
import { openTodaysFileAction, setMoveDoneAction, writeOwnMoveAction } from '@/actions/todaysFile'
import type { MoveArea, TodaysFileView, TodaysMove } from '@/lib/home/todaysFile'

/**
 * Today's File: a frosted folder on the /home cubes. Opening it slides out four moves only the
 * creator can make today (a lead, a project, content, the Brain). Each opens where it is done,
 * ticks off with an ink stamp, or can be swapped for the creator's own move.
 */

const TINT = '#8b5cf6'

const AREA: Record<MoveArea, { label: string; Icon: LucideIcon; from: string; to: string }> = {
  lead: { label: 'Lead', Icon: PhoneCall, from: '#4f46e5', to: '#1e1b4b' },
  project: { label: 'Project', Icon: Presentation, from: '#7c3aed', to: '#2e1065' },
  content: { label: 'Content', Icon: Clapperboard, from: '#db2777', to: '#3b0a2a' },
  brain: { label: 'Brain', Icon: Brain, from: '#0891b2', to: '#082f49' },
  own: { label: 'Yours', Icon: PenLine, from: '#57534e', to: '#1c1917' },
}

function MoveArt({ move }: { move: TodaysMove }) {
  const area = AREA[move.area]
  if (move.image) {
    // eslint-disable-next-line @next/next/no-img-element -- project thumbnails come from any host the creator used
    return <img src={move.image} alt="" className="absolute inset-0 size-full object-cover" draggable={false} />
  }
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: `radial-gradient(120% 90% at 20% 10%, ${area.from}, ${area.to})` }}>
      <div
        className="absolute inset-0 opacity-30"
        style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgba(255,255,255,.18) 0 1px, transparent 1px 10px)' }}
      />
      <area.Icon className="absolute right-[-12%] bottom-[-14%] size-[78%] text-white/15" strokeWidth={1.25} aria-hidden />
      <area.Icon className="absolute left-[10%] top-[12%] size-[22%] text-white" strokeWidth={1.75} aria-hidden />
    </div>
  )
}

const controlClass =
  'inline-flex h-[2.1em] items-center gap-[0.35em] rounded-full px-[0.75em] text-[0.82em] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-500 disabled:opacity-50'

function MoveControls({
  move,
  busy,
  onDone,
  onWrite,
}: {
  move: TodaysMove
  busy: boolean
  onDone: (done: boolean) => void
  onWrite: () => void
}) {
  return (
    <>
      {move.href && !move.done ? (
        <Link href={move.href} className={`${controlClass} bg-neutral-900 text-white hover:bg-neutral-700`}>
          Open
          <ArrowUpRight className="size-[1.1em]" aria-hidden />
        </Link>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => onDone(!move.done)}
        className={`${controlClass} ${move.done ? 'text-neutral-600 hover:bg-neutral-200' : 'bg-violet-600 text-white hover:bg-violet-500'}`}
      >
        {move.done ? <RotateCcw className="size-[1.05em]" aria-hidden /> : <Check className="size-[1.1em]" aria-hidden />}
        {move.done ? 'Undo' : 'Done'}
      </button>
      {!move.done ? (
        <button
          type="button"
          disabled={busy}
          onClick={onWrite}
          aria-label="Write your own move instead"
          title="Write your own move instead"
          className={`${controlClass} ml-auto px-[0.55em] text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900`}
        >
          <PenLine className="size-[1.05em]" aria-hidden />
        </button>
      ) : null}
    </>
  )
}

function OwnMoveInput({ onSave, onCancel, busy }: { onSave: (text: string) => void; onCancel: () => void; busy: boolean }) {
  const [text, setText] = React.useState('')
  return (
    <form
      className="flex w-full items-center gap-[0.35em]"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim()) onSave(text)
      }}
    >
      <input
        autoFocus
        value={text}
        maxLength={140}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // Escape here cancels the edit; it must not also close the folder
          if (event.key === 'Escape') {
            event.stopPropagation()
            onCancel()
          }
        }}
        placeholder="Your own move…"
        aria-label="Your own move for today"
        className="h-[2.1em] min-w-0 flex-1 rounded-full border border-neutral-300 bg-white px-[0.7em] text-[0.82em] text-neutral-900 outline-none focus:border-violet-500"
      />
      <button type="submit" disabled={busy || !text.trim()} className={`${controlClass} bg-violet-600 text-white hover:bg-violet-500`}>
        Save
      </button>
    </form>
  )
}

/**
 * `intro` (the /home headline) sits above the folder on phones. On wide screens it sits at the
 * left of the folder's stage, with the closed folder on the right; opening the file spreads the
 * four moves in one row across the whole width, so the intro fades out until it is closed.
 */
export default function TodaysFile({ intro }: { intro?: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  const [file, setFile] = React.useState<TodaysFileView | null>(null)
  const [failed, setFailed] = React.useState<string | null>(null)
  const [busyMove, setBusyMove] = React.useState<string | null>(null)
  const [writing, setWriting] = React.useState<string | null>(null)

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

  const setDone = React.useCallback(
    async (moveId: string, done: boolean) => {
      if (!file) return
      const before = file
      // tick at once; put it back if the save fails
      setFile({ ...file, moves: file.moves.map((move) => (move.id === moveId ? { ...move, done } : move)) })
      setBusyMove(moveId)
      const result = await setMoveDoneAction({ day: file.day, moveId, done }).catch(() => null)
      setBusyMove(null)
      if (result?.ok) setFile(result.data)
      else {
        setFile(before)
        toast.error(result?.error ?? 'Couldn’t save. Try again.')
      }
    },
    [file],
  )

  const saveOwn = React.useCallback(
    async (moveId: string, text: string) => {
      if (!file) return
      setBusyMove(moveId)
      const result = await writeOwnMoveAction({ day: file.day, moveId, text }).catch(() => null)
      setBusyMove(null)
      if (result?.ok) {
        setFile(result.data)
        setWriting(null)
      } else toast.error(result?.error ?? 'Couldn’t save. Try again.')
    },
    [file],
  )

  const sheets: FolderSheet[] = React.useMemo(
    () =>
      (file?.moves ?? []).map((move, index) => ({
        media: <MoveArt move={move} />,
        code: `Move ${String(index + 1).padStart(2, '0')} · ${AREA[move.area].label}`,
        title: move.title,
        detail: move.detail,
        stamp: move.done ? 'Done' : undefined,
        actions:
          writing === move.id ? (
            <OwnMoveInput busy={busyMove === move.id} onCancel={() => setWriting(null)} onSave={(text) => saveOwn(move.id, text)} />
          ) : (
            <MoveControls move={move} busy={busyMove === move.id} onDone={(done) => setDone(move.id, done)} onWrite={() => setWriting(move.id)} />
          ),
      })),
    [file, writing, busyMove, saveOwn, setDone],
  )

  const doneCount = file?.moves.filter((move) => move.done).length ?? 0
  const total = file?.moves.length ?? 0
  const finished = total > 0 && doneCount === total

  return (
    <div className="relative w-full">
      {intro ? (
        <div
          className={`mb-6 transition-opacity duration-300 lg:absolute lg:left-0 lg:top-1/2 lg:z-10 lg:mb-0 lg:max-w-[42%] lg:-translate-y-1/2 ${
            open ? 'lg:pointer-events-none lg:opacity-0' : ''
          }`}
          aria-hidden={open || undefined}
        >
          {intro}
        </div>
      ) : null}
      <FrostedFolderLookbook
      title={file ? `File ${String(file.number).padStart(2, '0')}` : 'Today’s file'}
      subtitle={failed ?? (!file ? 'Opening…' : finished ? 'Filed. New one tomorrow' : `${total} moves for today`)}
      line={file ? `${file.dateLabel}${file.streak > 0 ? ` · ${file.streak}-day streak` : ''}` : undefined}
      footer={file ? (finished ? 'All done' : `${doneCount} of ${total} done`) : undefined}
      wordmark="Today"
      sheets={sheets}
      openLabel="Open today’s file"
      closeLabel="Close the file"
      tint={TINT}
      background="transparent"
      closedSide="end"
      swipeOnPhones
      openHint={false}
      onOpenChange={setOpen}
      height="clamp(540px, 74svh, 660px)"
      className="rounded-2xl"
    />
    </div>
  )
}
