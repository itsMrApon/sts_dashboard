'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState, useTransition, type ReactNode } from 'react'
import { formatDistanceToNow } from 'date-fns'
import {
  AlarmClock,
  BadgeDollarSign,
  BrainCircuit,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Globe2,
  MessageCircleQuestion,
  PenLine,
  Phone,
  Radio,
  ShieldCheck,
  Sparkles,
  Star,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'
import { approveAgentRequests, denyAgentRequests, revokeAgentToolGrant } from '@/actions/agentRequests'
import { deleteScheduleAction, runScheduleNowAction, setScheduleEnabledAction } from '@/actions/aiSchedules'
import { getCreatorNotifications } from '@/actions/notifications'
import { setWhatsAppAi } from '@/actions/whatsapp'
import { callNextLead, openMessages } from '@/components/messages/openMessages'
import PackagesDialog from '@/components/ReusableComponent/PlatformPackages/PackagesDialog'
import PurpleIcon from '@/components/ReusableComponent/PurpleIcon'
import { Button } from '@/components/ui/button'
import { EmailDraft, type DraftContact } from '@/components/ui/email-draft'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { guardAction } from '@/lib/clientActionErrors'
import type { AlwaysAllowed, ChangeApproval, CreatorNotification, CreatorNotifications, EmailApproval, NotificationIcon } from '@/lib/notifications/creatorNotifications'
import type { ScheduleView } from '@/lib/operator/schedules'
import type { WhatsAppAiState } from '@/lib/whatsapp/connection'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

/** When the creator last opened the panel, per device: "New" items after it count as unread. */
const SEEN_KEY = 'sts:notifications:seen'
const REFRESH_MS = 2 * 60 * 1000

const ICONS: Record<NotificationIcon, LucideIcon> = {
  draft: PenLine,
  review: Star,
  question: MessageCircleQuestion,
  memory: BrainCircuit,
  website: Globe2,
  live: Radio,
  calendar: CalendarClock,
  sale: BadgeDollarSign,
  lead: UserPlus,
  form: ClipboardList,
  schedule: AlarmClock,
}

const ICON_TONE: Record<NotificationIcon, string> = {
  draft: 'bg-violet-500/15 text-violet-300',
  review: 'bg-amber-500/15 text-amber-300',
  question: 'bg-sky-500/15 text-sky-300',
  memory: 'bg-violet-500/15 text-violet-300',
  website: 'bg-orange-500/15 text-orange-300',
  live: 'bg-red-500/20 text-red-300',
  calendar: 'bg-sky-500/15 text-sky-300',
  sale: 'bg-emerald-500/15 text-emerald-300',
  lead: 'bg-violet-500/15 text-violet-300',
  form: 'bg-teal-500/15 text-teal-300',
  schedule: 'bg-violet-500/15 text-violet-300',
}

function readSeen(): number {
  try {
    return Number(window.localStorage.getItem(SEEN_KEY)) || 0
  } catch {
    return 0
  }
}

function writeSeen(time: number) {
  try {
    window.localStorage.setItem(SEEN_KEY, String(time))
  } catch {
    // Private mode or blocked storage: the badge just counts everything again next time.
  }
}

const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true })

/** "Acme Co <hi@acme.co>" → a contact for the email card. */
function contactFrom(to: string): DraftContact {
  const match = to.match(/^(.*?)\s*<([^>]+)>\s*$/)
  if (match) return { name: match[1]!.trim() || match[2]!, email: match[2]!.trim() }
  return { name: to, email: to.includes('@') ? to : '' }
}

function whenLabel(item: CreatorNotification): string {
  if (item.icon === 'live') return 'Live now'
  const start = new Date(item.at).getTime()
  return start > Date.now() ? `Starts ${ago(item.at)}` : `Started ${ago(item.at)}`
}

/**
 * The STS button: every creator's notification centre. It shows what needs them (approvals from
 * their AI agent, drafts, reviews, questions, website setup), what is coming up (webinars) and what
 * happened lately (sales, leads per product, form requests); free-plan creators also get Subscribe.
 */
