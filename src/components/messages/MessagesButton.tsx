'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { nextLeadToCallAction } from '@/actions/leadWorkspace'
import { openMemoryReviewAction } from '@/actions/memoryReview'
import { CurvedPanel, MenuToggle } from '@/components/ui/curved-menu'
import type { InboxThread } from '@/lib/messages/inbox'
import type { PartnerAssistantInfo } from '@/lib/messages/inboxData'
import { MessageInbox } from './MessageInbox'
import { fetchInbox } from './inboxFetch'
import { CALL_NEXT_LEAD, MEMORY_REVIEW, NEW_PARTNER_CHAT, OPEN_MESSAGES_EVENT, WEBSITE_VISITORS } from './openMessages'

/** Leads "Call next lead" already opened in this browser tab: tapping again moves on. */
const CALLED_KEY = 'sts:called-leads'

function calledLeads(): string[] {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(CALLED_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** The query parameter a link uses to open the panel: `?inbox=1`, `?inbox=website`, or `?inbox=<conversation>`. */
const PARAM = 'inbox'

/**
 * Messages, top right on every page: a small purple button with the number of people waiting,
 * opening every conversation (WhatsApp, website, project chats, email) in a curved
 * panel. The AI only writes drafts there; the creator sends.
 */
export function MessagesButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const [startId, setStartId] = useState<string | null>(null)
  const [startNewChat, setStartNewChat] = useState(false)
  /** Opened on one kind of conversation (website visitors); bumps remount the list on that filter. */
  const [startFilter, setStartFilter] = useState<{ source: 'website'; at: number } | null>(null)
  const [data, setData] = useState<{
    threads: InboxThread[]
    canEmail: boolean
    partnerAssistant: PartnerAssistantInfo | null
    /** The creator's logo, drawn as the @sts bot. */
    logo?: string | null
  } | null>(null)
  const [waiting, setWaiting] = useState(0)
  /** The lead "Call next lead" opened (their call guide is ready); a new one remounts the inbox on it. */
  const [callLeadId, setCallLeadId] = useState<string | null>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const inboxParam = useSearchParams().get(PARAM)
  const openRef = useRef(open)
  openRef.current = open

  /** One list load at a time: a refresh asked for while one is running waits for it instead of piling up. */
  const loading = useRef<Promise<void> | null>(null)
  const load = useCallback(() => {
    loading.current ??= fetchInbox()
      .then((res) => {
        if (!res.ok) return
        setData(res.data)
        setWaiting(res.data.threads.filter((t) => t.needsReply).length)
      })
      .catch(() => {})
      .finally(() => {
        loading.current = null
      })
    return loading.current
  }, [])

  const callNext = useCallback(async () => {
    const skip = calledLeads()
    const res = await nextLeadToCallAction({ skip, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }).catch(() => null)
    if (!res?.ok) return void toast.error(res?.error ?? 'Could not pick a lead. Check your connection.')
    if (res.data.kind === 'setup') {
      toast.info('Add your leads first', { description: 'Connect where your leads come from, then Call next lead picks one for you.' })
      return router.push('/lead/import')
    }
    if (res.data.kind === 'none') {
      if (skip.length) window.sessionStorage.removeItem(CALLED_KEY)
      return void toast.info(skip.length ? 'That was the last lead for now' : 'No lead to call right now', {
        description: skip.length ? 'Tap again to start from the top.' : 'Find new leads in Lead → Intel, or approve some in Lead → Automation.',
      })
    }
    const leadId = res.data.leadId
    window.sessionStorage.setItem(CALLED_KEY, JSON.stringify([...skip.filter((id) => id !== leadId), leadId]))
    setStartNewChat(false)
    setStartFilter(null)
    setCallLeadId(leadId)
    setStartId(`lead:${leadId}`)
    setOpen(true)
  }, [router])

  const show = useCallback((threadId?: string | null) => {
    if (threadId === CALL_NEXT_LEAD) return void callNext()
    setCallLeadId(null)
    if (threadId === MEMORY_REVIEW) {
      // The chat is made (and the next memory asked) first, then it opens like any other.
      void openMemoryReviewAction()
        .then((res) => {
          if (!res.ok) return void toast.error(res.error)
          setStartNewChat(false)
          setStartFilter(null)
          setStartId(res.data.threadId)
          setOpen(true)
          void load()
        })
        .catch(() => toast.error('Could not open it. Check your connection.'))
      return
    }
    const newChat = threadId === NEW_PARTNER_CHAT
    const website = threadId === WEBSITE_VISITORS
    setStartNewChat(newChat)
    setStartFilter(website ? { source: 'website', at: Date.now() } : null)
    setStartId(threadId && threadId !== '1' && !newChat && !website ? threadId : null)
    setOpen(true)
  }, [callNext, load])

  // A link with ?inbox=… opens the panel (on load, and after moving to a page with one, like an old
  // /lead/<id> link). While the panel is open the inbox keeps the parameter on the open chat itself.
  useEffect(() => {
    if (inboxParam && !openRef.current) show(inboxParam)
  }, [inboxParam, show])

  // Other parts of the app open it with openMessages().
  useEffect(() => {
    void load()
    const onOpen = (event: Event) => show((event as CustomEvent<string | undefined>).detail ?? null)
    window.addEventListener(OPEN_MESSAGES_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_MESSAGES_EVENT, onOpen)
  }, [load, show])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  function close() {
    setOpen(false)
    const url = new URL(window.location.href)
    if (url.searchParams.has(PARAM)) {
      url.searchParams.delete(PARAM)
      window.history.replaceState(window.history.state, '', url)
    }
    void load()
  }

  return (
    <>
      <MenuToggle
        ref={toggleRef}
        active={open}
        onClick={() => (open ? close() : show(null))}
        label={waiting ? `Messages, ${waiting} waiting for you` : 'Messages'}
        className={className}
      />

      <CurvedPanel open={open} onClose={close} title="Messages" anchor={toggleRef}>
        {data ? (
          <MessageInbox
            key={callLeadId ? `call:${callLeadId}` : (startFilter?.at ?? 'inbox')}
            callLeadId={callLeadId}
            initialFilter={startFilter?.source}
            threads={data.threads}
            canEmail={data.canEmail}
            partnerAssistant={data.partnerAssistant}
            logo={data.logo ?? null}
            onRefresh={() => void load()}
            initialOpenId={startId}
            startNewChat={startNewChat}
            urlParam={PARAM}
            className="h-full min-h-0"
          />
        ) : (
          <div className="text-muted-foreground flex h-full items-center justify-center">
            <Loader2 className="size-4 animate-spin" aria-label="Loading conversations" />
          </div>
        )}
      </CurvedPanel>
    </>
  )
}
