'use client'

import Link from 'next/link'
import { formatDistanceToNowStrict } from 'date-fns'
import { Archive, ArchiveRestore, Bot, BotOff, BrainCircuit, ChevronDown, CornerDownLeft, Loader2, SquarePen } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { guardAction } from '@/lib/clientActionErrors'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  ChatSidebar,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  PanelLeftIcon,
  PinIcon,
  Trash2Icon,
  type ChatThread,
} from '@/components/ui/chat-sidebar'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  composeDraftAction,
  composeLeadEmailAction,
  createAssistantChatAction,
  deleteThreadAction,
  saveAssistantTurnAction,
  setThreadStateAction,
  discardDraftAction,
  loadThreadAction,
  searchEmailLeadsAction,
  sendNewEmailAction,
  sendReplyAction,
  setAiPausedAction,
} from '@/actions/messages'
import type { InboxSource, InboxThread, ThreadDetail } from '@/lib/messages/inbox'
import type { PartnerAssistantInfo } from '@/actions/messages'
import { extractPartnerPrefixes, PARTNER_SLASH_COMMANDS, resolvePartnerServices } from '@/lib/partners/slashCommands'
import { normalizePartnerKind } from '@/lib/tenants/tenantServices'

const SOURCE_LABEL: Record<InboxSource, string> = {
  whatsapp: 'WhatsApp',
  website: 'Website chat',
  offer: 'Project chat',
  email: 'Email',
  instagram: 'Instagram',
  assistant: 'AI chat',
}

/** The proposal the partner assistant waits on before it changes anything in an app. */
type PartnerProposal = { id: string; summary: string; tools: { name: string; connectorKind: string; connectorLabel: string; description: string }[] }

const STATUS_LABEL: Record<string, string> = { NEW: 'new', ON_PROCESS: 'in progress', DONE: 'done' }
const WHO_LABEL = { them: '', ai: 'Chat AI', you: 'You', agent: 'Your agent', call: '' } as const
const DRAFT_BY: Record<string, string> = { you: 'your draft', ai: 'written by AI', agent: 'written by your agent', match: 'lead match' }

/** What "Write with AI" can write. The AI only writes; you send. */
const WRITE_KINDS = [
  { kind: 'reply', label: 'Reply', hint: 'answer their last message' },
  { kind: 'message', label: 'Message', hint: 'move the chat forward' },
  { kind: 'greeting', label: 'Greeting', hint: 'Eid, new year, a check-in' },
  { kind: 'offer', label: 'New offer', hint: 'one of your offers that fits' },
  { kind: 'deadline', label: 'Deadline', hint: 'an offer ending, a slot, a date' },
] as const

const LIST_REFRESH_MS = 15_000
const THREAD_REFRESH_MS = 5_000

type Filter = 'all' | 'waiting' | 'drafts' | 'archived' | InboxSource

const ago = (iso: string | null) => (iso ? formatDistanceToNowStrict(new Date(iso), { addSuffix: false }) : '')

/** Changes made here before the list reloads (pin, archive, rename, delete), so the list answers at once. */
type ThreadPatch = { pinned?: boolean; archived?: boolean; title?: string; deleted?: boolean }

/**
 * Messages, like a chat app: it opens on a new chat (nothing is saved until you send), with every
 * conversation in a chatcn sidebar beside it (a list you open on phones). Your own AI chats can be
 * renamed, pinned, archived and deleted from their ⋯ menu; customer conversations pin and archive
 * (an archived one comes back when they write again). The AI never sends to customers: "Write with
 * AI" and allowed lead matches leave a draft; you click Send.
 */
