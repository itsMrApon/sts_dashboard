'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, Check, Loader2, Search } from 'lucide-react'
import { approveLead, removeLeadApproval, setLeadOutcome } from '@/actions/leadApproach'
import { cardButton, cardChoice, cardField, cardHint, cardInset, cardLabel } from '@/components/messages/leadCardStyles'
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

/** Where an approved lead stands: the card's label in Messages. Null = not approved yet. */
export function approachStatus(lead: LeadProfileData): { tone: 'done' | 'muted' | 'ready' | 'missed' | 'booked'; text: string } | null {
  const approach = lead.approach
  if (approach?.outcome === 'WON') return { tone: 'done', text: `Won${approach.outcomeAt ? ` ${when(approach.outcomeAt)}` : ''}` }
  if (approach?.outcome === 'NOT_A_FIT') return { tone: 'muted', text: 'Not a fit' }
  if (!approach?.approvedAt) return null
  if (approach.approachedAt) return { tone: 'done', text: `Approached ${when(approach.approachedAt)}` }
  if (!approach.approachAt) return { tone: 'ready', text: 'Waiting in Ready to approach' }
  return approachState(new Date(approach.approachAt), null) === 'missed'
    ? { tone: 'missed', text: `Missed ${when(approach.approachAt)}` }
    : { tone: 'booked', text: `Booked ${when(approach.approachAt)}` }
}

/**
 * The lead's Approve step (a card in the lead's chat in Messages): after studying the lead (background below, their socials), the
 * creator writes how to approach them. Approved leads wait in Ready to approach on Lead → Calendar.
 */
export function LeadApproach({ lead, onChanged }: { lead: LeadProfileData; onChanged?: () => void }) {
  const router = useRouter()
  // In Messages the panel reloads itself; on a page, the page does.
  const refresh = onChanged ?? (() => router.refresh())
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
        refresh()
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
        refresh()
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
        refresh()
      }),
    )


  return (
    <div className="flex flex-col gap-3">
      {(approved || closed) && !formOpen && approach ? (
        <>
          {approved ? (
            <p className="text-[0.875rem]/[1.25rem]">
              <span className="text-(color:--chatcn-fg-subtle)">How: </span>
              {approachChannelLabel(approach.channel)}
              <span className="text-(color:--chatcn-fg-subtle)"> · Priority: </span>
              {APPROACH_PRIORITIES.find((item) => item.id === approach.priority)?.label ?? 'Normal'}
            </p>
          ) : null}
          {approach.note ? <p className={cn(cardInset, 'whitespace-pre-wrap')}>{approach.note}</p> : null}
          {followUpLine(approach) ? <p className={cardHint}>{followUpLine(approach)}</p> : null}
          <div className="flex flex-wrap gap-1.5">
            {approach.outcome ? (
              <button type="button" className={cardButton()} disabled={pending} onClick={() => markOutcome(null)}>
                Reopen
              </button>
            ) : approach.approachedAt ? (
              <>
                <button type="button" className={cardButton('primary')} disabled={pending} onClick={() => markOutcome('WON')}>
                  Won
                </button>
                <button type="button" className={cardButton()} disabled={pending} onClick={() => markOutcome('NOT_A_FIT')}>
                  Not a fit
                </button>
              </>
            ) : null}
            {approach.outcome ? null : approach.approachedAt ? (
              <button type="button" className={cardButton('primary')} disabled={pending} onClick={() => setEditing('again')}>
                Approach again
              </button>
            ) : (
              <button type="button" className={cardButton()} disabled={pending} onClick={() => setEditing('plan')}>
                Edit plan
              </button>
            )}
            {approved ? (
              <Link href="/lead/calendar" className={cardButton()}>
                <CalendarClock aria-hidden />
                Calendar
              </Link>
            ) : null}
            {approach.outcome ? null : (
              <button type="button" className={cardButton('ghost')} disabled={pending} onClick={remove}>
                Remove approval
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          {!approved ? (
            <div className="flex flex-col gap-2">
              <p className="text-[0.875rem]/[1.25rem] text-(color:--chatcn-fg-muted)">
                Study them first: ask about them below, look at their website and socials. Then write how you&rsquo;ll approach them.
                Approved leads wait on the calendar for a time.
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Search className="size-3.5 text-(color:--chatcn-fg-subtle)" aria-hidden />
                {studyLinks(lead).map((link) => (
                  <a key={link.label} href={link.href} target="_blank" rel="noreferrer" className={cn(cardButton(), 'h-7 px-3')}>
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <span className={cardLabel}>How will you reach them?</span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="radiogroup" aria-label="How to reach them">
              {APPROACH_CHANNELS.map((item) => {
                const missing = channelReady(lead, item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={channel === item.id}
                    onClick={() => setChannel(item.id)}
                    className={cn(cardChoice(channel === item.id), 'flex flex-col items-start')}
                  >
                    {item.label}
                    {missing ? <span className={cardHint}>{missing}</span> : null}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className={cardLabel}>Priority</span>
            <div className="flex gap-1.5" role="radiogroup" aria-label="Priority">
              {APPROACH_PRIORITIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={priority === item.id}
                  onClick={() => setPriority(item.id)}
                  className={cardChoice(priority === item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className={cn(cardLabel, 'flex items-baseline justify-between')}>
              What will you say or offer?
              <span className="font-mono tabular-nums">
                {note.length}/{APPROACH_NOTE_MAX}
              </span>
            </span>
            <textarea
              value={note}
              maxLength={APPROACH_NOTE_MAX}
              rows={3}
              placeholder="What you found and your opening. e.g. No online booking on their site; offer the booking page. Ask for the owner, Sara."
              onChange={(event) => setNote(event.target.value)}
              className={cn(cardField, 'resize-none')}
            />
          </label>

          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={cardButton('primary')} disabled={pending || note.trim().length < 3} onClick={save}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
              {approved && editing === 'plan' ? 'Save plan' : 'Approve'}
            </button>
            {approved ? (
              <button type="button" className={cardButton('ghost')} disabled={pending} onClick={() => setEditing(false)}>
                Cancel
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