export function NotificationCenter({ logo, subscribed }: { logo: ReactNode; subscribed: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [plansOpen, setPlansOpen] = useState(false)
  const [data, setData] = useState<CreatorNotifications | null>(null)
  const [seen, setSeen] = useState(0)
  // What counted as unread when the panel opened, so the dots stay while it is open.
  const [seenAtOpen, setSeenAtOpen] = useState(0)
  const [, startLoading] = useTransition()

  const load = useCallback(() => {
    startLoading(async () => {
      try {
        const next = await getCreatorNotifications()
        if (next) setData(next)
      } catch {
        // A failed refresh keeps the last feed; the next tick or focus tries again.
      }
    })
  }, [])

  useEffect(() => {
    setSeen(readSeen())
    load()

    const timer = window.setInterval(load, REFRESH_MS)
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  // ?notifications=1 opens the panel: the link the AI agent gives the creator, and in-app links
  // (e.g. a pending lead match in Lead → Automation). The parameter is removed once it has opened.
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const wantsOpen = searchParams.has('notifications')
  useEffect(() => {
    if (!wantsOpen) return
    setOpen(true)
    setSeenAtOpen(readSeen())
    const rest = new URLSearchParams(searchParams.toString())
    rest.delete('notifications')
    router.replace(rest.size ? `${pathname}?${rest.toString()}` : pathname, { scroll: false })
  }, [wantsOpen, searchParams, pathname, router])

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      setSeenAtOpen(seen)
      load()
    } else {
      const now = Date.now()
      writeSeen(now)
      setSeen(now)
    }
  }

  const fresh = useMemo(() => (data?.items ?? []).filter((item) => item.section === 'new' && new Date(item.at).getTime() > seen), [data, seen])
  const liveNow = (data?.items ?? []).some((item) => item.icon === 'live')
  const badge = (data?.needsCount ?? 0) + fresh.length

  const go = (item: CreatorNotification) => {
    setOpen(false)
    if (item.opensMessages) openMessages(item.threadId)
    else if (item.href) router.push(item.href)
  }

  const dropApproval = (id: string) =>
    setData((current) =>
      current
        ? {
            ...current,
            emailApprovals: current.emailApprovals.filter((a) => a.id !== id),
            changeApprovals: current.changeApprovals.filter((a) => a.id !== id),
            needsCount: Math.max(0, current.needsCount - 1),
          }
        : current,
    )

  const needs = (data?.items ?? []).filter((item) => item.section === 'needs')
  const soon = (data?.items ?? []).filter((item) => item.section === 'soon')
  const recent = (data?.items ?? []).filter((item) => item.section === 'new').sort((a, b) => b.at.localeCompare(a.at))
  const approvals = (data?.emailApprovals.length ?? 0) + (data?.changeApprovals.length ?? 0)
  const nothing = data && !approvals && !needs.length && !soon.length && !recent.length && !data.schedules.length

  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={[
              badge > 0 ? `Notifications: ${badge} new` : 'Notifications',
              data?.whatsAppAi ? (data.whatsAppAi.answering ? 'AI answering WhatsApp' : 'AI paused on WhatsApp') : null,
            ]
              .filter(Boolean)
              .join(', ')}
            className="focus-visible:ring-primary relative flex rounded-md transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:outline-none"
          >
            <PurpleIcon className="flex">{logo}</PurpleIcon>
            {badge > 0 ? (
              <span
                aria-hidden
                className={cn(
                  'ring-background absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white tabular-nums ring-2',
                  liveNow ? 'bg-red-500' : 'bg-violet-600',
                )}
              >
                {badge > 99 ? '99+' : badge}
              </span>
            ) : !subscribed ? (
              // Free plan and nothing else: the small dot that used to say "Subscribe".
              <span aria-hidden className="ring-background absolute -top-1 -right-1 size-2.5 rounded-full bg-violet-500 ring-2" />
            ) : null}
            {data?.whatsAppAi ? (
              // The AI on WhatsApp: green while it answers, amber while it is paused or off.
              <span
                aria-hidden
                className={cn(
                  'ring-background absolute -right-1 -bottom-1 size-2.5 rounded-full ring-2',
                  data.whatsAppAi.answering ? 'bg-emerald-400' : 'bg-amber-400',
                )}
              />
            ) : null}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" sideOffset={10} className="w-[min(440px,calc(100vw-24px))] p-0">
          <div className="flex max-h-[min(78vh,720px)] flex-col">
            <div className="border-border flex items-end justify-between gap-3 border-b px-4 pt-4 pb-3">
              <div>
                <p className="text-base font-semibold tracking-tight">Notifications</p>
                <p className="text-muted-foreground text-xs">
                  {!data ? 'Loading…' : data.needsCount > 0 ? `${data.needsCount} ${data.needsCount === 1 ? 'thing needs' : 'things need'} you` : 'Nothing waiting on you'}
                </p>
              </div>
              <Link href="/lead/automation" onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline">
                Lead automation
              </Link>
            </div>

            {/* One tap to start calling: Messages opens on the lead to call now, call guide ready. */}
            <div className="border-border border-b px-3 py-2.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  callNextLead()
                }}
                className="bg-foreground text-background flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium"
              >
                <Phone className="size-4" /> Call next lead
              </button>
            </div>

            {data?.whatsAppAi ? (
              <AiStatusRow
                state={data.whatsAppAi}
                onChange={(whatsAppAi) => setData((current) => (current ? { ...current, whatsAppAi } : current))}
              />
            ) : null}

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
              {!data ? (
                <div className="space-y-2" aria-hidden>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="bg-muted h-14 animate-pulse rounded-xl" />
                  ))}
                </div>
              ) : nothing ? (
                <div className="flex flex-col items-center gap-1 py-8 text-center">
                  <p className="text-sm font-medium">You’re all caught up</p>
                  <p className="text-muted-foreground max-w-[16rem] text-xs">New sales, leads, reviews and anything your AI needs you to check will show up here.</p>
                </div>
              ) : (
                <div className="space-y-5">
                  {approvals > 0 || needs.length > 0 ? (
                    <Section title="Needs you">
                      {data.emailApprovals.map((approval) => (
                        <EmailApprovalCard key={approval.id} approval={approval} onDone={() => { dropApproval(approval.id); router.refresh() }} />
                      ))}
                      {data.changeApprovals.map((approval) => (
                        <ChangeApprovalRow key={approval.id} approval={approval} onDone={() => { dropApproval(approval.id); router.refresh() }} />
                      ))}
                      {needs.map((item) => (
                        <ItemRow key={item.id} item={item} meta={item.icon === 'draft' || item.icon === 'website' ? undefined : ago(item.at)} onOpen={() => go(item)} />
                      ))}
                    </Section>
                  ) : null}

                  {soon.length > 0 ? (
                    <Section title="Coming up">
                      {soon.map((item) => (
                        <ItemRow key={item.id} item={item} meta={whenLabel(item)} onOpen={() => go(item)} />
                      ))}
                    </Section>
                  ) : null}

                  {recent.length > 0 ? (
                    <Section title="New">
                      {recent.map((item) => (
                        <ItemRow key={item.id} item={item} meta={ago(item.at)} unread={new Date(item.at).getTime() > seenAtOpen} onOpen={() => go(item)} />
                      ))}
                    </Section>
                  ) : null}
                </div>
              )}

              {data && data.schedules.length > 0 ? (
                <ScheduledJobs
                  schedules={data.schedules}
                  onOpenChat={(threadId) => {
                    setOpen(false)
                    openMessages(threadId)
                  }}
                  onChanged={(next, removedId) =>
                    setData((current) =>
                      current
                        ? {
                            ...current,
                            schedules: removedId
                              ? current.schedules.filter((row) => row.id !== removedId)
                              : current.schedules.map((row) => (next && row.id === next.id ? next : row)),
                          }
                        : current,
                    )
                  }
                  onRan={load}
                />
              ) : null}

              {data && data.alwaysAllowed.length > 0 ? (
                <AlwaysAllowedList
                  grants={data.alwaysAllowed}
                  onRemoved={(id) => setData((current) => (current ? { ...current, alwaysAllowed: current.alwaysAllowed.filter((g) => g.id !== id) } : current))}
                />
              ) : null}

              {!subscribed ? (
                <div className="border-border bg-muted/40 mt-5 flex flex-col gap-3 rounded-xl border p-3">
                  <div className="space-y-1">
                    <p className="text-sm font-medium">You&apos;re on the free plan</p>
                    <p className="text-muted-foreground text-xs">
                      Your own Gemini key runs everything for free. A plan adds the stronger AI keys and the add-on modules.
                    </p>
                  </div>
                  <Button
                    className="w-full"
                    onClick={() => {
                      setOpen(false)
                      setPlansOpen(true)
                    }}
                  >
                    <Sparkles className="h-4 w-4" />
                    Subscribe
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {!subscribed ? <PackagesDialog open={plansOpen} onOpenChange={setPlansOpen} /> : null}
    </>
  )
}

