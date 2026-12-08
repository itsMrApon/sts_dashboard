'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Loader2, MessageCircle } from 'lucide-react'
import { approveLeadResearch, skipLeadResearch } from '@/actions/whatsappLeads'
import { openMessages } from '@/components/messages/openMessages'
import { Button } from '@/components/ui/button'
import { guardAction } from '@/lib/clientActionErrors'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { LeadProfileData } from './leadProfileTypes'

const WHO: Record<'them' | 'ai' | 'creator', string> = { them: 'Them', ai: 'AI', creator: 'You' }

function when(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/**
 * A lead who messaged on WhatsApp: what the AI collected, the research waiting for approval, and
 * their chat (read-only here; answer from the phone or Messages).
 */
export function LeadWhatsApp({ lead }: { lead: LeadProfileData }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [acting, setActing] = useState<'approve' | 'skip' | null>(null)
  const chat = lead.whatsapp
  const waiting = lead.researchReview === 'WAITING'
  if (!chat && !waiting) return null

  const act = (approve: boolean) => {
    setActing(approve ? 'approve' : 'skip')
    startTransition(
      guardAction(async () => {
        const result = approve ? await approveLeadResearch(lead.id) : await skipLeadResearch(lead.id)
        setActing(null)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        if (approve) toast.success('Researched', { description: result.note ?? 'Your WhatsApp AI uses it the next time they write.' })
        router.refresh()
      }),
    )
  }

  const collected = [
    lead.company ? ['Company', lead.company] : null,
    !lead.emailIsSynthetic ? ['Email', lead.email] : null,
    lead.website ? ['Website', lead.website.replace(/^https?:\/\//, '')] : null,
    lead.phone ? ['WhatsApp', lead.phone] : null,
  ].filter((row): row is [string, string] => Boolean(row))

  return (
    <section className="border border-border" aria-labelledby="lead-whatsapp-title">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <MessageCircle className="h-4 w-4 text-green-400" aria-hidden />
        <h2 id="lead-whatsapp-title" className="text-sm font-semibold">
          WhatsApp
        </h2>
        {chat ? <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{chat.total} messages</span> : null}
        {chat ? (
          <Button size="sm" variant="outline" className="ml-auto h-8" onClick={() => openMessages(chat.conversationId)}>
            Open in Messages
          </Button>
        ) : null}
      </header>

      {collected.length ? (
        <dl className="grid gap-x-6 gap-y-1 border-b border-border px-4 py-3 text-sm sm:grid-cols-2">
          {collected.map(([label, value]) => (
            <div key={label} className="flex gap-2">
              <dt className="w-20 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 truncate">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {waiting ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-amber-500/5 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm">
            Research waits for you.
            <span className="block text-xs text-muted-foreground">Approve to look them up; your WhatsApp AI then knows who it is talking to.</span>
          </p>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(false)}>
            {acting === 'skip' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            Not now
          </Button>
          <Button size="sm" disabled={pending} onClick={() => act(true)}>
            {acting === 'approve' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
            {acting === 'approve' ? 'Researching…' : 'Approve research'}
          </Button>
        </div>
      ) : null}

      {chat ? (
        <ol className="flex max-h-96 flex-col gap-2 overflow-y-auto px-4 py-3">
          {chat.messages.map((message, index) => (
            <li key={index} className={cn('flex flex-col gap-0.5', message.from === 'them' ? 'items-start' : 'items-end')}>
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
                {WHO[message.from]} {when(message.at)}
              </span>
              <p
                className={cn(
                  'max-w-[85%] whitespace-pre-wrap border px-3 py-2 text-sm',
                  message.from === 'them' ? 'border-border bg-muted/40' : message.from === 'creator' ? 'border-violet-500/40 bg-violet-500/10' : 'border-green-500/30 bg-green-500/5',
                )}
              >
                {message.content}
              </p>
              {message.handoff ? <span className="text-[11px] text-amber-400">Handed to you: {message.handoff}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  )
}
