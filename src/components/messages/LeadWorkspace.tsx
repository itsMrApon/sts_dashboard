'use client'

import { useCallback, useEffect, useState, useTransition, type ReactNode } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bot,
  BotOff,
  Check,
  ChevronDown,
  Headphones,
  Loader2,
  MessagesSquare,
  Phone,
  Send,
  SkipForward,
  UserCheck,
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { guardAction } from '@/lib/clientActionErrors'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, PinIcon, Trash2Icon } from '@/components/ui/chat-sidebar'
import { ToolCall } from '@/components/ui/tool-call'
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
import { getLeadPanelAction, type LeadPanelData } from '@/actions/leadWorkspace'
import { setAiPausedAction } from '@/actions/messages'
import { fetchThread, prepareLead } from './inboxFetch'
import { approveLeadResearch, skipLeadResearch } from '@/actions/whatsappLeads'
import type { ThreadDetail } from '@/lib/messages/inbox'
import type { WebResearchDossier } from '@/lib/leads/webResearch'
import { LeadApproach, approachStatus } from '@/app/(protectedRoutes)/lead/_components/LeadApproach'
import { LeadCallGuide, callGuideStatus } from '@/app/(protectedRoutes)/lead/_components/LeadCallGuide'
import { LeadProjectSend, projectLinkStatus } from '@/app/(protectedRoutes)/lead/_components/LeadProjectSend'
import { cardButton } from './leadCardStyles'

/**
 * A lead in Messages (this replaced the lead page). It reads like a chat: a line with their number,
 * then the lead's three working parts as cards (Approve to approach, Call guide, Send a project),
 * then your private AI chat about them: ask about them, or type what they said and it is saved.
 * Their own conversations (WhatsApp, email, project chats) are one tap away in the ▾ menu.
 */

type Card = 'approve' | 'guide' | 'project'

const STATUS: Record<string, string> = { NEW: 'New', ON_PROCESS: 'In progress', DONE: 'Done' }

type Props = {
  thread: ThreadDetail
  pinned: boolean
  archived: boolean
  /** Opened from "Call next lead": the call guide is open and "Next lead" shows. */
  callMode: boolean
  backButton: ReactNode
  onPin: (pinned: boolean) => void
  onArchive: (archived: boolean) => void
  onDelete: () => void
  onChange: (next: ThreadDetail) => void
  onNextLead: () => void
  /** Reload the conversation list (the lead moves up once you work on them). */
  onRefreshList: () => void
  /** The conversation view without its own header; `intro` goes above its messages. */
  renderChat: (thread: ThreadDetail, onChange: (next: ThreadDetail) => void, intro?: ReactNode) => ReactNode
}

/** An empty AI chat for a lead who has none yet; the first message makes it. */
function emptyNotes(thread: ThreadDetail): ThreadDetail {
  return {
    ...thread,
    id: `new-notes:${thread.lead?.id ?? ''}`,
    source: 'assistant',
    leadNotes: true,
    messages: [],
    preview: '',
    needsReply: false,
    hasDraft: false,
    draft: null,
    canReply: true,
    replyNote: null,
    replyChannels: undefined,
    replyVia: undefined,
    channels: [],
    mine: false,
  }
}

