'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, ExternalLink, Mail, MessageCircle } from 'lucide-react'
import { sendLeadProject, setLeadProjectSent } from '@/actions/leadProjectLink'
import { cardButton, cardField, cardHint, cardLabel } from '@/components/messages/leadCardStyles'
import { guardAction } from '@/lib/clientActionErrors'
import type { LeadProjectOrderState, LeadProjectPanel } from '@/lib/leads/projectLink/linkTypes'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { LeadProfileData } from './leadProfileTypes'

function day(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const ORDER_LABEL: Record<Exclude<LeadProjectOrderState, null>, string> = {
  paid: 'paid',
  deposit: 'deposit paid',
  started: 'started checkout',
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

/** What happened with their link: the card's label in Messages. Null = no link yet. */
export function projectLinkStatus(panel: LeadProjectPanel | null): { paid: boolean; text: string } | null {
  const link = panel?.link
  if (!link) return null
  const parts = [link.sentAt ? `Sent ${day(link.sentAt)}` : 'Not sent yet']
  if (link.openCount) parts.push(`opened ${link.openCount}×`)
  if (link.chatCount) parts.push(plural(link.chatCount, 'message', 'messages'))
  if (link.callCount) parts.push(plural(link.callCount, 'call', 'calls'))
  if (link.order) parts.push(ORDER_LABEL[link.order])
  return { paid: link.order === 'paid' || link.order === 'deposit', text: parts.join(' · ') }
}

/**
 * Send a project (a card in the lead's chat in Messages): pick one of your Sales projects (the one set for this kind of lead is
 * pre-selected), get the lead's personal link, send it. The project page then knows who they are,
 * and what they did there shows here.
 */
export function LeadProjectSend({ lead, panel, onChanged }: { lead: LeadProfileData; panel: LeadProjectPanel; onChanged?: () => void }) {
  const router = useRouter()
  const refresh = onChanged ?? (() => router.refresh())
  const [pending, startTransition] = useTransition()
  const link = panel.link
  const [selectedId, setSelectedId] = useState(link?.webinarId ?? panel.suggestedId ?? '')
  const [copied, setCopied] = useState(false)

  const selected = panel.projects.find((project) => project.id === selectedId) ?? null
  const showingLink = Boolean(link && link.webinarId === selectedId)
  const anyFits = panel.projects.some((project) => project.fits)
  const who = lead.company || lead.name
  const phoneDigits = (lead.phone ?? '').replace(/\D/g, '')
  const realEmail = lead.email && !lead.emailIsSynthetic ? lead.email : null

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>, success?: string) =>
    startTransition(
      guardAction(async () => {
        const result = await work()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        if (success) toast.success(success)
        refresh()
      }),
    )

  const makeLink = () => {
    if (!selectedId) return
    if (link && link.webinarId !== selectedId && (link.openCount > 0 || link.sentAt)) {
      const ok = window.confirm(`Their link will open "${selected?.title ?? 'this project'}" instead. What they did on the old one stops counting here. Switch?`)
      if (!ok) return
    }
    run(() => sendLeadProject(lead.id, selectedId), link ? 'Link now opens this project' : 'Link ready')
  }

  const markSent = (sent: boolean) => run(() => setLeadProjectSent(lead.id, sent))

  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("Couldn't copy. Select the link and copy it instead.")
    }
  }

  const message = link ? `Hi ${lead.name.split(' ')[0]}, here's the page I mentioned for ${who}: ${link.url}` : ''


  if (panel.projects.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-[0.875rem]/[1.25rem] text-(color:--chatcn-fg-muted)">
          You have no Sales project with a share link yet. Make one, then send it from here.
        </p>
        <Link href="/projects" className={cardButton()}>
          Open Sales
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[0.875rem]/[1.25rem] text-(color:--chatcn-fg-muted)">
        They open your project already known as {who}: no form, and its chat and voice know their business.
      </p>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="lead-project-select" className={cardLabel}>
          Project
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            id="lead-project-select"
            value={selectedId}
            disabled={pending}
            onChange={(event) => setSelectedId(event.target.value)}
            className={cn(cardField, 'h-9 min-w-0 flex-1 py-0')}
          >
            {panel.projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
                {project.fits ? ' · set for leads like this' : ''}
              </option>
            ))}
          </select>
          {!showingLink ? (
            <button type="button" className={cardButton('primary')} disabled={pending || !selectedId} onClick={makeLink}>
              {link ? 'Switch to this project' : 'Make the link'}
            </button>
          ) : null}
        </div>
        {!anyFits ? (
          <p className={cardHint}>No project is set for this kind of lead yet, so your newest one is picked. Set it in Sales → open a project → Suggest for leads.</p>
        ) : null}
      </div>

      {link && showingLink ? (
        <>
          <div className="flex flex-col gap-1.5">
            <span className={cardLabel}>Their personal link</span>
            <div className="flex items-center gap-1.5">
              <input
                readOnly
                value={link.url}
                aria-label="Their personal link"
                onFocus={(event) => event.currentTarget.select()}
                className={cn(cardField, 'h-9 min-w-0 flex-1 py-0 font-mono text-[0.75rem]')}
              />
              <button type="button" className={cardButton()} onClick={() => void copy()}>
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <a href={link.url} target="_blank" rel="noopener noreferrer" className={cardButton('ghost')}>
                <ExternalLink aria-hidden />
                Preview
              </a>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {phoneDigits.length >= 8 ? (
              <a
                href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => (link.sentAt ? undefined : markSent(true))}
                className={cardButton(link.sentAt ? 'outline' : 'primary')}
              >
                <MessageCircle aria-hidden />
                Send on WhatsApp
              </a>
            ) : null}
            {realEmail ? (
              <a
                href={`mailto:${realEmail}?subject=${encodeURIComponent(`For ${who}`)}&body=${encodeURIComponent(message)}`}
                onClick={() => (link.sentAt ? undefined : markSent(true))}
                className={cardButton()}
              >
                <Mail aria-hidden />
                Send by email
              </a>
            ) : null}
            <button type="button" className={cardButton('ghost')} disabled={pending} onClick={() => markSent(!link.sentAt)}>
              {link.sentAt ? 'Not sent' : 'I sent it'}
            </button>
          </div>
          <p className={cardHint}>
            {link.lastOpenedAt ? `Last opened ${day(link.lastOpenedAt)}. ` : ''}Your own Preview isn&apos;t counted. Their chats and calls also show in Messages.
          </p>
        </>
      ) : null}
    </div>
  )
}
