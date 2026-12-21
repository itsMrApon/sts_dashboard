'use client'

import Link from 'next/link'
import { formatDistanceToNowStrict } from 'date-fns'
import { Archive, ArchiveRestore, Bot, BotOff, ChevronDown, CornerDownLeft, Loader2 } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { createContext, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { describeActionError, guardAction } from '@/lib/clientActionErrors'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
  createAssistantChatAction,
  deleteThreadAction,
  saveAssistantTurnAction,
  setThreadStateAction,
  discardDraftAction,
  listWhatsAppTemplatesAction,
  openPrivateChatAction,
  saveHabitAction,
  sendReplyAction,
  sendWhatsAppTemplateAction,
  setAiPausedAction,
} from '@/actions/messages'
import type { WhatsAppTemplate } from '@/lib/whatsapp/kapso'
import type { InboxMessage, InboxSource, InboxThread, ThreadDetail } from '@/lib/messages/inbox'
import { isDeliverableEmail } from '@/lib/email/deliverable'
import { LiveOrbFace } from '@/components/ui/live-orb'
import {
  SendModeMenu,
  internationalDigits,
  isStsAsk,
  modeIcon,
  modePlaceholder,
  openOutside,
  sendLabel,
  withoutSts,
  type ModeChannel,
  type SendMode,
} from './sendModes'
import type { PartnerAssistantInfo } from '@/actions/messages'
import { pickStsBackend, STS_SUGGESTIONS } from '@/lib/sts/stsBot'
import { botFaceProps, type BotFace } from '@/lib/sts/botFace'
import { BotFacePicker } from './BotFacePicker'
import { normalizePartnerKind } from '@/lib/tenants/tenantServices'
import { toolPartsAsText } from '@/lib/messages/toolParts'
import { AiSurfaces, ToolCards } from './AiChatParts'
import { LeadWorkspace, type LeadFollowUps } from './LeadWorkspace'
import { FollowUps } from '@/components/ui/streaming-text'
import { fetchThread, isAbort, searchLeads } from './inboxFetch'
import type { LeadPick } from '@/lib/leads/leadPicker'
import { callNextLead } from './openMessages'
import type { A2uiChatAction } from './a2ui/A2uiView'

/** A customer's private chat beside their messages: Note habits and @sts answers. */
type PrivateChat = { thread: ThreadDetail; onChange: (next: ThreadDetail) => void; leadId: string }

/** The @sts bot's face, picked at onboarding (or in New chat), drawn beside each answer. */
const BotFaceContext = createContext<{ face: BotFace; setFace: (face: BotFace) => void }>({ face: 'plain', setFace: () => {} })

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

const SOURCE_LABEL: Record<InboxSource, string> = {
  whatsapp: 'WhatsApp',
  website: 'Website chat',
  offer: 'Project chat',
  email: 'Email',
  instagram: 'Instagram',
  assistant: 'AI chat',
}


/** Channels where the business's AI answers on its own (and you can take over). */
const AI_SOURCES = new Set<InboxSource>(['whatsapp', 'website', 'offer'])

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

/** One-tap questions in a lead's empty AI chat. */
const LEAD_ASKS = ['About them', 'Good signs', 'Watch out', 'Fit with my business', 'Their history', 'Their calls', 'How should I open the call?']

const LIST_REFRESH_MS = 15_000
const THREAD_REFRESH_MS = 5_000

