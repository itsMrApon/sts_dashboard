'use client'

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import {
  Archive,
  ArchiveRestore,
  Bot,
  BotOff,
  ChevronDown,
  Headphones,
  Loader2,
  Mail,
  Phone,
  Send,
  SkipForward,
  UserCheck,
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { isDeliverableEmail } from '@/lib/email/deliverable'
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
import type { SuggestedPrompt } from '@/components/ui/streaming-text'
import { LeadApproach, approachStatus } from '@/app/(protectedRoutes)/lead/_components/LeadApproach'
import { LeadCallGuide, callGuideStatus } from '@/app/(protectedRoutes)/lead/_components/LeadCallGuide'
import { LeadProjectSend, projectLinkStatus } from '@/app/(protectedRoutes)/lead/_components/LeadProjectSend'
import { cardButton } from './leadCardStyles'

/**
 * A lead in Messages (this replaced the lead page): one timeline with everything about them, their
 * messages on every channel and your private chat about them (Note habits, @sts questions and its
 * answers). The box sends where its mode list says. Their number, email and the three cards
 * (Approve to approach, Call guide, Send a project) are in the ▾ menu and under sts's answers.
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
  /** The conversation view without its own header: their messages with your private chat in it; `followUps` under sts's latest answer. */
  renderChat: (
    thread: ThreadDetail,
    onChange: (next: ThreadDetail) => void,
    lead: { privateChat: ThreadDetail; onPrivateChange: (next: ThreadDetail) => void; followUps: LeadFollowUps },
  ) => ReactNode
}

