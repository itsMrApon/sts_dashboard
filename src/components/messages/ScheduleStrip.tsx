'use client'

import { useEffect, useState, useTransition } from 'react'
import { AlarmClock } from 'lucide-react'
import { toast } from '@/lib/toast'
import { guardAction } from '@/lib/clientActionErrors'
import { cn } from '@/lib/utils'
import { deleteScheduleAction, runScheduleNowAction, scheduleForThreadAction, setScheduleEnabledAction } from '@/actions/aiSchedules'
import type { ThreadDetail } from '@/lib/messages/inbox'
import type { ScheduleView } from '@/lib/operator/schedules'

const BUTTON = 'text-muted-foreground hover:text-foreground hover:bg-muted rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50'

/** "Fri": the next run is within a week and the strip already says the time. */
function nextRun(schedule: ScheduleView): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: schedule.timezone, weekday: 'short' }).format(new Date(schedule.nextRunAt))
}

/**
 * Under the header of a scheduled /ai job's chat: when it runs, and Run now / Pause / Stop. Shows
 * nothing on other AI chats.
 */
export function ScheduleStrip({ threadId, onChange }: { threadId: string; onChange: (next: ThreadDetail) => void }) {
  const [schedule, setSchedule] = useState<ScheduleView | null>(null)
  const [confirmStop, setConfirmStop] = useState(false)
  const [running, setRunning] = useState(false)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    let live = true
    scheduleForThreadAction({ threadId })
      .then((res) => live && setSchedule(res.ok ? res.data : null))
      .catch(() => null)
    return () => {
      live = false
    }
  }, [threadId])

  if (!schedule) return null

  const runNow = () => {
    setRunning(true)
    startTransition(
      guardAction(async () => {
        try {
          const res = await runScheduleNowAction({ id: schedule.id })
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          onChange(res.data.thread)
          if (res.data.schedule) setSchedule(res.data.schedule)
        } finally {
          setRunning(false)
        }
      }),
    )
  }

  const toggle = () =>
    startTransition(
      guardAction(async () => {
        const res = await setScheduleEnabledAction({ id: schedule.id, enabled: !schedule.enabled })
        if (res.ok) setSchedule(res.data)
        else toast.error(res.error)
      }),
    )

  const stop = () =>
    startTransition(
      guardAction(async () => {
        const res = await deleteScheduleAction({ id: schedule.id })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        setSchedule(null)
        toast.success('Stopped. The chat and its past runs stay here.')
      }),
    )

  return (
    <div className="border-border bg-muted/40 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5 text-xs md:px-4">
      <AlarmClock className={cn('size-3.5 shrink-0', schedule.enabled ? 'text-violet-500' : 'text-muted-foreground')} aria-hidden />
      <p className="text-muted-foreground min-w-0 flex-1 truncate" title={`${schedule.when} (${schedule.timezone})`}>
        <span className="text-foreground font-medium">{schedule.when}</span>
        {schedule.enabled ? ` · next ${nextRun(schedule)}` : ' · paused'}
        {schedule.lastError ? <span className="text-rose-500"> · last run failed: {schedule.lastError}</span> : null}
      </p>
      {confirmStop ? (
        <span className="flex items-center gap-1">
          <span className="text-muted-foreground">Stop this job?</span>
          <button type="button" className={cn(BUTTON, 'text-rose-500 hover:text-rose-600')} disabled={pending} onClick={stop}>
            Stop
          </button>
          <button type="button" className={BUTTON} onClick={() => setConfirmStop(false)}>
            Keep
          </button>
        </span>
      ) : (
        <span className="flex items-center gap-0.5">
          <button type="button" className={BUTTON} disabled={pending} onClick={runNow}>
            {running ? 'Running…' : 'Run now'}
          </button>
          <button type="button" className={BUTTON} disabled={pending} onClick={toggle}>
            {schedule.enabled ? 'Pause' : 'Resume'}
          </button>
          <button type="button" className={BUTTON} disabled={pending} onClick={() => setConfirmStop(true)}>
            Stop
          </button>
        </span>
      )}
    </div>
  )
}