type Filter = 'all' | 'waiting' | 'drafts' | 'archived' | 'leads' | InboxSource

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
  onRefresh,
  initialOpenId = null,
  initialFilter,
  urlParam = 't',
  className,
  partnerAssistant = null,
  botFace: initialBotFace = 'plain',
  callLeadId = null,
}: {
  /** The @sts bot's face. */
  botFace?: BotFace
  threads: InboxThread[]
  /** Whether email can be sent; a lead's thread works it out itself, so this is informational. */
  canEmail?: boolean
  /** The business room and the apps connected in Integrations, for AI chats. */
  partnerAssistant?: PartnerAssistantInfo | null
  /** Kept for callers that open the panel on a new chat; the panel always opens on one now. */
  startNewChat?: boolean
  /** Reload the list (the Messages panel fetches it itself); defaults to refreshing the page. */
  onRefresh?: () => void
  initialOpenId?: string | null
  /** Open on one kind of conversation, with the list showing (e.g. website visitors). */
  initialFilter?: InboxSource
  /** Query parameter that holds the open conversation, so a link can open it. */
  urlParam?: string
  className?: string
  /** Opened by "Call next lead" on this lead: their call guide is open and Next lead shows. */
  callLeadId?: string | null
}) {
  const router = useRouter()
  const refresh = onRefresh ?? (() => router.refresh())
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  const [filter, setFilter] = useState<Filter>(initialFilter ?? 'all')
  const [openId, setOpenId] = useState<string | null>(initialOpenId)
  /** Phones show one thing at a time: the list, or the open chat (a new chat when none is open). */
  const [mobileList, setMobileList] = useState(Boolean(initialFilter))
  const [thread, setThread] = useState<ThreadDetail | null>(null)
  const [, startLoading] = useTransition()
  const [patches, setPatches] = useState<Record<string, ThreadPatch>>({})
  /** The first message of a chat just created from the new-chat box, sent once it opens. */
  const [firstAsk, setFirstAsk] = useState<{ threadId: string; text: string } | null>(null)
  const [starting, setStarting] = useState(false)
  const [botFace, setBotFace] = useState<BotFace>(initialBotFace)
  const botFaceValue = useMemo(() => ({ face: botFace, setFace: setBotFace }), [botFace])

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshRef.current()
    }, LIST_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [])

  /** Opening the chat failed (network, server): shown with a Retry instead of an endless spinner. */
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  // Opening a chat. Each open has its own request, cut off when another chat is opened first, so a
  // late answer can never show the wrong chat or close the one now open.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (openId) url.searchParams.set(urlParam, openId)
    else url.searchParams.delete(urlParam)
    window.history.replaceState(window.history.state, '', url)
    setThread(null)
    setLoadError(null)
    if (!openId) return
    const controller = new AbortController()
    fetchThread(openId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        if (res.ok) return setThread(res.data)
        if (res.status >= 500) return setLoadError(res.error)
        toast.error(res.error)
        setOpenId(null)
        // Gone (deleted, or the lead was removed elsewhere): the list drops it too.
        refreshRef.current()
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return
        setLoadError(describeActionError(error, 'Could not open this conversation.'))
      })
    return () => controller.abort()
  }, [openId, urlParam, reloadKey])

  // The open conversation stays fresh, quietly (a draft you are typing is kept by the composer). One
  // check at a time: the next starts only after the last answered.
  useEffect(() => {
    if (!openId) return
    const controller = new AbortController()
    let timer: number | undefined
    const tick = async () => {
      if (document.visibilityState === 'visible') {
        // A check the browser cut off (reload, sleep, network blip) just waits for the next one.
        const res = await fetchThread(openId, controller.signal).catch(() => null)
        if (controller.signal.aborted) return
        if (res && !res.ok && res.status === 404) {
          // It went while open: deleted elsewhere, or the lead was merged into another lead with the
          // same email (it is deleted then). Close it and reload the list instead of leaving a dead
          // chat whose every button answers "That conversation is gone".
          toast.info('This conversation moved or was removed', { description: 'If the lead was merged, open them from the list.' })
          setOpenId(null)
          refreshRef.current()
          return
        }
        if (res?.ok) {
          setThread((current) =>
            current && current.id === res.data.id && current.messages.length === res.data.messages.length && current.aiPaused === res.data.aiPaused
              ? current
              : res.data,
          )
        }
      }
      if (!controller.signal.aborted) timer = window.setTimeout(tick, THREAD_REFRESH_MS)
    }
    timer = window.setTimeout(tick, THREAD_REFRESH_MS)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [openId])

  const listed = threads
    .filter((t) => !patches[t.id]?.deleted)
    .map((t) => {
      const patch = patches[t.id]
      return patch ? { ...t, ...patch } : t
    })
  const active = listed.filter((t) => !t.archived)
  // A lead's thread holds several channels; it shows under each of them.
  const sources = useMemo(() => [...new Set(active.flatMap((t) => t.channels))], [active])
  const waiting = active.filter((t) => t.needsReply).length
  const drafts = active.filter((t) => t.hasDraft).length
  const archivedCount = listed.length - active.length
  // A lead's conversation: their chats on every channel plus your notes and its cards.
  const isLeadRow = (t: InboxThread) => Boolean(t.lead) && t.id.startsWith('lead:')
  const leadCount = active.filter(isLeadRow).length
  const shown = (filter === 'archived' ? listed.filter((t) => t.archived) : active).filter((t) =>
    filter === 'all' || filter === 'archived'
      ? true
      : filter === 'waiting'
        ? t.needsReply
        : filter === 'drafts'
          ? t.hasDraft
          : filter === 'leads'
            ? isLeadRow(t)
            : t.channels.includes(filter),
  )
  const sidebarThreads: ChatThread[] = shown.map((t) => ({
    id: t.id,
    title: t.title,
    updatedAt: t.lastAt ?? 0,
    pinned: t.pinned,
    // Only your own AI chats rename; every thread can be deleted.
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
  const filters: Filter[] = [
    'all',
    'waiting',
    'drafts',
    ...sources,
    ...(initialFilter && !sources.includes(initialFilter) ? [initialFilter] : []),
    ...(leadCount || filter === 'leads' ? (['leads'] as Filter[]) : []),
    ...(archivedCount || filter === 'archived' ? (['archived'] as Filter[]) : []),
  ]

  return (
    <BotFaceContext.Provider value={botFaceValue}>
    {/* data-sakuga="off": the chatcn sidebar puts icons first in its buttons, which the app's
        "no leading icon" rule would otherwise hide. */}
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
                          : f === 'leads'
                            ? 'Leads'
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
            starting={starting}
            waiting={waiting}
            onStart={startChat}
            onOpenLead={(leadId, ask) => {
              // The question goes to the lead's own AI chat as it opens (that assistant knows them).
              setFirstAsk(ask ? { threadId: `lead:${leadId}`, text: ask } : null)
              openThread(`lead:${leadId}`)
            }}
            onShowList={() => setMobileList(true)}
          />
        ) : !thread ? (
          <div className="text-muted-foreground flex flex-1 items-center justify-center gap-2 text-sm">
            {loadError ? (
              <>
                {loadError}
                <Button size="sm" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
                  Try again
                </Button>
              </>
            ) : (
              <>
                <Loader2 className="size-4 animate-spin" /> Loading…
              </>
            )}
          </div>
        ) : thread.lead && thread.id.startsWith('lead:') ? (
          <LeadWorkspace
            key={thread.id}
            thread={thread}
            pinned={byId.get(thread.id)?.pinned ?? thread.pinned}
            archived={byId.get(thread.id)?.archived ?? thread.archived}
            callMode={callLeadId === thread.lead.id}
            backButton={
              <ShowListButton
                onClick={() => {
                  setOpenId(null)
                  setMobileList(true)
                }}
              />
            }
            onPin={(pinned) => saveState(thread.id, { pinned }, pinned ? 'Pinned' : 'Unpinned')}
            onArchive={(next) => archive(thread.id, next)}
            onDelete={() => remove(thread.id)}
            onChange={(next) => {
              setThread(next)
              refresh()
            }}
            onNextLead={callNextLead}
            onRefreshList={refresh}
            renderChat={(chat, change, lead) => (
              <ThreadView
                key={chat.id}
                embedded
                leadFollowUps={lead.followUps}
                privateChat={{ thread: lead.privateChat, onChange: lead.onPrivateChange, leadId: chat.lead?.id ?? '' }}
                thread={chat}
                partner={partnerAssistant}
                // Asked with @name in a new chat: asked of sts once the lead opens (only that chat sends it).
                firstAsk={firstAsk?.threadId === thread.id ? firstAsk.text : undefined}
                onFirstAskSent={() => setFirstAsk(null)}
                onBack={() => {
                  setOpenId(null)
                  setMobileList(true)
                }}
                pinned={chat.pinned}
                archived={chat.archived}
                onPin={() => {}}
                onArchive={() => {}}
                onDelete={() => {}}
                onChange={change}
              />
            )}
          />
        ) : (
          <ThreadView
            key={thread.id}
            thread={thread}
            partner={partnerAssistant}
            onOpenLead={(leadId) => openThread(`lead:${leadId}`)}
            firstAsk={firstAsk?.threadId === thread.id ? firstAsk.text : undefined}
            onFirstAskSent={() => setFirstAsk(null)}
            onBack={() => {
              setOpenId(null)
              setMobileList(true)
            }}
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

    </div>
    </BotFaceContext.Provider>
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

/** "@" and what follows it, at the start of the new-chat box: a lead to pick ("@sts" is the bot itself). */
const LEAD_QUERY = /^@(?!sts(?:\s|$))(.*)$/i

/** `@name`: the leads matching what was typed after @. Picked by id, so names with spaces are fine. */
function LeadMenu({ leads, query, onPick }: { leads: LeadPick[] | null; query: string; onPick: (lead: LeadPick) => void }) {
  return (
    // Below the box (it sits mid-panel), scrolling past a few rows, so it never runs off the panel.
    <div role="listbox" aria-label="Leads" className="border-border bg-popover absolute top-full right-0 z-30 mt-2 max-h-72 w-80 overflow-y-auto overscroll-contain rounded-xl border p-1 shadow-lg">
      {leads === null ? (
        <p className="text-muted-foreground flex items-center gap-2 px-2.5 py-2 text-xs">
          <Loader2 className="size-3 animate-spin" /> Finding leads…
        </p>
      ) : leads.length === 0 ? (
        <p className="text-muted-foreground px-2.5 py-2 text-xs">
          {query.trim() ? `No lead matches “${query.trim()}”. Try their company, email or phone.` : 'No leads yet. Add some in Lead → Import.'}
        </p>
      ) : (
        <>
          {!query.trim() ? <p className="text-muted-foreground px-2.5 pt-1.5 pb-1 text-[11px]">Latest leads. Type a name, email or phone to find one.</p> : null}
          {leads.map((lead, i) => (
            <button
              key={lead.id}
              type="button"
              role="option"
              aria-selected={i === 0}
              onClick={() => onPick(lead)}
              className={cn('hover:bg-muted flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left', i === 0 && 'bg-muted/60')}
            >
              <span className="truncate text-sm" dir="auto">
                {lead.name}
                <span className="text-muted-foreground text-xs"> · {STATUS_LABEL[lead.status] ?? lead.status.toLowerCase()}</span>
              </span>
              <span className="text-muted-foreground truncate text-xs">{lead.phone ?? lead.email ?? 'No phone or email yet'}</span>
            </button>
          ))}
        </>
      )}
    </div>
  )
}

/**
 * What the panel opens on, like claude.ai/new: one box to ask your connected apps. Nothing is saved
 * until you send; the first message makes the chat and files it in the list under its own title.
 */
function NewChatView({
  partner,
  starting,
  waiting,
  onStart,
  onOpenLead,
  onShowList,
}: {
  partner: PartnerAssistantInfo | null
  starting: boolean
  waiting: number
  onStart: (text: string) => void
  /** `@name`: opens the picked lead, with the question (if any) asked of @sts in their chat. */
  onOpenLead: (leadId: string, ask?: string) => void
  onShowList: () => void
}) {
  const [text, setText] = useState('')
  /** The lead picked with @: shown as a chip in the box; the text is then the question about them. */
  const [pickedLead, setPickedLead] = useState<LeadPick | null>(null)
  const leadQuery = pickedLead ? null : (LEAD_QUERY.exec(text)?.[1] ?? null)
  const [leadResults, setLeadResults] = useState<{ query: string; leads: LeadPick[] } | null>(null)
  const bot = useContext(BotFaceContext)
  const [facePicker, setFacePicker] = useState(false)
  // One idea per connected app: @sts reaches it when the question names it.
  const appIdeas = [...new Map((partner?.connectedPartners ?? []).map((p) => [normalizePartnerKind(p.kind), p.label])).values()]
    .filter(Boolean)
    .slice(0, 2)
    .map((label) => `What is new in ${label} this week?`)

  // The lead picker searches as you type after "@" (the latest leads when nothing is typed yet).
  useEffect(() => {
    if (leadQuery === null) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchLeads(leadQuery, controller.signal)
        .then((res) => !controller.signal.aborted && setLeadResults({ query: leadQuery, leads: res.ok ? res.data : [] }))
        .catch(() => {})
    }, 150)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [leadQuery])

  function pickLead(lead: LeadPick) {
    setPickedLead(lead)
    setText('')
  }

  function send() {
    const ask = withoutSts(text) || text.trim()
    if (pickedLead) return onOpenLead(pickedLead.id, ask || undefined)
    if (!ask || starting || !partner || leadQuery !== null) return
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
          <div className="flex flex-col items-center gap-3">
            {/* The bot's face: click to pick another (also picked at onboarding). */}
            <button
              type="button"
              onClick={() => setFacePicker((open) => !open)}
              aria-expanded={facePicker}
              aria-label="Change your bot's face"
              title="Change your bot's face"
              className="rounded-full"
            >
              <LiveOrbFace size={36} {...botFaceProps(bot.face)} />
            </button>
            {facePicker ? (
              <BotFacePicker
                value={bot.face}
                onPicked={(face) => {
                  bot.setFace(face)
                  setFacePicker(false)
                }}
              />
            ) : null}
            <h2 className="text-center text-2xl font-semibold tracking-tight">What should we work on?</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            <div className="border-border bg-background focus-within:border-foreground/30 flex items-end gap-1 rounded-2xl border py-1.5 pr-1.5 pl-3 transition-colors">
              {pickedLead ? (
                <span className="bg-muted mb-1.5 inline-flex max-w-[45%] shrink-0 items-center gap-1 self-start rounded-full py-0.5 pr-1 pl-2.5 text-xs">
                  <span className="truncate">{pickedLead.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${pickedLead.name}`}
                    onClick={() => setPickedLead(null)}
                    className="text-muted-foreground hover:text-foreground grid size-4 place-items-center rounded-full"
                  >
                    ×
                  </button>
                </span>
              ) : null}
              <textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && leadQuery !== null) {
                    e.preventDefault()
                    setText('')
                    return
                  }
                  if (e.key === 'Backspace' && pickedLead && !text) {
                    e.preventDefault()
                    setPickedLead(null)
                    setText('@')
                    return
                  }
                  if (leadQuery !== null && e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    const first = leadResults?.query === leadQuery ? leadResults.leads[0] : undefined
                    if (first) pickLead(first)
                    return
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
                placeholder={
                  pickedLead
                    ? `Ask about ${pickedLead.name}, or press Enter to open them`
                    : partner
                      ? 'Ask @sts anything about your business, or type @ to pick a lead'
                      : 'Set up your business first to start a chat'
                }
                disabled={!partner}
                aria-label="New chat"
                rows={2}
                className="placeholder:text-muted-foreground block max-h-48 min-h-14 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base outline-none [field-sizing:content] md:text-sm"
              />
              <div className="relative flex shrink-0 items-center gap-1">
                {text.trim() || starting || pickedLead ? (
                  <button
                    type="submit"
                    aria-label={pickedLead && !text.trim() ? `Open ${pickedLead.name}` : 'Ask sts'}
                    disabled={starting || (!text.trim() && !pickedLead) || !partner}
                    className="text-foreground hover:border-border grid size-8 place-items-center rounded-lg border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {starting ? <Loader2 className="size-4 animate-spin" /> : <CornerDownLeft className="size-4" strokeWidth={2.25} />}
                  </button>
                ) : null}
                {leadQuery !== null && partner ? (
                  <LeadMenu leads={leadResults?.query === leadQuery ? leadResults.leads : null} query={leadQuery} onPick={pickLead} />
                ) : null}
              </div>
            </div>
          </form>

          <div className="flex flex-wrap justify-center gap-2">
            {partner ? (
              <button
                type="button"
                onClick={() => {
                  setPickedLead(null)
                  setText('@')
                }}
                className="bg-muted/60 hover:bg-muted rounded-full px-3 py-1.5 text-xs transition-colors"
              >
                @ · ask about a lead
              </button>
            ) : null}
            {partner
              ? [...STS_SUGGESTIONS, ...appIdeas].map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => setText(idea)}
                    className="bg-muted/60 hover:bg-muted rounded-full px-3 py-1.5 text-xs transition-colors"
                  >
                    {idea}
                  </button>
                ))
              : null}
            {partner && appIdeas.length === 0 ? (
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
  pinned,
  archived,
  onPin,
  onArchive,
  onDelete,
  onChange,
  onOpenLead,
  embedded = false,
  intro,
  leadFollowUps,
  privateChat,
}: {
  thread: ThreadDetail
  /**
   * A lead: your private AI chat about them, shown in this one timeline with their messages. Note
   * habits and @sts go to it; everything else goes to them, on the channel picked. Another customer's
   * chat loads its own private side (thread.aboutThreadId) instead.
   */
  privateChat?: PrivateChat
  partner: PartnerAssistantInfo | null
  /** Opens the lead's own thread (their panel and AI chat) from a conversation linked to them. */
  onOpenLead?: (leadId: string) => void
  /** Inside a lead's thread (the lead has the header): no header of its own. */
  embedded?: boolean
  /** Shown first in the conversation, above its messages: a lead's number and cards. */
  intro?: ReactNode
  /** A lead's AI chat: their cards (Approve, Call guide, Send a project) to offer as follow-ups. */
  leadFollowUps?: LeadFollowUps
  /** A chat just started from the new-chat box: send this as its first message. */
  firstAsk?: string
  onFirstAskSent?: () => void
  onBack: () => void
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
  // A lead's thread: one conversation with the person, answered on the channel picked here (where they
  // last wrote, by default). Other threads answer on their own channel.
  const channels = thread.replyChannels ?? null
  const isPerson = channels !== null
  const [via, setVia] = useState<InboxSource>(thread.replyVia ?? thread.source)
  const channel = channels?.find((c) => c.source === via) ?? null
  const canReply = channel ? channel.canReply : thread.canReply
  const replyNote = channel ? channel.note : thread.replyNote
  const aiChannel = thread.channels.some((s) => AI_SOURCES.has(s))
  const isEmail = (channel?.source ?? thread.source) === 'email'
  const showChannel = isPerson && thread.channels.length > 1
  // A partner chat: the creator asks, the partner assistant answers from the connected apps.
  const isPartner = thread.source === 'assistant'
  // A lead's own AI chat: every message goes to that lead's assistant (no apps, no /commands).
  const isLeadNotes = Boolean(thread.leadNotes && thread.lead)
  // "What your AI learned": answers go to the Brain, one memory at a time.
  const isMemoryReview = Boolean(thread.memoryReview)
  // A customer's chat: the box sends where its mode list says. On a lead that starts at Note habits
  // (private), unless a draft for them is waiting; elsewhere at their own channel.
  const isCustomer = !isPartner && !isLeadNotes && !isMemoryReview
  const botFace = useContext(BotFaceContext).face
  // Their private side (Note habits, @sts answers): the lead's, from the lead panel; else this
  // conversation's own, loaded here once it exists and made the first time it is used.
  const [ownPrivate, setOwnPrivate] = useState<ThreadDetail | null>(null)
  const aboutId = !privateChat && isCustomer ? (thread.aboutThreadId ?? null) : null
  useEffect(() => {
    if (!aboutId) return
    const controller = new AbortController()
    fetchThread(aboutId, controller.signal)
      .then((res) => res.ok && !controller.signal.aborted && setOwnPrivate((current) => current ?? res.data))
      .catch((error) => !isAbort(error) && console.error('[messages] private chat', error))
    return () => controller.abort()
  }, [aboutId])
  const privateLeadId = privateChat?.leadId || thread.lead?.id || ''
  const priv: PrivateChat | null = privateChat ?? (isCustomer && ownPrivate ? { thread: ownPrivate, onChange: setOwnPrivate, leadId: privateLeadId } : null)
  /** The private chat, made if it does not exist yet (the first habit or @sts question). */
  async function ensurePrivate(): Promise<PrivateChat | null> {
    if (priv && isUuid(priv.thread.id)) return priv
    const res = await openPrivateChatAction(privateLeadId ? { leadId: privateLeadId } : { threadId: thread.id })
    if (!res.ok) {
      toast.error(res.error)
      return null
    }
    const apply = privateChat?.onChange ?? setOwnPrivate
    apply(res.data)
    return { thread: res.data, onChange: apply, leadId: privateLeadId }
  }
  const [mode, setMode] = useState<SendMode>(isCustomer && !thread.draft ? 'habit' : 'channel')
  const [modeMenu, setModeMenu] = useState(false)
  // `@sts …` goes to your bot whatever is picked, never to the customer.
  const sts = isStsAsk(text)
  const toCustomer = isCustomer && mode === 'channel' && !sts
  const emailBox = toCustomer && isEmail
  const blocked = toCustomer && (!canReply || Boolean(channel?.template))
  const waPhone =
    internationalDigits(channels?.find((c) => c.source === 'whatsapp')?.to ?? null, true) ?? internationalDigits(thread.phone ?? null)
  const contactEmail = [channels?.find((c) => c.source === 'email')?.to, thread.email].find((value) => isDeliverableEmail(value)) ?? null
  // A person lists the channels they can be reached on (maybe none yet); another chat, its own.
  const modeChannels: ModeChannel[] = isPerson
    ? channels.map((c) => ({ source: c.source, canReply: c.canReply, note: c.note }))
    : isCustomer
      ? [{ source: thread.source, canReply: thread.canReply, note: thread.replyNote }]
      : []
  useEffect(() => {
    if (!modeMenu) return
    const close = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest('[data-app-picker]')) return
      setModeMenu(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [modeMenu])

  function pickMode(next: SendMode, nextVia?: InboxSource) {
    // A waiting draft is a message to them: it steps out of the box for a habit or another app,
    // and comes back when you pick their channel again (it stays saved either way).
    const draftBody = thread.draft?.body ?? null
    if (draftBody !== null && next !== 'channel' && text === draftBody) setText('')
    if (draftBody !== null && next === 'channel' && !text.trim()) setText(draftBody)
    setMode(next)
    if (nextVia) pickChannel(nextVia)
    setModeMenu(false)
  }
  const [asking, setAsking] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const router = useRouter()

  // A new draft (AI, agent, lead match) replaces what is in the box, on the channel it was written for.
  const draftStamp = thread.draft?.updatedAt ?? null
  useEffect(() => {
    if (!thread.draft) return
    setText(thread.draft.body)
    if (thread.draft.subject) setSubject(thread.draft.subject)
    if (thread.replyVia) setVia(thread.replyVia)
    // A draft is for them: Send sends it, not saves it as a habit.
    setMode('channel')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a different draft arrives
  }, [draftStamp])

  function pickChannel(next: InboxSource) {
    setVia(next)
    const subjectFor = channels?.find((c) => c.source === next)?.replySubject
    if (next === 'email' && !subject.trim() && subjectFor) setSubject(subjectFor)
  }

  // Opened from Lead → List with nothing said yet: the AI writes the first message right away, so
  // the box already holds something to check and send (nothing goes out until you press Send).
  const [firstDraft, setFirstDraft] = useState<{ writing: boolean; error: string | null }>({ writing: false, error: null })
  const firstDraftAsked = useRef(false)
  useEffect(() => {
    if (firstDraftAsked.current || privateChat || !isPerson || thread.messages.length || thread.draft || !canReply || channel?.template) return
    firstDraftAsked.current = true
    setFirstDraft({ writing: true, error: null })
    composeDraftAction({ id: thread.id, kind: isEmail ? 'email' : 'message', via })
      .then((res) => {
        if (res.ok) onChange(res.data)
        setFirstDraft({ writing: false, error: res.ok ? null : res.error })
      })
      .catch(() => setFirstDraft({ writing: false, error: 'Could not reach the AI.' }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the conversation opens
  }, [])

  // One timeline: their messages and, on a lead, your private chat about them (habits, @sts), by time.
  const privateMessages = priv?.thread.messages
  const timeline = useMemo(() => {
    const theirs = thread.messages.map((m, order) => ({ m, mine: false, order }))
    if (!privateMessages?.length) return theirs
    const ours = privateMessages.map((m, order) => ({ m, mine: true, order: theirs.length + order }))
    const time = (at: string | null) => (at ? new Date(at).getTime() || 0 : 0)
    return [...theirs, ...ours].sort((a, b) => time(a.m.at) - time(b.m.at) || a.order - b.order)
  }, [thread.messages, privateMessages])
  const lastLine = timeline.at(-1)
  const lastIsAnswer = priv ? Boolean(lastLine?.mine && lastLine.m.who === 'ai') : lastLine?.m.who === 'ai'

  useEffect(() => {
    // An empty chat reads from the top.
    if (!timeline.length && !asking) return
    end.current?.scrollIntoView({ block: 'end' })
  }, [timeline.length, asking])
  // In a lead's panel the chat grows and shrinks as sections open and close: keep the newest in view.
  const scrollBox = useRef<HTMLDivElement>(null)
  const hasMessages = useRef(false)
  hasMessages.current = timeline.length > 0
  useEffect(() => {
    const box = scrollBox.current
    if (!embedded || !box || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      // The empty chat's suggestions read from the top.
      if (hasMessages.current) box.scrollTop = box.scrollHeight
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [embedded])

  /**
   * Asks @sts. The bot picks who answers (lib/sts/stsBot): the lead's AI, the business operator or
   * a connected app named in the question. The server runs the turn (reads, approvals, UI), saves it
   * in the chat it belongs to (a customer's private side, or this AI chat) and sends that chat back.
   * Only a failure before that is saved from here.
   */
  async function askPartner(ask: string) {
    if (isMemoryReview) return askMemory(ask)
    const message = withoutSts(ask) || ask
    const target = isCustomer ? await ensurePrivate() : { thread, onChange, leadId: isLeadNotes ? (thread.lead?.id ?? '') : '' }
    if (!target) return setText((current) => current || ask)
    const chat = target.thread
    const apply = target.onChange
    const earlierAsks = [...chat.messages].reverse().filter((m) => m.who === 'you' && !m.habit).map((m) => m.text)
    const backend = pickStsBackend({ message, earlierAsks, connected: partner?.connectedPartners ?? [], aboutLead: Boolean(target.leadId) })
    if (backend.kind === 'lead') return askLead(target.leadId, ask, chat, apply, message)
    if (!partner) {
      toast.error('Create your business room in Services first.')
      return
    }
    // The model reads the chat as text, with a line for what each earlier tool card did.
    const history = chat.messages
      .filter((m) => m.who === 'you' || m.who === 'ai')
      .map((m) => ({
        role: m.who === 'you' ? ('user' as const) : ('assistant' as const),
        content: `${m.habit ? 'Note habit: ' : ''}${m.text}${toolPartsAsText(m.tools)}`,
      }))
    // Someone who is not a lead: the operator is told which conversation the question is about.
    const about = isCustomer && !target.leadId ? `About the conversation ${thread.id} with ${thread.title} (${SOURCE_LABEL[thread.source]}). Read it with read_conversation first.\n\n` : ''
    const operator = backend.kind === 'operator'
    const request = operator
      ? {
          url: '/api/ai/operator',
          // "Every day at 8" means 8 where the creator is.
          body: { message: `${about}${message}`, history, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, threadId: chat.id, ask },
        }
      : { url: '/api/tenants/assistant', body: { tenantId: partner.tenantId, services: backend.services, sessionId: chat.id, history, message, threadId: chat.id, ask } }
    let failure: string
    try {
      const res = await fetch(request.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request.body) })
      const data = (await res.json().catch(() => ({}))) as { thread?: ThreadDetail | null; error?: string }
      if (data.thread) {
        apply(data.thread)
        return
      }
      failure = data.error || (operator ? 'sts could not do that. Try again.' : 'The app could not answer. Try again.')
    } catch {
      failure = 'Could not reach sts. Check your connection and try again.'
    }
    const saved = await saveAssistantTurnAction({ id: chat.id, ask, reply: failure })
    if (!saved.ok) toast.error(saved.error)
    else apply(saved.data)
  }

  /**
   * The lead's assistant (@sts on a lead): one turn, saved in their private chat by the server.
   * `ask` is shown as typed; `message` is what the AI reads.
   */
  async function askLead(leadId: string, ask: string, chat: ThreadDetail, apply: (next: ThreadDetail) => void, message = ask) {
    const history = chat.messages
      .filter((m) => m.who === 'you' || m.who === 'ai')
      .map((m) => ({
        role: m.who === 'you' ? ('user' as const) : ('assistant' as const),
        content: `${m.habit ? 'Note habit: ' : ''}${m.text}${toolPartsAsText(m.tools)}`,
      }))
    try {
      const res = await fetch(`/api/leads/${leadId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history, ask }),
      })
      const data = (await res.json().catch(() => ({}))) as { thread?: ThreadDetail | null; error?: string }
      if (data.thread) return apply(data.thread)
      toast.error(data.error || 'Your AI could not answer. Try again.')
    } catch {
      toast.error('Could not reach your AI. Check your connection and try again.')
    }
    setText((current) => current || ask)
  }

  /** "What your AI learned": the answer about the memory being asked; the next one comes back with it. */
  async function askMemory(ask: string) {
    try {
      const res = await fetch('/api/brain/memory-review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: ask }) })
      const data = (await res.json().catch(() => ({}))) as { thread?: ThreadDetail | null; error?: string }
      if (data.thread) return onChange(data.thread)
      toast.error(data.error || 'Could not save that. Try again.')
    } catch {
      toast.error('Could not reach STS. Check your connection and try again.')
    }
    setText((current) => current || ask)
  }

  /** A button in a UI the AI drew: send its message, or open its page. */
  function onUiAction(action: A2uiChatAction) {
    if (action.kind === 'ask') return sendToPartner(action.text)
    if (action.url.startsWith('/') && !action.url.startsWith('//')) return router.push(action.url)
    if (/^https?:\/\//i.test(action.url)) window.open(action.url, '_blank', 'noopener,noreferrer')
  }

  function sendToPartner(value = text) {
    const ask = value.trim()
    if (!ask || asking) return
    if (value === text) setText('')
    setAsking(ask)
    startTransition(
      guardAction(async () => {
        try {
          await askPartner(ask)
        } finally {
          setAsking(null)
        }
      }),
    )
  }

  // A chat started from the new-chat box: its first message goes in as soon as it opens.
  const sentFirst = useRef(false)
  useEffect(() => {
    if (!firstAsk || sentFirst.current || !(isPartner || isCustomer)) return
    sentFirst.current = true
    // Asked with @name in a new chat: it is a question for sts about them.
    sendToPartner(isCustomer ? `@sts ${firstAsk}` : firstAsk)
    onFirstAskSent?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the chat opens
  }, [])

  function send() {
    if (isPartner) return sendToPartner()
    const value = text.trim()
    if (!value) return
    // Never to the customer: a question for your bot.
    if (isStsAsk(value)) return sendToPartner()
    if (isCustomer && mode === 'habit') return saveHabit(value)
    if (isCustomer && mode !== 'channel' && mode !== 'habit') {
      const opened = openOutside(mode, value, { phone: waPhone, email: contactEmail, subject: subject.trim() || thread.replySubject || '' })
      if (opened) setText('')
      else toast.error('There is no number or address to open it with.')
      return
    }
    startTransition(
      guardAction(async () => {
        const res = await sendReplyAction({ id: thread.id, text, subject: isEmail ? subject : undefined, via: isPerson ? via : undefined })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        setText('')
        onChange(res.data)
      }),
    )
  }

  /** Note habits: saved in their private chat, no AI reply. */
  function saveHabit(value: string) {
    startTransition(
      guardAction(async () => {
        const res = await saveHabitAction(privateLeadId ? { leadId: privateLeadId, text: value } : { threadId: thread.id, text: value })
        if (!res.ok) return void toast.error(res.error)
        setText('')
        ;(privateChat?.onChange ?? setOwnPrivate)(res.data)
      }),
    )
  }

  function write(kind: string) {
    startTransition(
      guardAction(async () => {
        const res = await composeDraftAction({ id: thread.id, kind, note: note || undefined, via: isPerson ? via : undefined })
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

  const channelsLabel = (isPerson ? thread.channels : [thread.source]).map((s) => SOURCE_LABEL[s]).join(', ')

  return (
    <>
      {/* One row with the panel's X (pr leaves room for it): list, title, then the actions. */}
      {embedded ? null : (
      <header className="border-border flex h-12 shrink-0 items-center gap-1 border-b pr-(--panel-x-space) pl-2 md:pl-4">
        <ShowListButton onClick={onBack} />
        {/* The title, then its ⌄ menu right after it (like a chat app's title menu); the rest of the row is free. */}
        <div className="flex min-w-0 flex-1 items-center">
          <p className="min-w-0 truncate px-1 text-sm" title={[thread.title, channelsLabel, thread.context].filter(Boolean).join(' · ')}>
            <span className="font-medium">{thread.title}</span>
            <span className="text-muted-foreground">
              {channelsLabel ? ` · ${channelsLabel}` : ''}
              {thread.context ? ` · ${thread.context}` : ''}
            </span>
            {thread.lead ? (
              <span className="text-muted-foreground">
                {' · '}
                <button
                  type="button"
                  onClick={() => thread.lead && onOpenLead?.(thread.lead.id)}
                  className="hover:text-foreground underline-offset-2 hover:underline"
                >
                  Lead ({STATUS_LABEL[thread.lead.status] ?? thread.lead.status})
                </button>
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
      )}
      {/* A scheduled @sts job's chat: when it runs, Run now, Pause, Stop. */}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              {isPartner
                ? 'The chat and its answers are removed for good. If it is a scheduled job, the job stops too.'
                : isPerson
                  ? `Every conversation with ${thread.title} is removed from STS for good. Nothing is unsent, and the lead stays in Lead → List.`
                  : `Its history is removed from STS for good. Nothing is unsent, and if ${thread.title} writes again, a new conversation starts.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div ref={scrollBox} className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4', isPartner ? 'space-y-5' : 'space-y-3')}>
        {intro}
        {timeline.length === 0 && !asking && (isLeadNotes || privateChat) ? null : timeline.length === 0 && !asking ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {isPartner
              ? 'Ask sts: your chats, leads and drafts, or an app you connected by its name (n8n, Medusa…).'
              : firstDraft.writing
                ? `Nothing said yet. The AI is writing a first ${isEmail ? 'email' : 'message'} for you to check.`
                : thread.draft
                  ? 'Nothing said yet. Check the draft below, then send it.'
                  : 'Nothing said yet. Write the first message below.'}
          </p>
        ) : null}
        {timeline.map(({ m, mine }) =>
          mine && priv ? (
            <PrivateLine
              key={`private:${m.id}`}
              message={m}
              chat={priv}
              onAction={onUiAction}
              onDeniedWithReason={(reason) => sendToPartner(`@sts ${reason}`)}
            />
          ) : m.who === 'call' ? (
            <CallCard key={m.id} message={m} />
          ) : isPartner ? (
            // AI chat (chatcn): your ask as a bubble on the right; the answer as plain text, then the
            // tools it called as cards (changes wait for Allow / Deny), then any UI it drew.
            m.who === 'you' ? (
              <div
                key={m.id}
                className="bg-(color:--chatcn-fill) text-(color:--chatcn-fg) ml-auto w-fit max-w-[85%] rounded-(--chatcn-radius-xl) px-3.5 py-2 text-sm tracking-[-0.003em] text-pretty whitespace-pre-wrap"
              >
                {m.text}
              </div>
            ) : (
              <div key={m.id} className="flex flex-col gap-2.5">
                <LiveOrbFace size={18} label="sts" {...botFaceProps(botFace)} />
                {m.text ? <PartnerAnswer text={m.text} /> : null}
                {m.tools?.length ? (
                  <ToolCards threadId={thread.id} tools={m.tools} onChange={onChange} onDeniedWithReason={(reason) => sendToPartner(reason)} />
                ) : null}
                {m.ui?.length ? <AiSurfaces ui={m.ui} onAction={onUiAction} /> : null}
              </div>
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
                {[WHO_LABEL[m.who], showChannel && m.channel ? SOURCE_LABEL[m.channel] : null, ago(m.at)].filter(Boolean).join(' · ')}
              </span>
            </div>
          ),
        )}
        {asking ? (
          <>
            <div className="bg-(color:--chatcn-fill) text-(color:--chatcn-fg) ml-auto w-fit max-w-[85%] rounded-(--chatcn-radius-xl) px-3.5 py-2 text-sm whitespace-pre-wrap">
              {asking}
            </div>
            <p className="text-(color:--chatcn-fg-subtle) flex items-center gap-2 text-sm" role="status">
              <span
                aria-hidden
                className="bg-(color:--chatcn-accent) inline-block size-[0.55em] rounded-[0.12em] animate-[chatcn-caret-blink_1.2s_steps(1,end)_infinite] motion-reduce:animate-none"
              />
              {isLeadNotes || isMemoryReview || isCustomer ? 'Thinking' : 'Working'}
            </p>
          </>
        ) : null}
        {(isLeadNotes || privateLeadId) && !asking ? (
          // A lead's chat ends with what to do next, under the latest answer only: their cards first
          // (the one picked opens here, also before any answer), then questions for their AI.
          <div>
            {leadFollowUps?.openCard}
            {lastIsAnswer ? (
              <FollowUps
              followUps={[...(leadFollowUps?.items ?? []), ...LEAD_ASKS.map((ask) => ({ id: `ask:${ask}`, label: ask }))]}
              onFollowUp={(prompt) =>
                prompt.id.startsWith('ask:') ? void sendToPartner(isCustomer ? `@sts ${prompt.label}` : prompt.label) : leadFollowUps?.onPick(prompt.id)
              }
              />
            ) : null}
          </div>
        ) : null}
        <div ref={end} />
      </div>

      <footer className="space-y-2 px-3 pt-1 pb-3">
        {thread.draft && toCustomer ? (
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
        {/* Only when it explains why you can't reply (the 24-hour window, a channel to connect). */}
        {replyNote && toCustomer && (!canReply || channel?.template) ? <p className="text-muted-foreground text-xs">{replyNote}</p> : null}
        {firstDraft.error ? <p className="text-muted-foreground text-xs">The AI could not write it: {firstDraft.error}</p> : null}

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

        {isMemoryReview && !asking && thread.messages.at(-1)?.who === 'ai' && !/^That was all of them|^Nothing is waiting/.test(thread.messages.at(-1)?.text ?? '') ? (
          <div className="flex gap-1.5">
            {['Keep', 'Drop'].map((answer) => (
              <button
                key={answer}
                type="button"
                onClick={() => sendToPartner(answer)}
                className="border-border hover:bg-muted h-8 rounded-full border px-4 text-sm"
              >
                {answer}
              </button>
            ))}
          </div>
        ) : null}
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          {/* The channel is picked from the box's mode list; WhatsApp past 24 hours sends a template. */}
          {toCustomer && channel?.template && canReply ? (
            <TemplateComposer threadId={thread.id} firstName={thread.title.split(/\s+/)[0] ?? ''} onSent={onChange} />
          ) : null}
          {emailBox ? <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" /> : null}
          {/*
            The message box, like Claude Code: one line to start. Beside it the AI button (the app list in
            a partner chat, Write with AI elsewhere) and, only once there is text, the ↵ send button.
          */}
          {/* The box stays (to switch mode or ask @sts); sending to them waits for the template above. */}
          <div className="border-border bg-background focus-within:border-foreground/30 flex items-end gap-1 rounded-2xl border py-1.5 pr-1.5 pl-3 transition-colors">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && modeMenu) {
                  e.preventDefault()
                  setModeMenu(false)
                  return
                }
                const sends = emailBox ? e.key === 'Enter' && (e.metaKey || e.ctrlKey) : e.key === 'Enter' && !e.shiftKey
                if (sends) {
                  e.preventDefault()
                  if (!blocked && !pending) send()
                }
              }}
              placeholder={
                isLeadNotes
                  ? 'Ask about them, or type what they said…'
                  : isMemoryReview
                  ? 'Keep, drop, or type the right version…'
                  : isPartner
                  ? 'Ask sts…'
                  : firstDraft.writing
                    ? 'The AI is writing a first draft…'
                    : modePlaceholder(mode, { via, to: channel?.to ?? null, firstName: thread.title.split(/\s+/)[0] ?? 'them' })
              }
              aria-label="Message"
              rows={1}
              className="placeholder:text-muted-foreground block max-h-48 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base outline-none [field-sizing:content] md:text-sm"
            />
            <div data-app-picker className="relative flex shrink-0 items-center gap-1">
              {isCustomer ? (
                // Where this goes: its icon is the mode picked (Note habits, WhatsApp, email…).
                <button
                  type="button"
                  aria-label={`Send to: ${sendLabel(mode, via, false)}. Change`}
                  title="Where this goes"
                  aria-expanded={modeMenu}
                  aria-haspopup="listbox"
                  onClick={() => setModeMenu((open) => !open)}
                  className={cn(
                    'text-muted-foreground hover:text-foreground hover:border-border grid size-8 place-items-center rounded-lg border border-transparent transition-colors',
                    modeMenu && 'border-border text-foreground',
                  )}
                >
                  {modeIcon(mode, via)}
                </button>
              ) : null}
              {text.trim() || pending ? (
                <button
                  type="submit"
                  aria-label={isCustomer ? sendLabel(mode, via, sts) : 'Send'}
                  title={isCustomer ? sendLabel(mode, via, sts) : undefined}
                  disabled={pending || !text.trim() || (isCustomer ? blocked : !canReply)}
                  className="text-foreground hover:border-border grid size-8 place-items-center rounded-lg border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <CornerDownLeft className="size-4" strokeWidth={2.25} />}
                </button>
              ) : null}

              {isCustomer && modeMenu ? (
                <SendModeMenu
                  mode={mode}
                  via={via}
                  canNote
                  channels={modeChannels}
                  waPhone={waPhone}
                  email={contactEmail}
                  canTemplate={modeChannels.some((c) => c.canReply)}
                  onMode={pickMode}
                  onTemplate={() => {
                    // The AI writes for the channel picked (or where they last wrote); Send sends it.
                    const current = modeChannels.find((c) => c.source === via)
                    if (!current?.canReply) {
                      const open = modeChannels.find((c) => c.canReply)
                      if (open) pickChannel(open.source)
                    }
                    setMode('channel')
                    setModeMenu(false)
                    setWriting(true)
                  }}
                />
              ) : null}
            </div>
          </div>
        </form>
      </footer>
    </>
  )
}

/**
 * WhatsApp outside the 24-hour window: pick one of your approved templates, fill in its blanks (the
 * first one starts as their first name) and send. Once they answer, the normal text box is back.
 * Not a <form>: it sits inside the reply form.
 */
function TemplateComposer({ threadId, firstName, onSent }: { threadId: string; firstName: string; onSent: (next: ThreadDetail) => void }) {
  const [templates, setTemplates] = useState<WhatsAppTemplate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<WhatsAppTemplate | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    let cancelled = false
    listWhatsAppTemplatesAction()
      .then((res) => {
        if (cancelled) return
        if (res.ok) setTemplates(res.data)
        else setError(res.error)
      })
      .catch(() => !cancelled && setError('Could not load your templates. Try again.'))
    return () => {
      cancelled = true
    }
  }, [])

  function pick(template: WhatsAppTemplate) {
    setPicked(template)
    setValues(template.params.length ? { [template.params[0]!]: firstName } : {})
  }

  const preview = picked ? picked.body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (whole, key: string) => values[key]?.trim() || whole) : ''
  const ready = Boolean(picked && picked.params.every((key) => values[key]?.trim()))

  function send() {
    if (!picked || !ready) return
    startTransition(
      guardAction(async () => {
        const res = await sendWhatsAppTemplateAction({ id: threadId, name: picked.name, language: picked.language, values })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        toast.success('Sent on WhatsApp', { description: 'When they answer, you can write to them freely.' })
        setPicked(null)
        onSent(res.data)
      }),
    )
  }

  if (error) return <p className="text-muted-foreground text-xs">{error}</p>
  if (!templates) {
    return (
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <Loader2 className="size-3 animate-spin" /> Loading your WhatsApp templates…
      </p>
    )
  }
  if (!templates.length) {
    return (
      <p className="text-muted-foreground text-xs">
        Your WhatsApp number has no approved text templates yet. Create one in Kapso (or Meta’s WhatsApp Manager); once Meta approves it, it shows up here.
      </p>
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="WhatsApp template">
        {templates.map((t) => (
          <button
            key={`${t.name}:${t.language}`}
            type="button"
            role="radio"
            aria-checked={picked === t}
            onClick={() => pick(t)}
            className={cn(
              'rounded-full px-2.5 py-1 text-xs transition-colors',
              picked === t ? 'bg-foreground text-background font-medium' : 'bg-muted/60 hover:bg-muted',
            )}
          >
            {t.name.replace(/_/g, ' ')} <span className="opacity-60">· {t.language}</span>
          </button>
        ))}
      </div>
      {picked ? (
        <div className="bg-muted/40 space-y-2 rounded-xl px-3 py-2.5 text-sm">
          {picked.header ? <p className="font-medium">{picked.header}</p> : null}
          <p className="whitespace-pre-wrap">{preview}</p>
          {picked.footer ? <p className="text-muted-foreground text-xs">{picked.footer}</p> : null}
          {picked.params.map((key) => (
            <label key={key} className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground w-16 shrink-0 truncate">{/^\d+$/.test(key) ? `Blank ${key}` : key.replace(/_/g, ' ')}</span>
              <Input
                value={values[key] ?? ''}
                onChange={(e) => setValues((current) => ({ ...current, [key]: e.target.value }))}
                aria-label={`Template blank ${key}`}
                className="h-8 text-xs"
              />
            </label>
          ))}
          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={!ready || pending} onClick={send}>
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Send on WhatsApp
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">Pick a template to start the chat.</p>
      )}
    </div>
  )
}

/** The partner assistant's answer, like Claude Code: plain text with markdown, no bubble. */
/**
 * A line from your private chat about a lead, in their timeline: a Note habit, an @sts question, or
 * sts's answer (its face, the answer, the tools it used). Nothing here reaches the customer.
 */
function PrivateLine({
  message,
  chat,
  onAction,
  onDeniedWithReason,
}: {
  message: InboxMessage
  chat: { thread: ThreadDetail; onChange: (next: ThreadDetail) => void }
  onAction: (action: A2uiChatAction) => void
  onDeniedWithReason: (reason: string) => void
}) {
  const face = useContext(BotFaceContext).face
  if (message.who === 'you') {
    return message.habit ? (
      <div className="flex flex-col items-end">
        <div className="border-border max-w-[80%] rounded-2xl rounded-br-md border border-dashed px-3.5 py-2 text-sm whitespace-pre-wrap">{message.text}</div>
        <span className="text-muted-foreground mt-0.5 px-1 text-[11px]">{['Habit', ago(message.at)].filter(Boolean).join(' · ')}</span>
      </div>
    ) : (
      <div className="bg-(color:--chatcn-fill) text-(color:--chatcn-fg) ml-auto w-fit max-w-[85%] rounded-(--chatcn-radius-xl) px-3.5 py-2 text-sm tracking-[-0.003em] text-pretty whitespace-pre-wrap">
        {message.text}
      </div>
    )
  }
  return (
    <div className="flex gap-2.5">
      <LiveOrbFace size={18} label="sts" className="mt-0.5" {...botFaceProps(face)} />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        {message.text ? <PartnerAnswer text={message.text} /> : null}
        {message.tools?.length ? (
          <ToolCards threadId={chat.thread.id} tools={message.tools} onChange={chat.onChange} onDeniedWithReason={onDeniedWithReason} />
        ) : null}
        {message.ui?.length ? <AiSurfaces ui={message.ui} onAction={onAction} /> : null}
      </div>
    </div>
  )
}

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
