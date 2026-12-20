'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, ExternalLink, Mail, MessageCircle, Send } from 'lucide-react'
import { sendLeadProject, setLeadProjectSent } from '@/actions/leadProjectLink'
import { Button } from '@/components/ui/button'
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

/**
 * Lead page → Send a project: pick one of your Sales projects (the one set for this kind of lead is
 * pre-selected), get the lead's personal link, send it. The project page then knows who they are,
 * and what they did there shows here.
 */
export function LeadProjectSend({ lead, panel }: { lead: LeadProfileData; panel: LeadProjectPanel }) {
  const router = useRouter()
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
        router.refresh()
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

  const status = (() => {
    if (!link) return null
    const parts = [link.sentAt ? `Sent ${day(link.sentAt)}` : 'Not sent yet']
    if (link.openCount) parts.push(`opened ${link.openCount}×${link.lastOpenedAt ? ` (last ${day(link.lastOpenedAt)})` : ''}`)
    if (link.chatCount) parts.push(plural(link.chatCount, 'message', 'messages'))
    if (link.callCount) parts.push(plural(link.callCount, 'call', 'calls'))
    if (link.order) parts.push(ORDER_LABEL[link.order])
    return parts.join(' · ')
  })()

  return (
    <section className="mx-auto w-full max-w-5xl border border-border" aria-labelledby="lead-project-title">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <Send className={cn('h-4 w-4', link?.sentAt ? 'text-indigo-400' : 'text-muted-foreground')} aria-hidden />
        <h2 id="lead-project-title" className="text-sm font-semibold">
          Send a project
        </h2>
        {status ? (
          <span
            className={cn(
              'font-mono text-[10px] tracking-[0.14em] uppercase',
              link?.order === 'paid' || link?.order === 'deposit' ? 'text-emerald-400' : 'text-muted-foreground',
            )}
          >
            {status}
          </span>
        ) : null}
      </header>

      {panel.projects.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 px-4 py-4 text-sm">
          <p className="text-muted-foreground">You have no Sales project with a share link yet. Make one, then send it from here.</p>
          <Button asChild size="sm" variant="outline">
            <Link href="/projects">Open Sales</Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-4 py-4">
          <p className="text-sm text-muted-foreground">
            They open your project already known as {who}: no form, and its chat and voice know their business.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="lead-project-select" className="text-xs font-medium">
              Project
            </label>
            <select
              id="lead-project-select"
              value={selectedId}
              disabled={pending}
              onChange={(event) => setSelectedId(event.target.value)}
              className="h-8 min-w-0 flex-1 border border-border bg-background px-2 text-sm sm:max-w-md"
            >
              {panel.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                  {project.fits ? ' · set for leads like this' : ''}
                </option>
              ))}
            </select>
            {!showingLink ? (
              <Button size="sm" className="h-8" disabled={pending || !selectedId} onClick={makeLink}>
                {link ? 'Switch to this project' : 'Make the link'}
              </Button>
            ) : null}
          </div>

          {!anyFits ? (
            <p className="text-xs text-muted-foreground">
              No project is set for this kind of lead yet, so your newest one is picked. Set it in Sales → open a project → Suggest for leads.
            </p>
          ) : null}

          {link && showingLink ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  readOnly
                  value={link.url}
                  aria-label="Their personal link"
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-8 min-w-0 flex-1 border border-border bg-muted/20 px-2 font-mono text-xs"
                />
                <Button size="sm" variant="outline" className="h-8" onClick={() => void copy()}>
                  {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
                <Button asChild size="sm" variant="ghost" className="h-8">
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    Preview
                  </a>
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {phoneDigits.length >= 8 ? (
                  <Button asChild size="sm" variant="outline" className="h-8">
                    <a
                      href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => (link.sentAt ? undefined : markSent(true))}
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                      Send on WhatsApp
                    </a>
                  </Button>
                ) : null}
                {realEmail ? (
                  <Button asChild size="sm" variant="outline" className="h-8">
                    <a
                      href={`mailto:${realEmail}?subject=${encodeURIComponent(`For ${who}`)}&body=${encodeURIComponent(message)}`}
                      onClick={() => (link.sentAt ? undefined : markSent(true))}
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden />
                      Send by email
                    </a>
                  </Button>
                ) : null}
                {link.sentAt ? (
                  <Button size="sm" variant="ghost" className="h-8" disabled={pending} onClick={() => markSent(false)}>
                    Not sent
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" className="h-8" disabled={pending} onClick={() => markSent(true)}>
                    I sent it
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Your own Preview isn&apos;t counted. Their chats and calls also show in Messages.
              </p>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