/** The next 9:00 on this device's clock (today if it is still before 9). */
function nextNineAm(now = new Date()): Date {
  const at = new Date(now)
  at.setHours(9, 0, 0, 0)
  if (at <= now) at.setDate(at.getDate() + 1)
  return at
}

function clock(iso: string): string {
  const at = new Date(iso)
  const sameDay = at.toDateString() === new Date().toDateString()
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return sameDay ? time : `${at.toLocaleDateString([], { weekday: 'short' })} ${time}`
}

/**
 * The one AI switch: whether the AI answers WhatsApp now. Pause for an hour, until 9 am, or until
 * turned on again; Resume answers again. Chats the creator answers themselves are theirs anyway.
 */
function AiStatusRow({ state, onChange }: { state: WhatsAppAiState; onChange: (next: WhatsAppAiState) => void }) {
  const [choosing, setChoosing] = useState(false)
  const [pending, startPending] = useTransition()

  const apply = (input: Parameters<typeof setWhatsAppAi>[0], next: WhatsAppAiState) =>
    startPending(
      guardAction(async () => {
        const result = await setWhatsAppAi(input)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setChoosing(false)
        onChange(next)
      }),
    )

  const pauseUntil = (until: Date) => apply({ mode: 'until', until: until.toISOString() }, { answering: false, pausedUntil: until.toISOString() })
  const label = state.answering
    ? 'AI is answering WhatsApp'
    : state.pausedUntil
      ? `AI paused until ${clock(state.pausedUntil)}`
      : 'AI is off on WhatsApp'

  return (
    <div className="border-border border-b px-4 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <span aria-hidden className={cn('size-2 shrink-0 rounded-full', state.answering ? 'bg-emerald-400' : 'bg-amber-400')} />
          <span className="truncate">{label}</span>
        </p>
        {state.answering ? (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={pending} aria-expanded={choosing} onClick={() => setChoosing((open) => !open)}>
            Pause
          </Button>
        ) : (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={pending} onClick={() => apply({ mode: 'on' }, { answering: true, pausedUntil: null })}>
            Resume
          </Button>
        )}
      </div>
      {state.answering && choosing ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={pending} onClick={() => pauseUntil(new Date(Date.now() + 60 * 60 * 1000))}>
            1 hour
          </Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={pending} onClick={() => pauseUntil(nextNineAm())}>
            Until 9 am
          </Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={pending} onClick={() => apply({ mode: 'off' }, { answering: false, pausedUntil: null })}>
            Until I turn it on
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-muted-foreground px-1 font-mono text-[11px] tracking-[0.14em] uppercase">{title}</h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  )
}

function ItemRow({ item, meta, unread, onOpen }: { item: CreatorNotification; meta?: string; unread?: boolean; onOpen: () => void }) {
  const Icon = ICONS[item.icon]
  return (
    <button
      type="button"
      onClick={onOpen}
      className="hover:bg-muted/60 focus-visible:ring-ring/50 flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg', ICON_TONE[item.icon])}>
        <Icon className={cn('h-4 w-4', item.icon === 'live' && 'animate-pulse')} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          {/* Product names and customer names stay exactly as written (Bangla included). */}
          <span className="truncate text-sm font-medium" dir="auto">
            {item.title}
          </span>
          {unread ? <span aria-label="new" className="size-1.5 shrink-0 rounded-full bg-violet-400" /> : null}
        </span>
        {item.detail ? (
          <span className="text-muted-foreground line-clamp-2 text-xs" dir="auto">
            {item.detail}
          </span>
        ) : null}
        {meta ? <span className="text-muted-foreground/80 mt-0.5 block text-[11px]">{meta}</span> : null}
      </span>
      <ChevronRight className="text-muted-foreground mt-2 h-4 w-4 shrink-0" aria-hidden />
    </button>
  )
}

/** "Fri 4 Dec, 08:00" in the job's own time zone. */
function nextRunLabel(schedule: ScheduleView): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: schedule.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(schedule.nextRunAt),
  )
}

