'use client'

import Link from 'next/link'
import { Brain, FolderOpen, Mail, MessageCircle, MessagesSquare } from 'lucide-react'
import { openMessages } from '@/components/messages/openMessages'
import type { LeadHistory as LeadHistoryData, LeadHistoryChat } from '@/lib/leads/leadHistoryTypes'

function day(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function money(cents: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100)
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`
  }
}

const ORDER_WORDS: Record<string, string> = {
  PAID: 'Paid',
  DEPOSIT_PAID: 'Deposit paid',
  PENDING: 'Started checkout',
  REFUNDED: 'Refunded',
  FAILED: 'Payment failed',
  CANCELED: 'Canceled',
}

const LAST_FROM: Record<LeadHistoryChat['lastFrom'], string> = { them: 'They', ai: 'AI', you: 'You' }

function ChatIcon({ kind }: { kind: LeadHistoryChat['kind'] }) {
  if (kind === 'email') return <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
  if (kind === 'whatsapp') return <MessageCircle className="h-3.5 w-3.5 shrink-0 text-green-400" aria-hidden />
  return <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" aria-hidden />
}

/**
 * The lead's history in one place: their chats (email, WhatsApp, your project pages), the projects
 * they joined or bought, and what Brain → Memory kept about them. Your assistants read the same.
 */
export function LeadHistory({ history }: { history: LeadHistoryData }) {
  const empty = !history.chats.length && !history.projects.length && !history.memories.length && !history.suggestedMemories

  return (
    <section className="mx-auto w-full max-w-5xl border border-border" aria-labelledby="lead-history-title">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <MessagesSquare className="h-4 w-4 text-muted-foreground" aria-hidden />
        <h2 id="lead-history-title" className="text-sm font-semibold">
          Their history
        </h2>
        <span className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
          {[
            history.chats.length ? `${history.chats.length} ${history.chats.length === 1 ? 'chat' : 'chats'}` : null,
            history.projects.length ? `${history.projects.length} ${history.projects.length === 1 ? 'project' : 'projects'}` : null,
            history.memories.length ? `${history.memories.length} ${history.memories.length === 1 ? 'note' : 'notes'}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </header>

      {empty ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">
          Nothing yet. Their emails, WhatsApp and project chats, what they join or buy, and the notes your Brain keeps about them show here.
        </p>
      ) : (
        <div className="grid gap-0 divide-y divide-border">
          {history.chats.length ? (
            <div className="flex flex-col gap-1 px-4 py-3">
              <h3 className="text-xs font-medium text-muted-foreground">Chats</h3>
              <ul className="flex flex-col">
                {history.chats.map((chat) => (
                  <li key={chat.conversationId}>
                    <button
                      type="button"
                      onClick={() => openMessages(chat.conversationId)}
                      className="flex w-full items-start gap-2 py-1.5 text-left transition-colors hover:bg-muted/30"
                    >
                      {/* Wrapped: the global Sakuga button rule hides a button's first direct svg. */}
                      <span className="mt-0.5 shrink-0">
                        <ChatIcon kind={chat.kind} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm font-medium">{chat.label}</span>
                          <span className="text-xs text-muted-foreground">
                            {chat.count} {chat.count === 1 ? 'message' : 'messages'}
                            {chat.at ? ` · ${day(chat.at)}` : ''}
                          </span>
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {LAST_FROM[chat.lastFrom]}: {chat.preview}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {history.projects.length ? (
            <div className="flex flex-col gap-1 px-4 py-3">
              <h3 className="text-xs font-medium text-muted-foreground">Projects</h3>
              <ul className="flex flex-col gap-1">
                {history.projects.map((project) => (
                  <li key={project.webinarId} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <Link href={`/projects?edit=${project.webinarId}`} className="truncate underline-offset-2 hover:underline">
                      {project.title}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      {[
                        project.stage,
                        project.order
                          ? `${ORDER_WORDS[project.order.status] ?? project.order.status}${
                              project.order.paidCents ? ` ${money(project.order.paidCents, project.order.currency)}` : ''
                            }`
                          : null,
                        project.joined ? day(project.joined) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {history.memories.length || history.suggestedMemories ? (
            <div className="flex flex-col gap-1 px-4 py-3">
              <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Brain className="h-3.5 w-3.5" aria-hidden />
                What your Brain remembers
              </h3>
              <ul className="flex flex-col gap-1.5">
                {history.memories.map((memory) => (
                  <li key={memory.id} className="text-sm">
                    <span className="font-medium">{memory.title}</span>
                    <span className="text-muted-foreground"> · {memory.text}</span>
                    {memory.source ? <span className="block text-[11px] text-muted-foreground/80">From {memory.source}</span> : null}
                  </li>
                ))}
              </ul>
              {history.suggestedMemories ? (
                <Link href="/ai-agents/brain?open=memory" className="self-start text-xs underline underline-offset-2">
                  {history.suggestedMemories} {history.suggestedMemories === 1 ? 'note waits' : 'notes wait'} for you in Brain → Memory
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
