'use client'

import { useState, useTransition } from 'react'
import { saveMorningSummaryAction } from '@/actions/morningSummary'
import { guardAction } from '@/lib/clientActionErrors'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { MorningSummarySetting as Setting } from '@/lib/leads/morningSummarySetting'

const CHOICES = [
  { id: 'email', label: 'Email' },
  { id: 'telegram', label: 'Telegram' },
  { id: 'off', label: 'Off' },
] as const

/**
 * Lead → Automation → Morning summary: every morning at 7:30 (Dhaka), new leads, today's calls,
 * questions your AI could not answer and new reviews, with a link that starts Call next lead.
 */
export function MorningSummarySetting({ initial }: { initial: Setting }) {
  const [via, setVia] = useState(initial.via)
  const [pending, startTransition] = useTransition()

  const pick = (next: Setting['via']) => {
    if (next === via) return
    const before = via
    setVia(next)
    startTransition(
      guardAction(async () => {
        const res = await saveMorningSummaryAction({ via: next })
        if (!res.ok) {
          setVia(before)
          toast.error(res.error)
          return
        }
        toast.success(next === 'off' ? 'Morning summary off' : `Morning summary by ${next === 'email' ? 'email' : 'Telegram'}`)
      }),
    )
  }

  const note =
    via === 'email'
      ? initial.email
        ? `To ${initial.email}.`
        : 'Your account has no email we can send to.'
      : via === 'telegram'
        ? initial.telegramLinked
          ? 'To your linked Telegram.'
          : 'Telegram is not linked, so nothing is sent. Link it in Integrations, or pick Email.'
        : 'Nothing is sent. Home and Notifications still show your day.'

  return (
    <section id="morning-summary" className="scroll-mt-6">
      <h2 className="text-sm font-semibold">Morning summary</h2>
      <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
        Every morning at 7:30 (Dhaka): new leads, today&apos;s calls, customer questions your AI could not answer and new reviews, with a
        link that starts Call next lead. Sent only when there is something.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3 border border-border p-4">
        <div className="flex gap-1" role="radiogroup" aria-label="Send the morning summary by">
          {CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              role="radio"
              aria-checked={via === choice.id}
              disabled={pending}
              onClick={() => pick(choice.id)}
              className={cn(
                'h-8 border px-3 text-sm transition-colors disabled:opacity-60',
                via === choice.id ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{note}</p>
      </div>
    </section>
  )
}