export function MessageInbox({
  threads,
  canEmail,
  onRefresh,
  initialOpenId = null,
  urlParam = 't',
  className,
  partnerAssistant = null,
}: {
  threads: InboxThread[]
  canEmail: boolean
  /** The business room and the apps connected in Integrations, for AI chats. */
  partnerAssistant?: PartnerAssistantInfo | null
  /** Kept for callers that open the panel on a new chat; the panel always opens on one now. */
  startNewChat?: boolean
  /** Reload the list (the Messages panel fetches it itself); defaults to refreshing the page. */
  onRefresh?: () => void
  initialOpenId?: string | null
  /** Query parameter that holds the open conversation, so a link can open it. */
  urlParam?: string
  className?: string
}) {
  const router = useRouter()
  const refresh = onRefresh ?? (() => router.refresh())
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  const [filter, setFilter] = useState<Filter>('all')
  const [openId, setOpenId] = useState<string | null>(initialOpenId)
  /** Phones show one thing at a time: the list, or the open chat (a new chat when none is open). */
  const [mobileList, setMobileList] = useState(false)
  const [thread, setThread] = useState<ThreadDetail | null>(null)
  const [, startLoading] = useTransition()
  const [composing, setComposing] = useState(false)
  const [patches, setPatches] = useState<Record<string, ThreadPatch>>({})
  /** The first message of a chat just created from the new-chat box, sent once it opens. */
  const [firstAsk, setFirstAsk] = useState<{ threadId: string; text: string } | null>(null)
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshRef.current()
    }, LIST_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const url = new URL(window.location.href)
    if (openId) url.searchParams.set(urlParam, openId)
    else url.searchParams.delete(urlParam)
    window.history.replaceState(window.history.state, '', url)
    setThread(null)
    if (!openId) return
    startLoading(
      guardAction(async () => {
        const res = await loadThreadAction({ id: openId })
        if (res.ok) setThread(res.data)
        else {
          toast.error(res.error)
          setOpenId(null)
        }
      }),
    )
  }, [openId, urlParam])

  // The open conversation stays fresh (quietly; a draft you are typing is kept by the composer).
  useEffect(() => {
    if (!openId) return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      loadThreadAction({ id: openId })
        .then((res) => {
          if (!res.ok) return
          setThread((current) =>
            current && current.id === res.data.id && current.messages.length === res.data.messages.length && current.aiPaused === res.data.aiPaused
              ? current
              : res.data,
          )
        })
        // A background check that the browser cut off (reload, sleep, network blip) just waits for
        // the next one; left uncaught it surfaced as "Failed to fetch".
        .catch(() => {})
    }, THREAD_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [openId])

  const listed = threads
    .filter((t) => !patches[t.id]?.deleted)
    .map((t) => {
      const patch = patches[t.id]
      return patch ? { ...t, ...patch } : t
    })
  const active = listed.filter((t) => !t.archived)
  const sources = useMemo(() => [...new Set(active.map((t) => t.source))], [active])
  const waiting = active.filter((t) => t.needsReply).length
  const drafts = active.filter((t) => t.hasDraft).length
  const archivedCount = listed.length - active.length
  const shown = (filter === 'archived' ? listed.filter((t) => t.archived) : active).filter((t) =>
    filter === 'all' || filter === 'archived'
      ? true
      : filter === 'waiting'
        ? t.needsReply
        : filter === 'drafts'
          ? t.hasDraft
          : t.source === filter,
  )
  const sidebarThreads: ChatThread[] = shown.map((t) => ({
    id: t.id,
    title: t.title,
    updatedAt: t.lastAt ?? 0,
    pinned: t.pinned,
    // Only your own AI chats rename; every thread deletes except Instagram (rebuilt from campaigns).
    renamable: t.mine,
    deletable: t.deletable,
    // Hand: they are waiting for you. Dot: a draft is ready to send.
    status: t.needsReply ? ('needs-input' as const) : t.hasDraft ? ('unread' as const) : ('idle' as const),
  }))
  const byId = new Map(listed.map((t) => [t.id, t]))

  function patch(id: string, next: ThreadPatch) {
    setPatches((current) => ({ ...current, [id]: { ...current[id], ...next } }))
  }

  /** Saves a pin / archive / rename, showing it at once and undoing it if the save fails. */
  function saveState(id: string, next: { pinned?: boolean; archived?: boolean; title?: string }, done?: string) {
    const before = patches[id]
    patch(id, next)
    startLoading(
      guardAction(async () => {
        const res = await setThreadStateAction({ id, ...next })
        if (!res.ok) {
          toast.error(res.error)
          setPatches((current) => ({ ...current, [id]: before ?? {} }))
          return
        }
        if (done) {
          toast.success(done, next.archived ? { action: { label: 'Undo', onClick: () => saveState(id, { archived: false }) } } : undefined)
        }
        refresh()
      }),
    )
  }

  function archive(id: string, archived: boolean) {
    if (archived && openId === id) setOpenId(null)
    saveState(id, { archived }, archived ? 'Archived' : 'Back in your list')
  }

  function remove(id: string) {
    patch(id, { deleted: true })
    if (openId === id) setOpenId(null)
    startLoading(
      guardAction(async () => {
        const res = await deleteThreadAction({ id })
        if (!res.ok) {
          toast.error(res.error)
          patch(id, { deleted: false })
          return
        }
        refresh()
      }),
    )
  }

  function openThread(id: string) {
    setOpenId(id)
    setMobileList(false)
  }

  function openNewChat() {
    setOpenId(null)
    setMobileList(false)
  }

  /** The first message of a new chat: the chat is made now, then the message goes in as it opens. */
  function startChat(text: string) {
    if (starting) return
    setStarting(true)
    startLoading(
      guardAction(async () => {
        try {
          const res = await createAssistantChatAction()
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          setFilter('all')
          setFirstAsk({ threadId: res.data.threadId, text })
          openThread(res.data.threadId)
        } finally {
          setStarting(false)
        }
      }),
    )
  }

  const activeId = thread?.id && shown.some((t) => t.id === thread.id) ? thread.id : openId
  const filters: Filter[] = ['all', 'waiting', 'drafts', ...sources, ...(archivedCount || filter === 'archived' ? (['archived'] as Filter[]) : [])]

  return (
    // data-sakuga="off": the chatcn sidebar puts icons first in its buttons, which the app's
    // "no leading icon" rule would otherwise hide.
    <div
      data-sakuga="off"
      className={cn('flex min-h-[560px] overflow-hidden', className ?? 'h-[calc(100dvh-15rem)] rounded-xl border border-border')}
    >
      <div className={cn('min-h-0', mobileList ? 'flex w-full md:w-auto' : 'hidden md:flex')}>
        <ChatSidebar
          threads={sidebarThreads}
          activeId={activeId}
          onSelect={openThread}
          onNewChat={openNewChat}
          onRename={(id, title) => saveState(id, { title })}
          onPinChange={(id, pinned) => saveState(id, { pinned })}
          onDelete={remove}
          renderMenuItems={(row) => {
            const archived = byId.get(row.id)?.archived ?? false
            return <MenuItem onClick={() => archive(row.id, !archived)}>{archived ? 'Unarchive' : 'Archive'}</MenuItem>
          }}
          brand="Conversations"
          searchPlaceholder="Search conversations…"
          hotkeys={false}
          defaultWidth={280}
          maxWidth={360}
          // On phones the list is the whole screen (its own width is inline, hence the !), with no
          // collapse button (there is nothing beside it to make room for).
          className="pt-(--panel-row) max-md:!w-full max-md:border-e-0 max-md:[&_button[aria-label='Close_sidebar']]:hidden"
          header={
            <div className="flex flex-wrap gap-1 pt-1" role="tablist" aria-label="Filter conversations">
              {filters.map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    'h-6 rounded-full px-2 text-[11px] transition-colors',
                    filter === f ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:bg-muted',
                  )}
                >
                  {f === 'all'
                    ? 'All'
                    : f === 'waiting'
                      ? `Waiting${waiting ? ` ${waiting}` : ''}`
                      : f === 'drafts'
                        ? `Drafts${drafts ? ` ${drafts}` : ''}`
                        : f === 'archived'
                          ? `Archived${archivedCount ? ` ${archivedCount}` : ''}`
                          : SOURCE_LABEL[f]}
                </button>
              ))}
            </div>
          }
        />
      </div>

      <section className={cn('min-w-0 flex-1 flex-col pt-(--panel-row)', mobileList ? 'hidden md:flex' : 'flex')}>
        {!openId ? (
          <NewChatView
            partner={partnerAssistant}
            canEmail={canEmail}
            starting={starting}
            waiting={waiting}
            onStart={startChat}
            onEmail={() => setComposing(true)}
            onShowList={() => setMobileList(true)}
          />
        ) : !thread ? (
          <div className="text-muted-foreground flex flex-1 items-center justify-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </div>
        ) : (
          <ThreadView
            key={thread.id}
            thread={thread}
            partner={partnerAssistant}
            firstAsk={firstAsk?.threadId === thread.id ? firstAsk.text : undefined}
            onFirstAskSent={() => setFirstAsk(null)}
            onBack={() => {
              setOpenId(null)
              setMobileList(true)
            }}
            onNewChat={openNewChat}
            pinned={byId.get(thread.id)?.pinned ?? thread.pinned}
            archived={byId.get(thread.id)?.archived ?? thread.archived}
            onPin={(pinned) => saveState(thread.id, { pinned }, pinned ? 'Pinned' : 'Unpinned')}
            onArchive={(next) => archive(thread.id, next)}
            onDelete={() => remove(thread.id)}
            onChange={(next) => {
              setThread(next)
              refresh()
            }}
          />
        )}
      </section>

      <NewEmailDialog
        open={composing}
        canEmail={canEmail}
        onClose={() => setComposing(false)}
        onOpenThread={(threadId) => {
          setComposing(false)
          refresh()
          openThread(threadId)
        }}
      />
    </div>
  )
}