/** What a lead's chat offers under its latest answer: their cards, and the one picked (open there). */
export type LeadFollowUps = { items: SuggestedPrompt[]; onPick: (id: string) => void; openCard: ReactNode }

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
  const [card, setCard] = useState<Card | null>(props.callMode ? 'guide' : null)
  const [panel, setPanel] = useState<LeadPanelData | null>(null)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [notes, setNotes] = useState<ThreadDetail | null>(thread.notesThreadId ? null : emptyNotes(thread))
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
    prepareLead(leadId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res?.ran.length) void loadPanel()
      })
      .catch(() => {})
    return () => controller.abort()
  }, [leadId, loadPanel])

  // Set once a habit or @sts answer came back: newer than any load still on its way.
  const notesTouched = useRef(false)
  useEffect(() => {
    if (!thread.notesThreadId) return
    const controller = new AbortController()
    const settle = (next: ThreadDetail) => !controller.signal.aborted && !notesTouched.current && setNotes(next)
    fetchThread(thread.notesThreadId, controller.signal)
      .then((res) => settle(res.ok ? res.data : emptyNotes(thread)))
      .catch(() => settle(emptyNotes(thread)))
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per chat
  }, [thread.notesThreadId])

  const onNotesChange = (next: ThreadDetail) => {
    notesTouched.current = true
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
  // The thread carries their phone and email, so they show at once; the panel's copy wins once it loads.
  const phone = (lead ? lead.phone?.trim() : thread.phone) || null
  // Only a real inbox: imports and WhatsApp-only leads carry made-up addresses (…@business.local).
  const email = [lead?.email?.trim(), thread.email].find((value) => isDeliverableEmail(value)) ?? null
  const aiChannel = thread.channels.some((s) => s === 'whatsapp' || s === 'website' || s === 'offer')
  const approach = lead ? approachStatus(lead) : null
  const guideStatus = lead ? callGuideStatus(lead) : null
  const projectStatus = projectLinkStatus(panel?.projectPanel ?? null)
  const toggle = (next: Card) => (open: boolean) => setCard(open ? next : (current) => (current === next ? null : current))
  const waitingForPanel = (
    <p className="text-(color:--chatcn-fg-subtle) flex items-center gap-2 text-sm">
      {panelError ?? (
        <>
          <Loader2 className="size-3.5 animate-spin" /> Loading…
        </>
      )}
    </p>
  )

  const openCard =
    card === 'approve' ? (
      <ToolCall
        variant="card"
        name="approve_to_approach"
        title={lead?.approach?.approvedAt ? 'Approach' : 'Approve to approach'}
        icon={<UserCheck />}
        state="output-available"
        statusLabel={
          <span className={cn(approach?.tone === 'missed' && 'text-(color:--chatcn-amber)', approach?.tone === 'done' && 'text-(color:--chatcn-green)')}>
            {approach?.text ?? 'Not approved yet'}
          </span>
        }
        open
        onOpenChange={toggle('approve')}
      >
        {lead ? <LeadApproach key={lead.approach?.approvedAt ?? 'new'} lead={lead} onChanged={() => void loadPanel()} /> : waitingForPanel}
      </ToolCall>
    ) : card === 'guide' ? (
      <ToolCall
        variant="card"
        name="call_guide"
        title="Call guide"
        icon={<Headphones />}
        state="output-available"
        statusLabel={<span className={cn(guideStatus && 'text-(color:--chatcn-green)')}>{guideStatus ?? 'Not worked out yet'}</span>}
        open
        onOpenChange={toggle('guide')}
      >
        {lead && panel ? <LeadCallGuide key={`guide:${lead.id}`} lead={lead} guide={panel.callGuide} onChanged={() => void loadPanel()} /> : waitingForPanel}
      </ToolCall>
    ) : card === 'project' ? (
      <ToolCall
        variant="card"
        name="send_a_project"
        title="Send a project"
        icon={<Send />}
        state="output-available"
        statusLabel={<span className={cn(projectStatus?.paid && 'text-(color:--chatcn-green)')}>{projectStatus?.text ?? 'No link yet'}</span>}
        open
        onOpenChange={toggle('project')}
      >
        {lead && panel?.projectPanel ? (
          <LeadProjectSend key={lead.id} lead={lead} panel={panel.projectPanel} onChanged={() => void loadPanel()} />
        ) : panel ? (
          <p className="text-(color:--chatcn-fg-subtle) text-sm">Could not load your projects. Close this and try again.</p>
        ) : (
          waitingForPanel
        )}
      </ToolCall>
    ) : null

  const followUps: LeadFollowUps = {
    items: [
      // A WhatsApp lead waits for your OK before it is researched.
      ...(lead?.researchReview === 'WAITING' && !pending ? [{ id: 'research', label: 'Look them up (they wrote on WhatsApp)' }] : []),
      { id: 'approve', label: lead?.approach?.approvedAt ? 'Approach' : 'Approve to approach' },
      { id: 'guide', label: 'Call guide' },
      { id: 'project', label: 'Send a project' },
    ],
    onPick: (id) => {
      if (id === 'research') return research(true)
      if (id === 'approve' || id === 'guide' || id === 'project') toggle(id)(card !== id)
    },
    openCard: openCard ? <div className="mb-1">{openCard}</div> : null,
  }

  return (
    <>
      <header className="border-border flex h-12 shrink-0 items-center gap-1 border-b pr-(--panel-x-space) pl-2 md:pl-4">
        {props.backButton}
        <div className="flex min-w-0 flex-1 items-center">
          <p className="min-w-0 truncate px-1 text-sm">
            <span className="font-medium">{thread.title}</span>
            <span className="text-muted-foreground">{` · Lead · ${STATUS[thread.lead?.status ?? ''] ?? thread.lead?.status ?? ''}`}</span>
          </p>
          <Menu>
            <MenuTrigger
              aria-label="Lead actions"
              title="More"
              className="text-muted-foreground hover:text-foreground hover:bg-muted data-[popup-open]:bg-muted data-[popup-open]:text-foreground grid size-7 shrink-0 place-items-center rounded-md outline-none"
            >
              <ChevronDown className="size-4" />
            </MenuTrigger>
            <MenuContent align="start" className="w-60">
              {/* How to reach them: a phone call, an email from your own mail app. */}
              {phone ? (
                <MenuItem render={<a href={`tel:${phone.replace(/[^\d+]/g, '')}`} />}>
                  <Phone />
                  <span className="truncate">{phone}</span>
                </MenuItem>
              ) : null}
              {email ? (
                <MenuItem render={<a href={`mailto:${email}`} />}>
                  <Mail />
                  <span className="truncate">{email}</span>
                </MenuItem>
              ) : null}
              {!phone && !email ? <MenuItem disabled>No phone or email yet</MenuItem> : null}
              <MenuSeparator />
              {/* The cards are follow-ups under each answer; here too, for a chat with no answer yet. */}
              {followUps.items.map((item) => (
                <MenuItem key={item.id} onClick={() => followUps.onPick(item.id)}>
                  {item.id === 'guide' ? <Headphones /> : item.id === 'project' ? <Send /> : <UserCheck />}
                  {item.label}
                </MenuItem>
              ))}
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
        {props.callMode ? (
          <button type="button" onClick={props.onNextLead} className={cardButton('outline')}>
            Next lead <SkipForward aria-hidden />
          </button>
        ) : null}
        {aiChannel ? (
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
        {/* Their messages show at once; your private chat joins the timeline when it has loaded. */}
        {props.renderChat(thread, props.onChange, { privateChat: notes ?? emptyNotes(thread), onPrivateChange: onNotesChange, followUps })}
      </div>
    </>
  )
}