export function LeadWorkspace(props: Props) {
  const { thread } = props
  const leadId = thread.lead?.id ?? ''
  // Their own conversations, or (the default) the lead's chat with its cards.
  const [showTheirs, setShowTheirs] = useState(false)
  const [card, setCard] = useState<Card | null>(props.callMode ? 'guide' : null)
  const [panel, setPanel] = useState<LeadPanelData | null>(null)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [notes, setNotes] = useState<ThreadDetail | null>(thread.notesThreadId ? null : emptyNotes(thread))
  const [preparing, setPreparing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pending, startTransition] = useTransition()

  const loadPanel = useCallback(async () => {
    const res = await getLeadPanelAction({ leadId }).catch(() => null)
    if (res?.ok) {
      setPanel(res.data)
      setPanelError(null)
    } else setPanelError(res?.error ?? 'Could not load this lead. Check your connection.')
  }, [leadId])

  useEffect(() => {
    void loadPanel()
    // Opening a lead fills in what is missing (research, website scan, fit), once. It can take a
    // minute, so it is a plain request: other chats open meanwhile, and leaving the lead drops it
    // here (the server still finishes, so it is not paid for twice).
    const controller = new AbortController()
    setPreparing(true)
    prepareLead(leadId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res?.ran.length) void loadPanel()
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setPreparing(false)
      })
    return () => controller.abort()
  }, [leadId, loadPanel])

  useEffect(() => {
    if (!thread.notesThreadId) return
    const controller = new AbortController()
    fetchThread(thread.notesThreadId, controller.signal)
      .then((res) => !controller.signal.aborted && setNotes(res.ok ? res.data : emptyNotes(thread)))
      .catch(() => !controller.signal.aborted && setNotes(emptyNotes(thread)))
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per chat
  }, [thread.notesThreadId])

  const onNotesChange = (next: ThreadDetail) => {
    setNotes(next)
    // Details it saved (phone, email…) reach the cards, and the list moves the lead up.
    void loadPanel()
    props.onRefreshList()
  }

  function toggleAi() {
    startTransition(
      guardAction(async () => {
        const res = await setAiPausedAction({ id: thread.id, paused: !thread.aiPaused })
        if (!res.ok) return void toast.error(res.error)
        props.onChange({ ...thread, aiPaused: !thread.aiPaused })
      }),
    )
  }

  function research(approve: boolean) {
    startTransition(
      guardAction(async () => {
        const result = approve ? await approveLeadResearch(leadId) : await skipLeadResearch(leadId)
        if (!result.ok) return void toast.error(result.error)
        if (approve) toast.success('Researched', { description: result.note ?? 'Your WhatsApp AI uses it the next time they write.' })
        void loadPanel()
      }),
    )
  }

  const lead = panel?.lead ?? null
  const dossier = (lead?.research ?? null) as (WebResearchDossier & { playbookScore?: { overallScore?: number } }) | null
  const fit = dossier?.playbookScore?.overallScore ?? null
  const phone = lead?.phone?.trim() || null
  const theirCount = thread.messages.length
  const aiChannel = thread.channels.some((s) => s === 'whatsapp' || s === 'website' || s === 'offer')
  const approach = lead ? approachStatus(lead) : null
  const guideStatus = lead ? callGuideStatus(lead) : null
  const projectStatus = projectLinkStatus(panel?.projectPanel ?? null)
  const toggle = (next: Card) => (open: boolean) => setCard(open ? next : (current) => (current === next ? null : current))

  // What the chat opens with, like a first message: their number and where they stand, then the cards.
  const intro = !lead ? (
    <p className="text-(color:--chatcn-fg-subtle) flex items-center gap-2 text-sm">
      {panelError ?? (
        <>
          <Loader2 className="size-3.5 animate-spin" /> Loading {thread.title}…
        </>
      )}
    </p>
  ) : (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        {phone ? (
          <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={cardButton('primary')}>
            <Phone aria-hidden /> Call {phone}
          </a>
        ) : (
          <span className="text-(color:--chatcn-fg-subtle)">No phone yet. Type it below when you get it.</span>
        )}
        {lead.maps?.rating != null ? (
          <span>
            ★ {lead.maps.rating}
            {lead.maps.reviews != null ? <span className="text-(color:--chatcn-fg-subtle)"> ({lead.maps.reviews})</span> : null}
          </span>
        ) : null}
        {fit != null ? <span>Fit {fit}</span> : null}
        {preparing ? (
          <span className="text-(color:--chatcn-fg-subtle) inline-flex items-center gap-1.5">
            <Loader2 className="size-3 animate-spin" /> Reading their background
          </span>
        ) : null}
      </div>

      {lead.researchReview === 'WAITING' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p className="min-w-0 flex-1">They wrote on WhatsApp. Look them up, so your WhatsApp AI knows who it&rsquo;s talking to?</p>
          <button type="button" className={cardButton('ghost')} disabled={pending} onClick={() => research(false)}>
            Not now
          </button>
          <button type="button" className={cardButton('primary')} disabled={pending} onClick={() => research(true)}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Look them up
          </button>
        </div>
      ) : null}

      <ToolCall
        variant="card"
        name="approve_to_approach"
        title={lead.approach?.approvedAt ? 'Approach' : 'Approve to approach'}
        icon={<UserCheck />}
        state="output-available"
        statusLabel={
          <span className={cn(approach?.tone === 'missed' && 'text-(color:--chatcn-amber)', approach?.tone === 'done' && 'text-(color:--chatcn-green)')}>
            {approach?.text ?? 'Not approved yet'}
          </span>
        }
        open={card === 'approve'}
        onOpenChange={toggle('approve')}
      >
        <LeadApproach key={lead.approach?.approvedAt ?? 'new'} lead={lead} onChanged={() => void loadPanel()} />
      </ToolCall>

      <ToolCall
        variant="card"
        name="call_guide"
        title="Call guide"
        icon={<Headphones />}
        state="output-available"
        statusLabel={<span className={cn(guideStatus && 'text-(color:--chatcn-green)')}>{guideStatus ?? 'Not worked out yet'}</span>}
        open={card === 'guide'}
        onOpenChange={toggle('guide')}
      >
        {panel ? <LeadCallGuide key={`guide:${lead.id}`} lead={lead} guide={panel.callGuide} onChanged={() => void loadPanel()} /> : null}
      </ToolCall>

      {panel?.projectPanel ? (
        <ToolCall
          variant="card"
          name="send_a_project"
          title="Send a project"
          icon={<Send />}
          state="output-available"
          statusLabel={<span className={cn(projectStatus?.paid && 'text-(color:--chatcn-green)')}>{projectStatus?.text ?? 'No link yet'}</span>}
          open={card === 'project'}
          onOpenChange={toggle('project')}
        >
          <LeadProjectSend key={lead.id} lead={lead} panel={panel.projectPanel} onChanged={() => void loadPanel()} />
        </ToolCall>
      ) : null}
    </div>
  )

  return (
    <>
      <header className="border-border flex h-12 shrink-0 items-center gap-1 border-b pr-(--panel-x-space) pl-2 md:pl-4">
        {props.backButton}
        {showTheirs ? (
          <button
            type="button"
            onClick={() => setShowTheirs(false)}
            aria-label={`Back to ${thread.title}`}
            title="Back to the lead"
            className="text-muted-foreground hover:text-foreground hover:bg-muted grid size-8 shrink-0 place-items-center rounded-md"
          >
            <ArrowLeft className="size-4" />
          </button>
        ) : null}
        <div className="flex min-w-0 flex-1 items-center">
          <p className="min-w-0 truncate px-1 text-sm">
            <span className="font-medium">{thread.title}</span>
            <span className="text-muted-foreground">
              {showTheirs ? ' · Their messages' : ` · Lead · ${STATUS[thread.lead?.status ?? ''] ?? thread.lead?.status ?? ''}`}
            </span>
          </p>
          <Menu>
            <MenuTrigger
              aria-label="Lead actions"
              title="More"
              className="text-muted-foreground hover:text-foreground hover:bg-muted data-[popup-open]:bg-muted data-[popup-open]:text-foreground grid size-7 shrink-0 place-items-center rounded-md outline-none"
            >
              <ChevronDown className="size-4" />
            </MenuTrigger>
            <MenuContent align="start" className="w-52">
              <MenuItem onClick={() => setShowTheirs((current) => !current)}>
                <MessagesSquare />
                {showTheirs ? 'Back to the lead' : `Their messages${theirCount ? ` (${theirCount})` : ''}`}
              </MenuItem>
              <MenuSeparator />
              <MenuItem onClick={() => props.onPin(!props.pinned)}>
                <PinIcon />
                {props.pinned ? 'Unpin' : 'Pin'}
              </MenuItem>
              <MenuItem onClick={() => props.onArchive(!props.archived)}>
                {props.archived ? <ArchiveRestore /> : <Archive />}
                {props.archived ? 'Unarchive' : 'Archive'}
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                onClick={() => setConfirmDelete(true)}
                className="text-(color:--chatcn-red) [&>svg]:text-(color:--chatcn-red) data-[highlighted]:[&>svg]:text-(color:--chatcn-red)"
              >
                <Trash2Icon />
                Delete conversations
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
        {props.callMode && !showTheirs ? (
          <button type="button" onClick={props.onNextLead} className={cardButton('outline')}>
            Next lead <SkipForward aria-hidden />
          </button>
        ) : null}
        {aiChannel && showTheirs ? (
          <button
            type="button"
            disabled={pending}
            onClick={toggleAi}
            aria-label={thread.aiPaused ? 'Hand back to Chat AI' : 'Take over from Chat AI'}
            aria-pressed={thread.aiPaused}
            title={thread.aiPaused ? 'You are answering. Tap to hand the chat back to Chat AI.' : 'Chat AI is answering. Tap to take over and answer yourself.'}
            className="text-foreground hover:bg-muted grid size-9 place-items-center rounded-md transition-colors disabled:opacity-50"
          >
            {thread.aiPaused ? <BotOff className="size-4" /> : <Bot className="size-4" />}
          </button>
        ) : null}
      </header>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete every conversation with {thread.title}?</AlertDialogTitle>
            <AlertDialogDescription>
              Their chats and your AI chat about them are removed from STS for good. Nothing is unsent, and the lead itself stays in Lead → List.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={props.onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="flex min-h-0 flex-1 flex-col">
        {showTheirs ? (
          props.renderChat(thread, props.onChange)
        ) : notes ? (
          props.renderChat(notes, onNotesChange, intro)
        ) : (
          <div className="text-muted-foreground flex flex-1 items-center justify-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </div>
        )}
      </div>
    </>
  )
}
