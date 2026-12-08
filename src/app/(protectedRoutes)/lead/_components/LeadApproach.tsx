'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, Check, Loader2, Search, UserCheck } from 'lucide-react'
import { approveLead, removeLeadApproval, setLeadOutcome } from '@/actions/leadApproach'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { guardAction } from '@/lib/clientActionErrors'
import {
  APPROACH_CHANNELS,
  APPROACH_NOTE_MAX,
  APPROACH_PRIORITIES,
  approachChannelLabel,
  approachState,
  type ApproachChannel,
} from '@/lib/leads/approach'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { LeadProfileData } from './leadProfileTypes'

function when(value: string) {
  return new Date(value).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** Searches to study them before approving: their socials and what people say. */
function studyLinks(lead: LeadProfileData) {
  const who = [lead.name, lead.company && lead.company !== lead.name ? lead.company : null].filter(Boolean).join(' ')
  // The city: the part before "NY 11104" in a Maps address, if there is one.
  const parts = (lead.address ?? '').split(',').map((part) => part.trim())
  const stateAt = parts.findIndex((part) => /^[A-Z]{2}\s+\d{4,6}$/.test(part))
  const where = stateAt > 0 ? parts[stateAt - 1] : ''
  const q = (text: string) => encodeURIComponent(text.trim())
  return [
    { label: 'Google', href: `https://www.google.com/search?q=${q(`${who} ${where}`)}` },
    { label: 'Instagram', href: `https://www.google.com/search?q=${q(`site:instagram.com ${who}`)}` },
    { label: 'Facebook', href: `https://www.google.com/search?q=${q(`site:facebook.com ${who}`)}` },
    { label: 'LinkedIn', href: `https://www.google.com/search?q=${q(`site:linkedin.com ${who}`)}` },
  ]
}

/** What happened after the approach: their reply, or the follow-up emails. */
function followUpLine(approach: NonNullable<LeadProfileData['approach']>): string | null {
  if (approach.outcome || !approach.approachedAt) return null
  if (approach.repliedAt) return `They replied ${when(approach.repliedAt)}: answer in Messages.`
  if (approach.mauticFollowUpAt && !approach.mauticStopReason) {
    return approach.mauticOpenedAt
      ? `In your Mautic follow-up since ${when(approach.mauticFollowUpAt)} · opened an email ${when(approach.mauticOpenedAt)}`
      : `In your Mautic follow-up since ${when(approach.mauticFollowUpAt)}`
  }
  if (approach.followUpRound) return `Follow-up ${approach.followUpRound}: no reply yet.`
  return null
}

/** Which ways to reach them are open with what the lead has. */
function channelReady(lead: LeadProfileData, channel: ApproachChannel): string | null {
  if ((channel === 'call' || channel === 'whatsapp') && !lead.phone) return 'No phone yet'
  if (channel === 'email' && lead.emailIsSynthetic) return 'No email yet'
  if (channel === 'visit' && !lead.address) return 'No address yet'
  return null
}

/**
 * The lead page's Approve step: after studying the lead (background below, their socials), the
 * creator writes how to approach them. Approved leads wait in Ready to approach on Lead → Calendar.
 */
export function LeadApproach({ lead }: { lead: LeadProfileData }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const approach = lead.approach
  const approved = Boolean(approach?.approvedAt)
  const firstOpen = (['call', 'whatsapp', 'email', 'visit'] as const).find((channel) => !channelReady(lead, channel)) ?? 'call'
  const [editing, setEditing] = useState<false | 'plan' | 'again'>(false)
  const [channel, setChannel] = useState<ApproachChannel>(
    (APPROACH_CHANNELS.find((item) => item.id === approach?.channel)?.id as ApproachChannel | undefined) ?? firstOpen,
  )
  const [priority, setPriority] = useState<number>(approach?.priority ?? 2)
  const [note, setNote] = useState(approach?.note ?? '')
  // Marked Not a fit straight from To review: nothing to plan, only Reopen.
  const closed = Boolean(approach?.outcome)
  const formOpen = (!approved && !closed) || editing !== false

  const save = () =>
    startTransition(
      guardAction(async () => {
        const result = await approveLead(lead.id, { channel, priority, note, again: editing === 'again' })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(approved && editing === 'plan' ? 'Plan saved' : 'Approved', {
          description: approved && editing === 'plan' ? undefined : 'It waits in Ready to approach on the calendar.',
          action: { label: 'Calendar', onClick: () => router.push('/lead/calendar') },
        })
        setEditing(false)
        router.refresh()
      }),
    )

  const markOutcome = (outcome: 'WON' | 'NOT_A_FIT' | null) =>
    startTransition(
      guardAction(async () => {
        const result = await setLeadOutcome(lead.id, outcome)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(outcome === 'WON' ? 'Won' : outcome === 'NOT_A_FIT' ? 'Marked not a fit' : 'Reopened', {
          description: outcome ? 'Any follow-up emails stop.' : undefined,
        })
        router.refresh()
      }),
    )

  const remove = () =>
    startTransition(
      guardAction(async () => {
        const result = await removeLeadApproval(lead.id)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success('Off the calendar')
        router.refresh()
      }),
    )

  // Where an approved lead stands on the calendar.
  const status = (() => {
    if (approach?.outcome === 'WON') return { tone: 'done', text: `Won${approach.outcomeAt ? ` ${when(approach.outcomeAt)}` : ''}` }
    if (approach?.outcome === 'NOT_A_FIT') return { tone: 'muted', text: 'Not a fit' }
    if (!approach?.approvedAt) return null
    if (approach.approachedAt) return { tone: 'done', text: `Approached ${when(approach.approachedAt)}` }
    if (!approach.approachAt) return { tone: 'ready', text: 'Waiting in Ready to approach' }
    return approachState(new Date(approach.approachAt), null) === 'missed'
      ? { tone: 'missed', text: `Missed ${when(approach.approachAt)} · back in Ready` }
      : { tone: 'booked', text: `Booked ${when(approach.approachAt)}` }
  })()

  return (
    <section className="mx-auto w-full max-w-5xl border border-border" aria-labelledby="lead-approach-title">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <UserCheck className={cn('h-4 w-4', approved ? 'text-indigo-400' : 'text-muted-foreground')} aria-hidden />
        <h2 id="lead-approach-title" className="text-sm font-semibold">
          {approved ? 'Approved to approach' : 'Approve to approach'}
        </h2>
        {status ? (
          <span
            className={cn(
              'font-mono text-[10px] tracking-[0.14em] uppercase',
              status.tone === 'missed' ? 'text-amber-400' : status.tone === 'done' ? 'text-emerald-400' : 'text-muted-foreground',
            )}
          >
            {status.text}
          </span>
        ) : null}
        {approved ? (
          <Button asChild size="sm" variant="outline" className="ml-auto h-8">
            <Link href="/lead/calendar">
              <CalendarClock className="h-3.5 w-3.5" aria-hidden />
              Calendar
            </Link>
          </Button>
        ) : null}
      </header>

      {(approved || closed) && !formOpen && approach ? (
        <div className="flex flex-col gap-3 px-4 py-3">
          <p className={cn('text-sm', !approved && 'hidden')}>
            <span className="text-muted-foreground">How: </span>
            {approachChannelLabel(approach.channel)}
            <span className="text-muted-foreground"> · Priority: </span>
            {APPROACH_PRIORITIES.find((item) => item.id === approach.priority)?.label ?? 'Normal'}
          </p>
          {approach.note ? <p className="border border-border bg-muted/20 px-3 py-2 text-sm whitespace-pre-wrap">{approach.note}</p> : null}
          {followUpLine(approach) ? <p className="text-xs text-muted-foreground">{followUpLine(approach)}</p> : null}
          <div className="flex flex-wrap gap-2">
            {approach.outcome ? (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => markOutcome(null)}>
                Reopen
              </Button>
            ) : approach.approachedAt ? (
              <>
                <Button size="sm" disabled={pending} onClick={() => markOutcome('WON')}>
                  Won
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => markOutcome('NOT_A_FIT')}>
                  Not a fit
                </Button>
              </>
            ) : null}
            {approach.outcome ? null : approach.approachedAt ? (
              <Button size="sm" disabled={pending} onClick={() => setEditing('again')}>
                Approach again
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing('plan')}>
                Edit plan
              </Button>
            )}
            {approach.outcome ? null : (
              <Button size="sm" variant="ghost" disabled={pending} onClick={remove}>
                Remove approval
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 px-4 py-4">
          {!approved ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">
                Study them first: the background below, their website and socials. Then write how you&rsquo;ll approach them. Approved leads
                wait on the calendar for a time.
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                {studyLinks(lead).map((link) => (
                  <a
                    key={link.label}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="border border-border px-2.5 py-1 text-xs transition-colors hover:bg-muted/50"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">How will you reach them?</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="How to reach them">
              {APPROACH_CHANNELS.map((item) => {
                const missing = channelReady(lead, item.id)
                const on = channel === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setChannel(item.id)}
                    className={cn(
                      'flex flex-col items-start border px-3 py-2 text-left text-sm transition-colors',
                      on ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    {item.label}
                    {missing ? <span className="text-[11px] text-muted-foreground">{missing}</span> : null}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">Priority</span>
            <div className="flex gap-2" role="radiogroup" aria-label="Priority">
              {APPROACH_PRIORITIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={priority === item.id}
                  onClick={() => setPriority(item.id)}
                  className={cn(
                    'border px-3 py-1.5 text-sm transition-colors',
                    priority === item.id ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between text-xs font-medium">
              What will you say or offer?
              <span className="font-mono text-[10px] text-muted-foreground">
                {note.length}/{APPROACH_NOTE_MAX}
              </span>
            </span>
            <Textarea
              value={note}
              maxLength={APPROACH_NOTE_MAX}
              rows={4}
              placeholder="What you found and your opening. e.g. No online booking on their site; offer the booking page. Ask for the owner, Sara."
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || note.trim().length < 3} onClick={save}>
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
              {approved && editing === 'plan' ? 'Save plan' : 'Approve'}
            </Button>
            {approved ? (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </section>
  )
}