/** Phones: opens the conversation list, the same sidebar icon chatcn uses; a dot when someone is waiting. */
function ShowListButton({ onClick, waiting = 0 }: { onClick: () => void; waiting?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={waiting ? `Conversations, ${waiting} waiting` : 'Conversations'}
      title="Conversations"
      className="text-muted-foreground hover:text-foreground hover:bg-muted relative grid size-9 shrink-0 place-items-center rounded-md md:hidden"
    >
      <PanelLeftIcon className="size-4" />
      {waiting ? <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-emerald-500" /> : null}
    </button>
  )
}

/** The slash-command app list, shared by the new-chat box and an open AI chat. */
function AppMenu({
  commands,
  connectedKinds,
  emptyText,
  onPick,
}: {
  commands: typeof PARTNER_SLASH_COMMANDS
  connectedKinds: Set<string>
  emptyText?: string | null
  onPick: (prefix: string) => void
}) {
  return (
    <div role="listbox" aria-label="Apps" className="border-border bg-popover absolute right-0 bottom-full z-30 mb-2 w-72 rounded-xl border p-1 shadow-lg">
      {commands.map((c) => {
        // Green: connected in Integrations → Partner apps, so the command can run.
        const on = connectedKinds.has(c.serviceKind)
        return (
          <button
            key={c.id}
            type="button"
            role="option"
            aria-selected={false}
            onClick={() => onPick(c.prefix)}
            className="hover:bg-muted flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left"
          >
            <span aria-hidden className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', on ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
            <span className="min-w-0">
              <span className="block font-mono text-xs">{c.prefix}</span>
              <span className="text-muted-foreground block text-xs">
                {c.description}
                {on ? '' : ' · connect it in Integrations'}
              </span>
            </span>
          </button>
        )
      })}
      {emptyText ? <p className="text-muted-foreground px-2.5 py-2 text-xs">{emptyText}</p> : null}
    </div>
  )
}

function connectedKindsOf(partner: PartnerAssistantInfo | null) {
  return new Set(
    (partner?.connectedPartners ?? []).map((p) => {
      const kind = normalizePartnerKind(p.kind)
      return kind.startsWith('custom') ? 'custom' : kind
    }),
  )
}

/**
 * What the panel opens on, like claude.ai/new: one box to ask your connected apps. Nothing is saved
 * until you send; the first message makes the chat and files it in the list under its own title.
 */
function NewChatView({
  partner,
  canEmail,
  starting,
  waiting,
  onStart,
  onEmail,
  onShowList,
}: {
  partner: PartnerAssistantInfo | null
  canEmail: boolean
  starting: boolean
  waiting: number
  onStart: (text: string) => void
  onEmail: () => void
  onShowList: () => void
}) {
  const [text, setText] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const connectedKinds = connectedKindsOf(partner)
  const appCommands = PARTNER_SLASH_COMMANDS.filter((c) => c.showInBar)
  const slashOnly = /^\/\S*$/.test(text)
  const slashMatches = slashOnly ? appCommands.filter((c) => c.prefix.startsWith(text.toLowerCase())) : []
  const appMenu = pickerOpen || slashOnly
  const connected = appCommands.filter((c) => connectedKinds.has(c.serviceKind))
  // One suggestion per connected app (its first command), then the apps to connect.
  const suggestions = [...new Map(connected.map((c) => [c.serviceKind, c])).values()].slice(0, 3)

  useEffect(() => {
    if (!pickerOpen) return
    const close = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest('[data-app-picker]')) setPickerOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [pickerOpen])

  function pickApp(prefix: string) {
    setText((current) => `${prefix} ${current.replace(/^\/\S*\s*/, '')}`)
    setPickerOpen(false)
  }

  function send() {
    const ask = text.trim()
    if (!ask || starting || !partner) return
    onStart(ask)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Phones: the list is one tap away, top left (the panel's X is top right). */}
      <div className="flex h-12 shrink-0 items-center pr-(--panel-x-space) pl-2 md:hidden">
        <ShowListButton onClick={onShowList} waiting={waiting} />
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4">
        <div className="w-full max-w-xl space-y-5">
          <h2 className="text-center text-2xl font-semibold tracking-tight">What should we work on?</h2>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            <div className="border-border bg-background focus-within:border-foreground/30 flex items-end gap-1 rounded-2xl border py-1.5 pr-1.5 pl-3 transition-colors">
              <textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && appMenu) {
                    e.preventDefault()
                    setPickerOpen(false)
                    if (slashOnly) setText('')
                    return
                  }
                  if (appMenu && e.key === 'Enter' && !e.shiftKey && slashMatches[0]) {
                    e.preventDefault()
                    pickApp(slashMatches[0].prefix)
                    return
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
                placeholder={partner ? 'Ask your apps, or type / to pick one' : 'Set up your business first to start a chat'}
                disabled={!partner}
                aria-label="New chat"
                rows={2}
                className="placeholder:text-muted-foreground block max-h-48 min-h-14 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base outline-none [field-sizing:content] md:text-sm"
              />
              <div data-app-picker className="relative flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label="Pick an app"
                  title="Pick an app (or type /)"
                  aria-expanded={appMenu}
                  disabled={!partner}
                  onClick={() => setPickerOpen((open) => !open)}
                  className={cn(
                    'text-muted-foreground hover:text-foreground hover:border-border grid size-8 place-items-center rounded-lg border border-transparent transition-colors disabled:opacity-50',
                    appMenu && 'border-border text-foreground',
                  )}
                >
                  <BrainCircuit className="size-4" />
                </button>
                {text.trim() || starting ? (
                  <button
                    type="submit"
                    aria-label="Send"
                    disabled={starting || !text.trim() || !partner}
                    className="text-foreground hover:border-border grid size-8 place-items-center rounded-lg border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {starting ? <Loader2 className="size-4 animate-spin" /> : <CornerDownLeft className="size-4" strokeWidth={2.25} />}
                  </button>
                ) : null}
                {appMenu && partner ? (
                  <AppMenu
                    commands={slashOnly ? slashMatches : appCommands}
                    connectedKinds={connectedKinds}
                    emptyText={slashOnly && slashMatches.length === 0 ? `No app starts with ${text.trim()}` : null}
                    onPick={pickApp}
                  />
                ) : null}
              </div>
            </div>
          </form>

          <div className="flex flex-wrap justify-center gap-2">
            {suggestions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setText(`${c.prefix} `)}
                className="bg-muted/60 hover:bg-muted rounded-full px-3 py-1.5 text-xs transition-colors"
              >
                {c.prefix} · {c.description}
              </button>
            ))}
            <button
              type="button"
              onClick={onEmail}
              title={canEmail ? 'Write an email from your own mailbox' : 'Connect your email in Integrations first'}
              className="bg-muted/60 hover:bg-muted rounded-full px-3 py-1.5 text-xs transition-colors"
            >
              New email
            </button>
            {suggestions.length === 0 && partner ? (
              <Link href="/integrations" className="bg-muted/60 hover:bg-muted rounded-full px-3 py-1.5 text-xs transition-colors">
                Connect an app
              </Link>
            ) : null}
          </div>

          {!partner ? (
            <p className="text-muted-foreground text-center text-sm">
              Chats run in your business room.{' '}
              <Link href="/services" className="text-foreground underline underline-offset-2">
                Set up your business
              </Link>{' '}
              first.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function ThreadView({
  thread,
  partner,
  firstAsk,
  onFirstAskSent,
  onBack,
  onNewChat,
  pinned,
  archived,
  onPin,
  onArchive,
  onDelete,
  onChange,
}: {
  thread: ThreadDetail
  partner: PartnerAssistantInfo | null
  /** A chat just started from the new-chat box: send this as its first message. */
  firstAsk?: string
  onFirstAskSent?: () => void
  onBack: () => void
  onNewChat: () => void
  pinned: boolean
  archived: boolean
  onPin: (pinned: boolean) => void
  onArchive: (archived: boolean) => void
  onDelete: () => void
  onChange: (next: ThreadDetail) => void
}) {
  const [text, setText] = useState(thread.draft?.body ?? '')
  const [subject, setSubject] = useState(thread.draft?.subject ?? thread.replySubject ?? '')
  const [writing, setWriting] = useState(false)
  const [note, setNote] = useState('')
  const [pending, startTransition] = useTransition()
  const end = useRef<HTMLDivElement>(null)
  const aiChannel = thread.source === 'whatsapp' || thread.source === 'website' || thread.source === 'offer'
  const isEmail = thread.source === 'email'
  // A partner chat: the creator asks, the partner assistant answers from the connected apps.
  const isPartner = thread.source === 'assistant'
  const partnerKinds = connectedKindsOf(partner)
  // The app list: opened from the AI button, or by typing / at the start (like Claude Code's / menu).
  const [pickerOpen, setPickerOpen] = useState(false)
  const appCommands = PARTNER_SLASH_COMMANDS.filter((c) => c.showInBar)
  const slashOnly = isPartner && /^\/\S*$/.test(text)
  const slashMatches = slashOnly ? appCommands.filter((c) => c.prefix.startsWith(text.toLowerCase())) : []
  const appMenu = isPartner && (pickerOpen || slashOnly)
  useEffect(() => {
    if (!pickerOpen) return
    const close = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest('[data-app-picker]')) setPickerOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [pickerOpen])
  function pickApp(prefix: string) {
    setText((current) => `${prefix} ${current.replace(/^\/\S*\s*/, '')}`)
    setPickerOpen(false)
  }
  const [asking, setAsking] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [proposal, setProposal] = useState<PartnerProposal | null>(null)

  // A new draft (AI, agent, lead match) replaces what is in the box.
  const draftStamp = thread.draft?.updatedAt ?? null
  useEffect(() => {
    if (!thread.draft) return
    setText(thread.draft.body)
    if (thread.draft.subject) setSubject(thread.draft.subject)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a different draft arrives
  }, [draftStamp])

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [thread.messages.length, asking])

  /** Asks the partner assistant (same API as the old Integrations chat) and saves the turn here. */
  async function askPartner(body: Record<string, unknown>, ask?: string) {
    if (!partner) {
      toast.error('Create your business room in Services first.')
      return
    }
    const history = thread.messages
      .filter((m) => m.who === 'you' || m.who === 'ai')
      .map((m) => ({ role: m.who === 'you' ? ('user' as const) : ('assistant' as const), content: m.text }))
    // The app this turn is for: the /command in it, or else the last one used in this chat.
    const fromText = (value: string) =>
      resolvePartnerServices({ prefixes: extractPartnerPrefixes(value), connectedPartners: partner.connectedPartners })
    const earlier = [...thread.messages].reverse().filter((m) => m.who === 'you').map((m) => fromText(m.text)).find((s) => s.length > 0)
    const services = (ask ? fromText(ask) : []).length ? fromText(ask!) : (earlier ?? [])
    let reply = ''
    let next: PartnerProposal | null = null
    try {
      const res = await fetch('/api/tenants/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: partner.tenantId, services, sessionId: thread.id, history, ...body }),
      })
      const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string; pendingProposal?: PartnerProposal | null }
      reply = res.ok ? data.reply || 'Done.' : data.error || 'The assistant could not answer. Try again.'
      next = res.ok ? (data.pendingProposal ?? null) : null
    } catch {
      reply = 'Could not reach the assistant. Check your connection and try again.'
    }
    const saved = await saveAssistantTurnAction({ id: thread.id, ask, reply })
    if (!saved.ok) toast.error(saved.error)
    else onChange(saved.data)
    setProposal(next)
  }

  function sendToPartner(value = text) {
    const ask = value.trim()
    if (!ask || asking) return
    if (value === text) setText('')
    setAsking(ask)
    setProposal(null)
    startTransition(
      guardAction(async () => {
        try {
          await askPartner({ message: ask }, ask)
        } finally {
          setAsking(null)
        }
      }),
    )
  }

  // A chat started from the new-chat box: its first message goes in as soon as it opens.
  const sentFirst = useRef(false)
  useEffect(() => {
    if (!firstAsk || sentFirst.current || !isPartner) return
    sentFirst.current = true
    sendToPartner(firstAsk)
    onFirstAskSent?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the chat opens
  }, [])

  function resolveProposal(action: 'confirm' | 'cancel') {
    if (!proposal) return
    const id = proposal.id
    startTransition(
      guardAction(async () => {
        await askPartner(action === 'confirm' ? { confirmProposalId: id } : { cancelProposalId: id })
      }),
    )
  }

  function send() {
    if (isPartner) return sendToPartner()
    if (!text.trim()) return
    startTransition(
      guardAction(async () => {
        const res = await sendReplyAction({ id: thread.id, text, subject: isEmail ? subject : undefined })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        setText('')
        onChange(res.data)
      }),
    )
  }

  function write(kind: string) {
    startTransition(
      guardAction(async () => {
        const res = await composeDraftAction({ id: thread.id, kind, note: note || undefined })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        setWriting(false)
        setNote('')
        onChange(res.data)
        toast.success('Draft ready', { description: 'Read it, change anything, then Send.' })
      }),
    )
  }

  function discard() {
    startTransition(
      guardAction(async () => {
        const res = await discardDraftAction({ id: thread.id })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        setText('')
        onChange({ ...thread, draft: null, hasDraft: false })
      }),
    )
  }

  function toggleAi() {
    startTransition(
      guardAction(async () => {
        const res = await setAiPausedAction({ id: thread.id, paused: !thread.aiPaused })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        onChange({ ...thread, aiPaused: !thread.aiPaused })
      }),
    )
  }

  return (
    <>
      {/* One row with the panel's X (pr leaves room for it): list, title, then the actions. */}
      <header className="border-border flex h-12 shrink-0 items-center gap-1 border-b pr-(--panel-x-space) pl-2 md:pl-4">
        <ShowListButton onClick={onBack} />
        {/* The title, then its ⌄ menu right after it (like a chat app's title menu); the rest of the row is free. */}
        <div className="flex min-w-0 flex-1 items-center">
          <p className="min-w-0 truncate px-1 text-sm" title={[thread.title, SOURCE_LABEL[thread.source], thread.context].filter(Boolean).join(' · ')}>
            <span className="font-medium">{thread.title}</span>
            <span className="text-muted-foreground">
              {' · '}
              {SOURCE_LABEL[thread.source]}
              {thread.context ? ` · ${thread.context}` : ''}
            </span>
            {thread.lead ? (
              <span className="text-muted-foreground">
                {' · '}
                <Link href={`/lead/${thread.lead.id}`} className="hover:text-foreground underline-offset-2 hover:underline">
                  Lead ({STATUS_LABEL[thread.lead.status] ?? thread.lead.status})
                </Link>
              </span>
            ) : null}
          </p>
          <Menu>
            <MenuTrigger
              aria-label="Conversation actions"
              title="More"
              className="text-muted-foreground hover:text-foreground hover:bg-muted data-[popup-open]:bg-muted data-[popup-open]:text-foreground grid size-7 shrink-0 place-items-center rounded-md outline-none"
            >
              <ChevronDown className="size-4" />
            </MenuTrigger>
            <MenuContent align="start" className="w-48">
              <MenuItem onClick={() => onPin(!pinned)}>
                <PinIcon />
                {pinned ? 'Unpin' : 'Pin'}
              </MenuItem>
              <MenuItem onClick={() => onArchive(!archived)}>
                {archived ? <ArchiveRestore /> : <Archive />}
                {archived ? 'Unarchive' : 'Archive'}
              </MenuItem>
              {thread.deletable ? (
                <>
                  <MenuSeparator />
                  <MenuItem
                    onClick={() => setConfirmDelete(true)}
                    className="text-(color:--chatcn-red) [&>svg]:text-(color:--chatcn-red) data-[highlighted]:[&>svg]:text-(color:--chatcn-red)"
                  >
                    <Trash2Icon />
                    Delete
                  </MenuItem>
                </>
              ) : null}
            </MenuContent>
          </Menu>
        </div>
        {/* A new chat only makes sense from an AI chat; customer threads are answered, not restarted. */}
        {isPartner ? (
          <button
            type="button"
            onClick={onNewChat}
            aria-label="New chat"
            title="New chat"
            className="text-muted-foreground hover:text-foreground hover:bg-muted grid size-9 place-items-center rounded-md"
          >
            <SquarePen className="size-4" />
          </button>
        ) : null}
        {aiChannel ? (
          // The icon shows who answers now: the robot while Chat AI does, crossed out while you do.
          <button
            type="button"
            disabled={pending}
            onClick={toggleAi}
            aria-label={thread.aiPaused ? 'Hand back to Chat AI' : 'Take over from Chat AI'}
            aria-pressed={thread.aiPaused}
            title={
              thread.aiPaused
                ? 'You are answering. Tap to hand the chat back to Chat AI.'
                : 'Chat AI is answering. Tap to take over and answer yourself.'
            }
            // Black and white like the other header icons; the icon itself (crossed out or not) shows the state.
            className="text-foreground hover:bg-muted grid size-9 place-items-center rounded-md transition-colors disabled:opacity-50"
          >
            {thread.aiPaused ? <BotOff className="size-4" /> : <Bot className="size-4" />}
          </button>
        ) : null}
      </header>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              {isPartner
                ? 'The chat and its answers are removed for good.'
                : `Its history is removed from STS for good. Nothing is unsent, and if ${thread.title} writes again, a new conversation starts.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4', isPartner ? 'space-y-5' : 'space-y-3')}>
        {thread.messages.length === 0 && !asking ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {isPartner
              ? 'Ask the apps you connected in Integrations. Start with /n8n, /medusa, /erpnext…'
              : 'No messages yet. Your draft below is the first one.'}
          </p>
        ) : null}
        {thread.messages.map((m) =>
          m.who === 'call' ? (
            <CallCard key={m.id} message={m} />
          ) : isPartner ? (
            // Partner chat, like Claude Code: your ask full width on a soft background (no border), the answer as plain text.
            m.who === 'you' ? (
              <div key={m.id} className="bg-muted/60 w-full rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap">
                {m.text}
              </div>
            ) : (
              <PartnerAnswer key={m.id} text={m.text} />
            )
          ) : (
            // People (the customer and you) get a bubble; what an AI wrote is plain text, like the AI chat.
            <div
              key={m.id}
              className={cn('flex flex-col', m.who === 'them' ? 'items-start' : m.who === 'you' ? 'items-end' : 'items-stretch')}
            >
              <div
                className={cn(
                  'text-sm whitespace-pre-wrap',
                  m.who === 'them'
                    ? 'bg-muted max-w-[80%] rounded-2xl rounded-bl-md px-3.5 py-2'
                    : m.who === 'you'
                      ? 'bg-primary/10 max-w-[80%] rounded-2xl rounded-br-md px-3.5 py-2'
                      : 'leading-relaxed',
                )}
              >
                {m.subject ? <p className="mb-1 font-medium">{m.subject}</p> : null}
                {m.text}
              </div>
              <span className={cn('text-muted-foreground mt-0.5 text-[11px]', m.who === 'ai' || m.who === 'agent' ? '' : 'px-1')}>
                {[WHO_LABEL[m.who], ago(m.at)].filter(Boolean).join(' · ')}
              </span>
            </div>
          ),
        )}
        {asking ? (
          <>
            <div className="bg-muted/60 w-full rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap">{asking}</div>
            <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
              <span aria-hidden className="animate-pulse text-[#d97757]">✻</span> Working…
            </p>
          </>
        ) : null}
        <div ref={end} />
      </div>

      <footer className="space-y-2 px-3 pt-1 pb-3">
        {thread.draft ? (
          <div className="flex items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-xs">
            <span className="min-w-0 flex-1">
              <span className="font-medium">Draft, {DRAFT_BY[thread.draft.source] ?? 'ready'}.</span> Nothing is sent until you click Send.
              {thread.draft.note ? <span className="text-muted-foreground block">{thread.draft.note}</span> : null}
            </span>
            <button type="button" onClick={discard} disabled={pending} className="text-muted-foreground hover:text-foreground shrink-0 underline-offset-2 hover:underline">
              Discard
            </button>
          </div>
        ) : null}
        {proposal ? (
          <div className="space-y-2 rounded-md bg-amber-500/10 px-3 py-2 text-xs">
            <p className="font-medium">Confirm before it runs</p>
            <ul className="text-muted-foreground space-y-0.5">
              {proposal.tools.map((tool) => (
                <li key={`${tool.name}-${tool.connectorKind}`}>
                  <span className="text-foreground font-medium">{tool.connectorLabel}</span>: {tool.description}
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button size="sm" disabled={pending} onClick={() => resolveProposal('confirm')}>
                Confirm & run
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => resolveProposal('cancel')}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
        {/* Only when it explains why you can't reply (the 24-hour window, a channel to connect). */}
        {thread.replyNote && !isPartner && !thread.canReply ? <p className="text-muted-foreground text-xs">{thread.replyNote}</p> : null}

        {writing ? (
          <div className="space-y-2 rounded-md border border-border p-2.5">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything it should say? (optional: “Eid offer 20% till Friday”)"
              aria-label="Note for the AI"
              className="h-8 text-xs"
            />
            <div className="flex flex-wrap gap-1.5">
              {WRITE_KINDS.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  disabled={pending}
                  onClick={() => write(k.kind)}
                  title={k.hint}
                  className="border-border hover:bg-muted rounded-full border px-2.5 py-1 text-xs disabled:opacity-50"
                >
                  {k.label}
                </button>
              ))}
              <button type="button" onClick={() => setWriting(false)} className="text-muted-foreground ml-auto text-xs">
                Cancel
              </button>
            </div>
            {pending ? (
              <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <Loader2 className="size-3 animate-spin" /> Writing…
              </p>
            ) : null}
          </div>
        ) : null}

        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          {isEmail ? <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" /> : null}
          {/*
            The message box, like Claude Code: one line to start. Beside it the AI button (the app list in
            a partner chat, Write with AI elsewhere) and, only once there is text, the ↵ send button.
          */}
          <div className="border-border bg-background focus-within:border-foreground/30 flex items-end gap-1 rounded-2xl border py-1.5 pr-1.5 pl-3 transition-colors">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && appMenu) {
                  e.preventDefault()
                  setPickerOpen(false)
                  if (slashOnly) setText('')
                  return
                }
                if (appMenu && e.key === 'Enter' && !e.shiftKey && slashMatches[0]) {
                  e.preventDefault()
                  pickApp(slashMatches[0].prefix)
                  return
                }
                const sends = isEmail ? e.key === 'Enter' && (e.metaKey || e.ctrlKey) : e.key === 'Enter' && !e.shiftKey
                if (sends) {
                  e.preventDefault()
                  if (thread.canReply && !pending) send()
                }
              }}
              placeholder={
                isPartner
                  ? 'Ask your apps, or type / to pick one'
                  : isEmail
                    ? 'Write your email… (Cmd/Ctrl + Enter to send)'
                    : 'Write a message…'
              }
              aria-label="Message"
              rows={1}
              className="placeholder:text-muted-foreground block max-h-48 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base outline-none [field-sizing:content] md:text-sm"
            />
            <div data-app-picker className="relative flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label={isPartner ? 'Pick an app' : 'Write with AI'}
                title={isPartner ? 'Pick an app (or type /)' : 'Write with AI'}
                aria-expanded={isPartner ? appMenu : writing}
                disabled={pending && !isPartner}
                onClick={() => (isPartner ? setPickerOpen((open) => !open) : setWriting((open) => !open))}
                className={cn(
                  'text-muted-foreground hover:text-foreground hover:border-border grid size-8 place-items-center rounded-lg border border-transparent transition-colors disabled:opacity-50',
                  (isPartner ? appMenu : writing) && 'border-border text-foreground',
                )}
              >
                <BrainCircuit className="size-4" />
              </button>
              {text.trim() || pending ? (
                <button
                  type="submit"
                  aria-label="Send"
                  disabled={pending || !text.trim() || !thread.canReply}
                  className="text-foreground hover:border-border grid size-8 place-items-center rounded-lg border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <CornerDownLeft className="size-4" strokeWidth={2.25} />}
                </button>
              ) : null}

              {isPartner && appMenu ? (
                <AppMenu
                  commands={slashOnly ? slashMatches : appCommands}
                  connectedKinds={partnerKinds}
                  emptyText={slashOnly && slashMatches.length === 0 ? `No app starts with ${text.trim()}` : null}
                  onPick={pickApp}
                />
              ) : null}
            </div>
          </div>
        </form>
      </footer>
    </>
  )
}

/** The partner assistant's answer, like Claude Code: plain text with markdown, no bubble. */
function PartnerAnswer({ text }: { text: string }) {
  return (
    <div className="text-sm leading-relaxed break-words [&_a]:underline [&_a]:underline-offset-2 [&_code]:bg-muted [&_code]:rounded [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em] [&_h1]:mt-3 [&_h1]:mb-1.5 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:font-medium [&_li]:my-0.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_pre]:bg-muted [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:font-semibold [&_table]:my-2 [&_table]:w-full [&_table]:text-xs [&_td]:border-border [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border-border [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  )
}

/** A voice call with the AI, in the middle of the thread: summary, length, and the transcript on demand. */
function CallCard({ message }: { message: ThreadDetail['messages'][number] }) {
  const call = message.call
  const minutes = call?.durationSec ? `${Math.max(1, Math.round(call.durationSec / 60))} min` : null
  return (
    <div className="bg-muted/60 mx-auto w-full max-w-md rounded-xl px-3.5 py-2.5 text-sm">
      <p className="text-muted-foreground text-[11px]">{['Voice call with the AI', minutes, call?.outcome, ago(message.at)].filter(Boolean).join(' · ')}</p>
      <p className="mt-1">{message.text}</p>
      {call?.lines.length ? (
        <details className="mt-1.5">
          <summary className="text-muted-foreground hover:text-foreground cursor-pointer text-xs">Transcript</summary>
          <div className="mt-2 space-y-1 text-xs">
            {call.lines.map((line, i) => (
              <p key={i}>
                <span className="text-muted-foreground">{line.role === 'user' ? 'Them' : 'AI'}:</span> {line.text}
              </p>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  )
}

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type EmailLead = { id: string; name: string; email: string; status: string }

/**
 * New email, like any mail app: To, Subject, Message, Send. To takes any address; typing also
 * suggests your leads (name, company or address), and picking one lets the AI write the draft.
 */
function NewEmailDialog({
  open,
  canEmail,
  onClose,
  onOpenThread,
}: {
  open: boolean
  canEmail: boolean
  onClose: () => void
  onOpenThread: (threadId: string) => void
}) {
  const [to, setTo] = useState('')
  const [suggestions, setSuggestions] = useState<EmailLead[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [lead, setLead] = useState<EmailLead | null>(null)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (!open || !canEmail) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      searchEmailLeadsAction({ search: to.trim() })
        .then((res) => {
          if (!cancelled && res.ok) setSuggestions(res.data)
        })
        // A search cut off (closing the dialog, a reload) is fine: the next keystroke searches again.
        .catch(() => {})
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, canEmail, to])

  const address = to.trim()
  const validAddress = EMAIL_ADDRESS.test(address)
  // Typing a lead's address by hand counts as picking them.
  const matched = lead && lead.email.toLowerCase() === address.toLowerCase() ? lead : suggestions.find((l) => l.email.toLowerCase() === address.toLowerCase()) ?? null
  const shownSuggestions = showSuggestions && !matched ? suggestions.slice(0, 5) : []

  function reset() {
    setTo('')
    setLead(null)
    setSubject('')
    setBody('')
    setShowSuggestions(false)
  }

  function pick(next: EmailLead) {
    setLead(next)
    setTo(next.email)
    setShowSuggestions(false)
  }

  function aiWrite(kind: string) {
    if (!matched) return
    startTransition(
      guardAction(async () => {
        const res = await composeLeadEmailAction({ leadId: matched.id, kind })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        toast.success('Draft ready', { description: 'Read it, change anything, then Send.' })
        reset()
        onOpenThread(res.data.threadId)
      }),
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          reset()
          onClose()
        }
      }}
    >
      <DialogContent className="gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New email</DialogTitle>
          <DialogDescription>
            {canEmail
              ? 'Goes out from the mailbox you connected in Integrations → Email. The reply shows up here in Messages.'
              : 'Emails go out from your own address, so connect your mailbox first.'}
          </DialogDescription>
        </DialogHeader>

        {!canEmail ? (
          <DialogFooter>
            <Button asChild>
              <Link href="/integrations/email">Connect email</Link>
            </Button>
          </DialogFooter>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              startTransition(
                guardAction(async () => {
                  const res = await sendNewEmailAction({ to: address, subject, text: body })
                  if (!res.ok) {
                    toast.error(res.error)
                    return
                  }
                  toast.success(`Sent to ${matched?.name ?? address}`)
                  reset()
                  onOpenThread(res.data.threadId)
                }),
              )
            }}
          >
            <div className="relative">
              <div className="border-border focus-within:ring-ring/50 flex items-center gap-2 rounded-md border px-3 focus-within:ring-[3px]">
                <label htmlFor="new-email-to" className="text-muted-foreground text-sm">
                  To
                </label>
                <input
                  id="new-email-to"
                  autoFocus
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value)
                    setShowSuggestions(true)
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && shownSuggestions.length) {
                      e.preventDefault()
                      setShowSuggestions(false)
                    }
                  }}
                  placeholder="name@company.com, or a lead's name"
                  className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"
                />
                {matched ? <span className="text-muted-foreground shrink-0 truncate text-xs">{matched.name}</span> : null}
              </div>
              {shownSuggestions.length ? (
                <ul className="border-border bg-popover absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md border shadow-md" role="listbox" aria-label="Your leads">
                  {shownSuggestions.map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        // mousedown, before the field's blur hides the list.
                        onMouseDown={(e) => {
                          e.preventDefault()
                          pick(l)
                        }}
                        className="hover:bg-muted flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm"
                      >
                        <span className="truncate font-medium">{l.name}</span>
                        <span className="text-muted-foreground truncate text-xs">{l.email}</span>
                        <span className="text-muted-foreground ml-auto shrink-0 text-[11px]">{STATUS_LABEL[l.status] ?? l.status}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {matched ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted-foreground">Let the AI write it:</span>
                {(['email', 'offer', 'greeting'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={pending}
                    onClick={() => aiWrite(kind)}
                    className="bg-muted/60 hover:bg-muted rounded-full px-2.5 py-1 disabled:opacity-50"
                  >
                    {kind === 'email' ? 'First email' : kind === 'offer' ? 'An offer that fits' : 'Greeting'}
                  </button>
                ))}
                {pending ? <Loader2 className="size-3 animate-spin" /> : null}
              </div>
            ) : null}
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" />
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message" aria-label="Message" rows={8} />
            <DialogFooter>
              <Button type="submit" disabled={pending || !validAddress || !subject.trim() || !body.trim()}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                Send
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