/**
 * Jobs the creator set with /ai ("every weekday at 8, tell me who is waiting"). Each run posts its
 * answer in the job's chat in Messages and shows under New; here they run one now, pause or stop it.
 */
function ScheduledJobs({
  schedules,
  onOpenChat,
  onChanged,
  onRan,
}: {
  schedules: ScheduleView[]
  onOpenChat: (threadId: string) => void
  onChanged: (next: ScheduleView | null, removedId?: string) => void
  onRan: () => void
}) {
  return (
    <section className="mt-5 space-y-2">
      <div className="px-1">
        <h3 className="text-muted-foreground font-mono text-[11px] tracking-[0.14em] uppercase">Scheduled jobs</h3>
        <p className="text-muted-foreground mt-1 text-xs">Things you asked @sts to do on a schedule. Each answer goes to the job’s chat in Messages.</p>
      </div>
      <div className="space-y-1.5">
        {schedules.map((schedule) => (
          <ScheduledJobRow key={schedule.id} schedule={schedule} onOpenChat={onOpenChat} onChanged={onChanged} onRan={onRan} />
        ))}
      </div>
    </section>
  )
}

function ScheduledJobRow({
  schedule,
  onOpenChat,
  onChanged,
  onRan,
}: {
  schedule: ScheduleView
  onOpenChat: (threadId: string) => void
  onChanged: (next: ScheduleView | null, removedId?: string) => void
  onRan: () => void
}) {
  const [busy, startTransition] = useTransition()
  const [running, setRunning] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)

  const runNow = () => {
    setRunning(true)
    startTransition(
      guardAction(async () => {
        try {
          const res = await runScheduleNowAction({ id: schedule.id })
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          if (res.data.schedule) onChanged(res.data.schedule)
          onRan()
          toast.success(`“${schedule.title}” ran`, {
            description: 'Its answer is in Messages.',
            action: { label: 'Open', onClick: () => onOpenChat(res.data.threadId) },
          })
        } finally {
          setRunning(false)
        }
      }),
    )
  }

  const toggle = () =>
    startTransition(
      guardAction(async () => {
        const res = await setScheduleEnabledAction({ id: schedule.id, enabled: !schedule.enabled })
        if (!res.ok) toast.error(res.error)
        else onChanged(res.data)
      }),
    )

  const stop = () =>
    startTransition(
      guardAction(async () => {
        const res = await deleteScheduleAction({ id: schedule.id })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        onChanged(null, schedule.id)
        toast.success('Job stopped', { description: 'Its chat and past answers stay in Messages.' })
      }),
    )

  const status = !schedule.enabled ? 'Paused' : `Next: ${nextRunLabel(schedule)}`

  return (
    <div className="border-border bg-muted/30 rounded-xl border p-3">
      <div className="flex items-start gap-3">
        <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg', schedule.enabled ? ICON_TONE.schedule : 'bg-muted text-muted-foreground')}>
          <AlarmClock className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          {schedule.threadId ? (
            <button type="button" onClick={() => onOpenChat(schedule.threadId!)} className="max-w-full truncate text-left text-sm font-medium hover:underline" dir="auto">
              {schedule.title}
            </button>
          ) : (
            <p className="truncate text-sm font-medium" dir="auto">
              {schedule.title}
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            {schedule.when} ({schedule.timezone}) · {status}
          </p>
          {schedule.lastError ? <p className="mt-0.5 text-xs text-rose-400">Last run failed: {schedule.lastError}</p> : null}
        </div>
      </div>
      <div className="mt-2 flex justify-end gap-1.5">
        {confirmStop ? (
          <>
            <span className="text-muted-foreground mr-auto self-center pl-11 text-xs">Stop this job for good?</span>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmStop(false)}>
              Keep
            </Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={stop}>
              Stop job
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmStop(true)} title="Delete this job. Its chat stays in Messages.">
              Stop
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={toggle} title={schedule.enabled ? 'Skip runs until you resume it' : 'Run on schedule again'}>
              {schedule.enabled ? 'Pause' : 'Resume'}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={runNow} title="Do the job once now, without waiting for its time">
              {running ? 'Running…' : 'Run now'}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

/** A lead match: the AI's email, editable; Approve puts it in Messages as a draft for the creator to send. */
function EmailApprovalCard({ approval, onDone }: { approval: EmailApproval; onDone: () => void }) {
  const contact = contactFrom(approval.to)
  return (
    <EmailDraft
      className="max-w-none"
      reference={approval.offer ? `Lead match · ${approval.offer}` : 'Lead match'}
      account={approval.why || undefined}
      status="Needs you"
      agent={`${approval.agent} · ${ago(approval.at)}`}
      contacts={[contact]}
      subject={approval.subject}
      tones={[{ id: 'agent', label: 'As written', body: () => approval.body }]}
      labels={{
        send: 'Approve',
        sending: 'Approving',
        discard: 'Deny',
        discarded: 'Denied. Your agent won’t send it.',
        sent: () => 'Approved. It’s waiting in Messages for you to send.',
        ready: 'Waiting for approval',
      }}
      onSend={async ({ subject, body }) => {
        const result = await approveAgentRequests({ ids: [approval.id], scope: 'once', edits: { id: approval.id, subject, body } })
        if (!result.ok) {
          toast.error(result.error)
          throw new Error(result.error)
        }
        const outcome = result.data[0]
        if (!outcome || outcome.status !== 'APPLIED') {
          const error = outcome?.error ?? 'Could not approve it.'
          toast.error(error)
          throw new Error(error)
        }
        // Keep the receipt on screen a moment before the card leaves the list.
        window.setTimeout(onDone, 2500)
      }}
      onDiscard={async () => {
        const result = await denyAgentRequests({ ids: [approval.id] })
        if (!result.ok) {
          toast.error(result.error)
          throw new Error(result.error)
        }
        window.setTimeout(onDone, 2000)
      }}
    />
  )
}

/** Any other change the agent asked for: one line, its preview, Allow / Deny. */
function ChangeApprovalRow({ approval, onDone }: { approval: ChangeApproval; onDone: () => void }) {
  const [busy, startTransition] = useTransition()
  const act = (allow: boolean, always = false) =>
    startTransition(
      guardAction(async () => {
        if (allow) {
          const result = await approveAgentRequests({ ids: [approval.id], scope: always ? 'always' : 'once' })
          const outcome = result.ok ? result.data[0] : null
          if (!result.ok) toast.error(result.error)
          else if (outcome?.status !== 'APPLIED') toast.error(outcome?.error ?? 'Could not apply it.')
          else {
            toast.success('Done', { description: always ? 'It won’t ask for this kind of change again.' : undefined })
            onDone()
          }
        } else {
          const result = await denyAgentRequests({ ids: [approval.id] })
          if (!result.ok) toast.error(result.error)
          else {
            toast.info('Denied')
            onDone()
          }
        }
      }),
    )

  return (
    <div className="border-border bg-muted/30 space-y-2 rounded-xl border p-3">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
          <ShieldCheck className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium" dir="auto">
            {approval.title}
            {approval.detail ? <span className="text-muted-foreground font-normal"> · {approval.detail}</span> : null}
          </p>
          {approval.preview ? (
            <p className="text-muted-foreground mt-1 line-clamp-3 text-xs whitespace-pre-wrap" dir="auto">
              {approval.preview}
            </p>
          ) : null}
          <p className="text-muted-foreground/80 mt-1 text-[11px]">
            {approval.agent} · {ago(approval.at)}
          </p>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(false)}>
          Deny
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => act(true, true)} title="Allow this and every future change of this kind">
          Always allow
        </Button>
        <Button size="sm" disabled={busy} onClick={() => act(true)}>
          Allow
        </Button>
      </div>
    </div>
  )
}

/**
 * The kinds of change the creator said "Always allow" to, so their agent makes them without asking.
 * Folded away at the bottom: it is rarely needed, and removing one means the next one asks again.
 */
function AlwaysAllowedList({ grants, onRemoved }: { grants: AlwaysAllowed[]; onRemoved: (id: string) => void }) {
  const [busy, startTransition] = useTransition()
  const remove = (grant: AlwaysAllowed) =>
    startTransition(
      guardAction(async () => {
        const result = await revokeAgentToolGrant({ id: grant.id })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success('It will ask again', { description: grant.label })
        onRemoved(grant.id)
      }),
    )

  return (
    <details className="group border-border mt-5 rounded-xl border">
      <summary className="hover:bg-muted/40 flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="text-muted-foreground h-4 w-4" aria-hidden />
          Always allowed
          <span className="text-muted-foreground text-xs tabular-nums">{grants.length}</span>
        </span>
        <ChevronRight className="text-muted-foreground h-4 w-4 transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <div className="border-border border-t px-3 pt-2 pb-3">
        <p className="text-muted-foreground mb-2 text-xs">Your AI makes these changes without asking. Remove one to be asked again.</p>
        <ul className="space-y-1">
          {grants.map((grant) => (
            <li key={grant.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{grant.label}</span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => remove(grant)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  )
}
