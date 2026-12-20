'use client'

import { openLeadIntegration } from '../leadIntegrationLinks'
import Link from 'next/link'
import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/lib/toast'
import {
  ArrowDownUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Mail,
  MessageCircle,
  Phone,
  SlidersHorizontal,
  StickyNote,
  Undo2,
  UserCheck,
  Video,
} from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { bookLeadApproach, bookLeadApproaches, markLeadApproached, unbookLeadApproach } from '@/actions/leadApproach'
import { saveSortSettingsAction } from '@/actions/leadAutomation'
import { SortSettingsForm } from '../SortSettingsForm'
import {
  APPROACH_PRIORITIES,
  approachChannelLabel,
  approachDayKey,
  approachState,
  proposeApproachSlots,
  sanitizeSortSettings,
  type ApproachState,
  type SortSettings,
} from '@/lib/leads/approach'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { AvatarGroup, AvatarGroupTooltip } from '@/components/ui/avatar-group'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { addLeadActivity, scheduleLeadGoogleMeet, setLeadOutboundStatus } from '@/actions/callIntel'
import { cn } from '@/lib/utils'
import type { OutboundStatus } from '../LeadList'
import { guardAction } from '@/lib/clientActionErrors'
import { openLeadLink } from '@/components/messages/openMessages'

/** An approved lead: waiting in Ready to approach, or booked on the week. */
export type ApproachLead = {
  id: string
  name: string
  company: string | null
  phone: string | null
  email: string | null
  outboundStatus: OutboundStatus
  channel: string | null
  note: string | null
  priority: number | null
  approvedAt: string | null
  approachAt: string | null
  approachedAt: string | null
  /** How many times it came back to Ready after an approach with no reply. */
  followUpRound: number
  /** They clicked a follow-up email: call them now. */
  hotAt: string | null
}

export type LeadCalendarMonth = {
  month: string
  /** Approved, not reached, no slot yet. */
  ready: ApproachLead[]
  /** Approved leads with a slot around this month (booked, done or missed). */
  approaches: ApproachLead[]
  /** Sort's settings, from Lead → Automation rules. */
  sortSettings: SortSettings
  activities: Array<{
    id: string
    type: string
    note: string | null
    scheduledAt: string | null
    createdAt: string
    meetLink: string | null
    leadId: string
    leadName: string
  }>
  followUps: Array<{
    id: string
    name: string
    source: string
    outboundStatus: OutboundStatus
    nextFollowUpAt: string
  }>
  fathomMeetings: Array<{
    id: string
    recordedAt: string
    summary: string | null
    leadId: string | null
    leadName: string | null
  }>
  googleEvents: Array<{
    id: string
    title: string
    start: string
    htmlLink: string | null
  }>
}

type Props = {
  calendarMonth: LeadCalendarMonth
  gcalOk?: boolean
}

type EventKind = 'meet' | 'fathom' | 'follow_up' | 'note' | 'activity' | 'approach'

type ChipApproachState = ApproachState | 'proposed' | 'ready'

type CalendarChip = {
  id: string
  title: string
  start: Date
  end: Date
  kind: EventKind
  leadId?: string | null
  meetLink?: string | null
  htmlLink?: string | null
  note?: string | null
  outboundStatus?: OutboundStatus
  summary?: string | null
  /** An approach slot (or a ready lead opened from the strip). */
  approach?: ApproachLead & { state: ChipApproachState }
}

const KIND_LABEL: Record<EventKind, string> = {
  meet: 'Meet',
  fathom: 'Fathom',
  follow_up: 'Follow-up',
  note: 'Note',
  activity: 'Activity',
  approach: 'Approach',
}

/** Two letters for a lead's avatar: "Fox's of Forest Hills" → "FF". */
function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean)
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

const OUTBOUND_LABEL: Record<OutboundStatus, string> = {
  NEW: 'new',
  ON_PROCESS: 'on process',
  DONE: 'done',
}

const KIND_BAR: Record<EventKind, string> = {
  meet: 'bg-violet-500',
  fathom: 'bg-amber-500',
  follow_up: 'bg-emerald-500',
  note: 'bg-zinc-400',
  activity: 'bg-sky-500',
  approach: 'bg-indigo-500',
}

const KIND_CHIP: Record<EventKind, string> = {
  meet: 'bg-violet-500/10 border-violet-500/30 text-violet-900 dark:text-violet-100',
  fathom: 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-100',
  follow_up: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-100',
  note: 'bg-muted border-border text-foreground',
  activity: 'bg-sky-500/10 border-sky-500/30 text-sky-900 dark:text-sky-100',
  approach: 'bg-indigo-500/10 border-indigo-500/40 text-indigo-900 dark:text-indigo-100',
}

/** Approach chips by state: booked as the kind colour, the rest drawn apart. */
const APPROACH_CHIP: Record<ChipApproachState, string> = {
  booked: 'bg-indigo-500/10 border-indigo-500/40 text-indigo-900 dark:text-indigo-100',
  ready: 'bg-indigo-500/10 border-indigo-500/40 text-indigo-900 dark:text-indigo-100',
  done: 'bg-muted/60 border-border text-muted-foreground',
  missed: 'border-dashed bg-amber-500/5 border-amber-500/60 text-amber-900 dark:text-amber-100',
  proposed: 'border-dashed bg-indigo-500/5 border-indigo-400/70 text-indigo-900 dark:text-indigo-100',
}

const APPROACH_BAR: Record<ChipApproachState, string> = {
  booked: 'bg-indigo-500',
  ready: 'bg-indigo-500',
  done: 'bg-zinc-400',
  missed: 'bg-amber-500',
  proposed: 'bg-indigo-300',
}

const PRIORITY_AVATAR: Record<number, string> = {
  1: 'bg-rose-500/15 text-rose-700 dark:text-rose-200',
  2: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-200',
  3: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300',
}


function priorityLabel(priority: number | null): string {
  return APPROACH_PRIORITIES.find((item) => item.id === priority)?.label ?? 'Normal'
}

/** Clicked a follow-up email in the last two days: call them now. */
function isHot(hotAt: string | null): boolean {
  return Boolean(hotAt && Date.now() - new Date(hotAt).getTime() < 48 * 3_600_000)
}

function digitsOnly(phone: string): string {
  return phone.replace(/[^\d]/g, '')
}

const START_HOUR = 8
const END_HOUR = 20
const PX_PER_MINUTE = 1.1
const HOURS = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i)

function startOfWeekMonday(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  const day = x.getDay() // 0 Sun
  const diff = day === 0 ? -6 : 1 - day
  x.setDate(x.getDate() + diff)
  return x
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function sameDay(a: Date, b: Date): boolean {
  return dateKey(a) === dateKey(b)
}

function minutesFromStart(d: Date): number {
  return d.getHours() * 60 + d.getMinutes() - START_HOUR * 60
}

function clampEventTop(start: Date): number {
  const mins = minutesFromStart(start)
  if (mins < 0) return 0
  const max = (END_HOUR - START_HOUR) * 60
  return Math.min(mins, max - 15) * PX_PER_MINUTE
}

/**
 * Side-by-side columns for blocks that overlap on screen (every block is drawn at least 30
 * minutes tall), like a calendar app: each gets its column and the width of its busiest group.
 */
function layoutDayChips<T extends { start: Date; end: Date; kind: EventKind }>(
  dayChips: T[],
): Array<{ chip: T; col: number; cols: number }> {
  const visualEnd = (chip: T) => chip.start.getTime() + displayMinutes(chip) * 60_000
  const placed: Array<{ chip: T; col: number; cols: number }> = []
  let group: Array<{ chip: T; col: number; cols: number }> = []
  let groupEnd = 0
  const columnEnds: number[] = []
  const closeGroup = () => {
    const cols = Math.max(1, ...group.map((item) => item.col + 1))
    for (const item of group) item.cols = cols
    placed.push(...group)
    group = []
    columnEnds.length = 0
  }
  for (const chip of [...dayChips].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    if (group.length && chip.start.getTime() >= groupEnd) closeGroup()
    let col = columnEnds.findIndex((end) => end <= chip.start.getTime())
    if (col < 0) col = columnEnds.length
    columnEnds[col] = visualEnd(chip)
    group.push({ chip, col, cols: 1 })
    groupEnd = Math.max(groupEnd, visualEnd(chip))
  }
  if (group.length) closeGroup()
  return placed
}

/** Minutes a block takes on screen: approach slots at their real length (one line), others 30+. */
function displayMinutes(chip: { start: Date; end: Date; kind: EventKind }): number {
  const duration = (chip.end.getTime() - chip.start.getTime()) / 60_000
  return chip.kind === 'approach' ? Math.max(15, duration) : Math.max(30, duration)
}

function eventHeight(chip: { start: Date; end: Date; kind: EventKind }): number {
  const minutes = displayMinutes(chip)
  return minutes < 30 ? minutes * PX_PER_MINUTE : Math.max(28, minutes * PX_PER_MINUTE)
}

export function LeadCalendar({ calendarMonth, gcalOk }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(new Date()))
  const [selectedDay, setSelectedDay] = useState(() => {
    const t = new Date()
    t.setHours(0, 0, 0, 0)
    return t
  })
  const [selected, setSelected] = useState<CalendarChip | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [meetOpen, setMeetOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [slotLeadId, setSlotLeadId] = useState<string | null>(null)
  const [slotLeadName, setSlotLeadName] = useState('')
  const [meetStart, setMeetStart] = useState('')
  const [noteText, setNoteText] = useState('')
  const [followUpAt, setFollowUpAt] = useState('')
  // Bookings made here show at once; the next server data replaces them.
  const [overrideState, setOverrideState] = useState<{
    base: LeadCalendarMonth
    leads: Record<string, Partial<ApproachLead>>
  }>({ base: calendarMonth, leads: {} })
  const overrides = useMemo(
    () => (overrideState.base === calendarMonth ? overrideState.leads : {}),
    [overrideState, calendarMonth],
  )
  const [proposal, setProposal] = useState<Array<{
    leadId: string
    start: Date
  }> | null>(null)
  const [sortSettings, setSortSettings] = useState<SortSettings>(() => sanitizeSortSettings(calendarMonth.sortSettings))
  const sortSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gridScrollRef = useRef<HTMLDivElement>(null)

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])

  function override(leadId: string, patch: Partial<ApproachLead>) {
    setOverrideState((current) => {
      const leads = current.base === calendarMonth ? current.leads : {}
      return {
        base: calendarMonth,
        leads: { ...leads, [leadId]: { ...leads[leadId], ...patch } },
      }
    })
  }

  /** Every approved lead this view knows, with bookings made here applied. */
  const approachLeads = useMemo(() => {
    const byId = new Map<string, ApproachLead>()
    for (const lead of calendarMonth.ready ?? []) byId.set(lead.id, lead)
    for (const lead of calendarMonth.approaches ?? []) byId.set(lead.id, lead)
    return [...byId.values()].map((lead) => (overrides[lead.id] ? { ...lead, ...overrides[lead.id] } : lead))
  }, [calendarMonth.ready, calendarMonth.approaches, overrides])

  const proposedIds = useMemo(() => new Set((proposal ?? []).map((slot) => slot.leadId)), [proposal])

  /** Ready to approach: no slot yet, or the slot was missed. High priority first, then oldest approval. */
  const readyLeads = useMemo(() => {
    const now = new Date()
    return approachLeads
      .filter((lead) => {
        if (lead.approachedAt || lead.outboundStatus === 'DONE' || proposedIds.has(lead.id)) return false
        return !lead.approachAt || approachState(new Date(lead.approachAt), null, now) === 'missed'
      })
      .sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2) || (a.approvedAt ?? '').localeCompare(b.approvedAt ?? ''))
  }, [approachLeads, proposedIds])
  const missedCount = readyLeads.filter((lead) => lead.approachAt).length

  const chips = useMemo(() => {
    const list: CalendarChip[] = []
    const now = new Date()

    for (const lead of approachLeads) {
      if (!lead.approachAt || proposedIds.has(lead.id)) continue
      const start = new Date(lead.approachAt)
      list.push({
        id: `approach-${lead.id}`,
        title: lead.name,
        start,
        end: new Date(start.getTime() + sortSettings.minutes * 60_000),
        kind: 'approach',
        leadId: lead.id,
        outboundStatus: lead.outboundStatus,
        approach: {
          ...lead,
          state: approachState(start, lead.approachedAt ? new Date(lead.approachedAt) : null, now),
        },
      })
    }
    for (const slot of proposal ?? []) {
      const lead = approachLeads.find((item) => item.id === slot.leadId)
      if (!lead) continue
      list.push({
        id: `proposed-${lead.id}`,
        title: lead.name,
        start: slot.start,
        end: new Date(slot.start.getTime() + sortSettings.minutes * 60_000),
        kind: 'approach',
        leadId: lead.id,
        approach: {
          ...lead,
          approachAt: slot.start.toISOString(),
          state: 'proposed',
        },
      })
    }

    for (const ev of calendarMonth.googleEvents) {
      const start = new Date(ev.start)
      const end = new Date(start.getTime() + 30 * 60_000)
      list.push({
        id: `gcal-${ev.id}`,
        title: ev.title,
        start,
        end,
        kind: 'meet',
        htmlLink: ev.htmlLink,
      })
    }

    for (const m of calendarMonth.fathomMeetings) {
      const start = new Date(m.recordedAt)
      const end = new Date(start.getTime() + 45 * 60_000)
      list.push({
        id: `fathom-${m.id}`,
        title: m.leadName || 'Fathom meeting',
        start,
        end,
        kind: 'fathom',
        leadId: m.leadId,
        summary: m.summary,
      })
    }

    for (const f of calendarMonth.followUps) {
      const start = new Date(f.nextFollowUpAt)
      const end = new Date(start.getTime() + 30 * 60_000)
      list.push({
        id: `fu-${f.id}`,
        title: f.name,
        start,
        end,
        kind: 'follow_up',
        leadId: f.id,
        outboundStatus: f.outboundStatus,
      })
    }

    for (const a of calendarMonth.activities) {
      if (a.type === 'MEET_SCHEDULED' && a.scheduledAt) {
        const start = new Date(a.scheduledAt)
        const end = new Date(start.getTime() + 30 * 60_000)
        list.push({
          id: `act-meet-${a.id}`,
          title: a.leadName,
          start,
          end,
          kind: 'meet',
          leadId: a.leadId,
          meetLink: a.meetLink,
          note: a.note,
        })
        continue
      }
      const start = new Date(a.scheduledAt || a.createdAt)
      const end = new Date(start.getTime() + 30 * 60_000)
      list.push({
        id: `act-${a.id}`,
        title: a.leadName,
        start,
        end,
        kind: a.type === 'FOLLOW_UP' ? 'follow_up' : 'note',
        leadId: a.leadId,
        note: a.note,
        meetLink: a.meetLink,
      })
    }

    return list.sort((a, b) => a.start.getTime() - b.start.getTime())
  }, [calendarMonth, approachLeads, proposal, proposedIds, sortSettings.minutes])

  const weekLabel = useMemo(() => {
    const end = addDays(weekStart, 6)
    const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
    return `${weekStart.toLocaleDateString(undefined, opts)} – ${end.toLocaleDateString(undefined, { ...opts, year: 'numeric' })}`
  }, [weekStart])

  const gridHeight = (END_HOUR - START_HOUR) * 60 * PX_PER_MINUTE

  function openChip(chip: CalendarChip) {
    setSelected(chip)
    setSheetOpen(true)
  }

  function openMeetForLead(leadId: string, name: string, preset?: Date) {
    setSlotLeadId(leadId)
    setSlotLeadName(name)
    const next = preset ? new Date(preset) : new Date()
    if (!preset) {
      next.setMinutes(0, 0, 0)
      next.setHours(next.getHours() + 1)
    }
    setMeetStart(toLocalInput(next))
    setMeetOpen(true)
  }

  function openNoteForLead(leadId: string, name: string) {
    setSlotLeadId(leadId)
    setSlotLeadName(name)
    setNoteText('')
    setFollowUpAt('')
    setNoteOpen(true)
  }

  function onEmptySlotClick(day: Date) {
    toast.info(
      readyLeads.length
        ? 'Drag a lead from Ready to approach onto a time, or press Sort'
        : 'Approve a lead on its page and it waits above the week to be booked',
    )
    setSelectedDay(day)
  }

  function bookAt(lead: { id: string; name: string }, start: Date) {
    if (!approachLeads.some((item) => item.id === lead.id)) {
      toast.info('Approve this lead on its page first')
      return
    }
    override(lead.id, { approachAt: start.toISOString(), approachedAt: null })
    startTransition(
      guardAction(async () => {
        const result = await bookLeadApproach(lead.id, start.toISOString())
        if (!result.ok) {
          override(lead.id, {
            approachAt: approachLeads.find((item) => item.id === lead.id)?.approachAt ?? null,
          })
          toast.error(result.error)
          return
        }
        toast.success(
          `${lead.name} · ${start.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`,
        )
        router.refresh()
      }),
    )
  }

  function onLeadDropOnSlot(day: Date, hour: number, minute: number, payload: { id: string; name: string }) {
    const start = new Date(day)
    start.setHours(hour, minute, 0, 0)
    bookAt(payload, start)
  }

  function runSort() {
    const now = new Date()
    const busy = chips
      .filter((chip) => chip.kind !== 'note' && !(chip.approach && chip.approach.state === 'missed'))
      .map((chip) => ({ start: chip.start, end: chip.end }))
    const perDay = new Map<string, number>()
    for (const chip of chips) {
      if (chip.approach && chip.approach.state !== 'missed') {
        const key = approachDayKey(chip.start)
        perDay.set(key, (perDay.get(key) ?? 0) + 1)
      }
    }
    const placed = proposeApproachSlots(readyLeads, busy, perDay, sortSettings, now)
    if (!placed.length) {
      toast.info('No free time in the next 3 weeks with these hours. Change them next to Sort.')
      return
    }
    if (placed.length < readyLeads.length) {
      toast.info(`${placed.length} of ${readyLeads.length} fit in the next 3 weeks`)
    }
    setProposal(placed.map((slot) => ({ leadId: slot.lead.id, start: slot.start })))
    setWeekStart(startOfWeekMonday(placed[0].start))
    // Bring the first suggested time into view.
    requestAnimationFrame(() =>
      gridScrollRef.current?.scrollTo({
        top: Math.max(0, clampEventTop(placed[0].start) - 48),
        behavior: 'smooth',
      }),
    )
  }

  function keepProposal() {
    if (!proposal?.length) return
    const slots = proposal
    for (const slot of slots)
      override(slot.leadId, {
        approachAt: slot.start.toISOString(),
        approachedAt: null,
      })
    setProposal(null)
    startTransition(
      guardAction(async () => {
        const result = await bookLeadApproaches(
          slots.map((slot) => ({
            leadId: slot.leadId,
            start: slot.start.toISOString(),
          })),
        )
        if (!result.ok) {
          toast.error(result.error)
          router.refresh()
          return
        }
        toast.success(`Booked ${slots.length} lead${slots.length === 1 ? '' : 's'}`)
        router.refresh()
      }),
    )
  }

  function saveSortSettings(next: SortSettings) {
    const clean = sanitizeSortSettings(next)
    setSortSettings(clean)
    // Saved with the Automation rules; a short wait so typing a number saves once.
    if (sortSaveTimer.current) clearTimeout(sortSaveTimer.current)
    sortSaveTimer.current = setTimeout(() => {
      void saveSortSettingsAction(clean)
        .then((result) => {
          if (!result.ok) toast.error(result.error)
        })
        .catch(() => toast.error('Couldn’t save the Sort settings.'))
    }, 600)
  }

  function finishApproach(lead: ApproachLead) {
    override(lead.id, {
      approachedAt: new Date().toISOString(),
      approachAt: lead.approachAt ?? new Date().toISOString(),
    })
    setSheetOpen(false)
    startTransition(
      guardAction(async () => {
        const result = await markLeadApproached(lead.id)
        if (!result.ok) {
          toast.error(result.error)
          router.refresh()
          return
        }
        toast.success(`${lead.name} approached`)
        router.refresh()
      }),
    )
  }

  function takeOffCalendar(lead: ApproachLead) {
    override(lead.id, { approachAt: null, approachedAt: null })
    setSheetOpen(false)
    startTransition(
      guardAction(async () => {
        const result = await unbookLeadApproach(lead.id)
        if (!result.ok) toast.error(result.error)
        router.refresh()
      }),
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden">
      {/* Chrome — Cal-style: Today / week / range */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const t = new Date()
              setWeekStart(startOfWeekMonday(t))
              const day = new Date(t)
              day.setHours(0, 0, 0, 0)
              setSelectedDay(day)
            }}
          >
            Today
          </Button>
          <Button variant="ghost" size="icon" className="size-8" onClick={() => setWeekStart(addDays(weekStart, -7))}>
            <ChevronLeft className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" className="size-8" onClick={() => setWeekStart(addDays(weekStart, 7))}>
            <ChevronRight className="size-4" />
          </Button>
          <span className="px-1 text-sm font-medium tabular-nums">{weekLabel}</span>
        </div>
        {proposal ? (
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground text-xs">
              Sort placed {proposal.length} lead
              {proposal.length === 1 ? '' : 's'}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setProposal(null)}>
              <Undo2 className="mr-1.5 size-3.5" />
              Undo
            </Button>
            <Button size="sm" onClick={keepProposal} disabled={pending}>
              <Check className="mr-1.5 size-3.5" />
              Keep
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Sort settings">
                  <SlidersHorizontal className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72">
                <SortSettingsForm value={sortSettings} onChange={saveSortSettings} />
              </PopoverContent>
            </Popover>
            <Button size="sm" variant="outline" onClick={runSort} disabled={!readyLeads.length}>
              <ArrowDownUp className="mr-1.5 size-3.5" />
              Sort
            </Button>
          </div>
        )}
      </div>

      {/* Ready to approach: approved leads (and missed slots) wait here; drag a face onto a time. */}
      {readyLeads.length ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 px-1 py-1">
          <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <UserCheck className="size-4 shrink-0 text-indigo-500" />
            Ready to approach
            <span className="text-muted-foreground truncate font-normal">
              · {missedCount ? `${missedCount} missed, ` : ''}approved on the lead page
            </span>
          </div>
          <div className="-mx-1 min-w-0 overflow-x-auto px-1 pt-1 [scrollbar-width:none]">
            <AvatarGroup className="h-10 shrink-0 -space-x-2.5" tooltipProps={{ side: 'bottom', sideOffset: 10 }}>
              {readyLeads.map((lead) => {
                const missedAt = lead.approachAt ? new Date(lead.approachAt) : null
                const hot = isHot(lead.hotAt)
                return (
                  <button
                    key={lead.id}
                    type="button"
                    draggable
                    aria-label={`${lead.name}, ${approachChannelLabel(lead.channel)}${hot ? ', hot' : ''}${missedAt ? ', missed' : ''}`}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/sts-lead', JSON.stringify({ id: lead.id, name: lead.name }))
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onClick={() =>
                      openChip({
                        id: `ready-${lead.id}`,
                        title: lead.name,
                        start: missedAt ?? new Date(),
                        end: missedAt ?? new Date(),
                        kind: 'approach',
                        leadId: lead.id,
                        outboundStatus: lead.outboundStatus,
                        approach: {
                          ...lead,
                          state: missedAt ? 'missed' : 'ready',
                        },
                      })
                    }
                    className="block cursor-grab rounded-full active:cursor-grabbing"
                  >
                    <Avatar
                      className={cn(
                        'size-10 ring-2',
                        hot ? 'ring-rose-500' : missedAt ? 'ring-amber-500' : 'ring-background',
                      )}
                    >
                      <AvatarFallback
                        className={cn(
                          'text-xs font-semibold',
                          PRIORITY_AVATAR[lead.priority ?? 2] ?? PRIORITY_AVATAR[2],
                        )}
                      >
                        {initials(lead.name)}
                      </AvatarFallback>
                    </Avatar>
                    <AvatarGroupTooltip
                      className="max-w-64"
                      // Clicks in the card (the phone link) must not also open the lead.
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <p className="font-medium leading-snug">{lead.name}</p>
                      {lead.company && lead.company !== lead.name ? (
                        <p className="text-muted-foreground text-xs">{lead.company}</p>
                      ) : null}
                      <p className="text-muted-foreground text-xs">
                        {approachChannelLabel(lead.channel)} · {priorityLabel(lead.priority)} priority
                      </p>
                      {hot ? (
                        <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                          Hot: clicked your follow-up email
                        </p>
                      ) : lead.followUpRound > 0 ? (
                        <p className="text-xs text-muted-foreground">Follow-up {lead.followUpRound}: no reply yet</p>
                      ) : null}
                      {missedAt ? (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          Missed{' '}
                          {missedAt.toLocaleString(undefined, {
                            weekday: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      ) : null}
                      {lead.note ? <p className="mt-1 line-clamp-3 text-xs">{lead.note}</p> : null}
                      {lead.phone ? (
                        <a
                          href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}
                          className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                        >
                          <Phone className="size-3.5" aria-hidden />
                          {lead.phone}
                        </a>
                      ) : null}
                    </AvatarGroupTooltip>
                  </button>
                )
              })}
            </AvatarGroup>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="text-muted-foreground hidden text-xs sm:inline">Drag onto a time slot</span>
            <Badge variant="secondary">
              {readyLeads.length} lead{readyLeads.length === 1 ? '' : 's'}
            </Badge>
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground shrink-0 px-1 text-xs">
          <UserCheck className="mr-1.5 inline size-3.5 align-[-2px] text-indigo-500" />
          {proposal
            ? 'Every ready lead has a time. Keep or Undo above.'
            : 'Ready to approach: none yet. Approve a lead on its page and it waits here to be booked.'}
        </p>
      )}

      {/* Full-width week grid */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Day headers */}
        <div className="bg-background sticky top-0 z-10 grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b">
          <div className="border-r" />
          {weekDays.map((day) => {
            const isToday = sameDay(day, new Date())
            const isSelected = sameDay(day, selectedDay)
            return (
              <button
                key={dateKey(day)}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={cn('border-r px-1 py-2 text-center last:border-r-0', isSelected && 'bg-primary/5')}
              >
                <div className="text-muted-foreground text-[11px] font-medium uppercase">
                  {day.toLocaleDateString(undefined, { weekday: 'short' })}
                </div>
                <div
                  className={cn(
                    'mx-auto mt-0.5 flex size-8 items-center justify-center rounded-full text-sm font-semibold',
                    isToday && 'bg-primary text-primary-foreground',
                  )}
                >
                  {day.getDate()}
                </div>
              </button>
            )
          })}
        </div>

        <div ref={gridScrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]" style={{ height: gridHeight }}>
            {/* Time gutter */}
            <div className="relative border-r">
              {HOURS.map((h) => (
                <div
                  key={h}
                  className="text-muted-foreground absolute right-2 -translate-y-1/2 text-[10px] tabular-nums"
                  style={{
                    top: (h - START_HOUR) * 60 * PX_PER_MINUTE,
                  }}
                >
                  {`${String(h).padStart(2, '0')}:00`}
                </div>
              ))}
            </div>

            {/* Day columns */}
            {weekDays.map((day) => {
              const dayChips = chips.filter((c) => sameDay(c.start, day))
              return (
                <div
                  key={dateKey(day)}
                  className={cn('relative border-r last:border-r-0', sameDay(day, selectedDay) && 'bg-primary/[0.02]')}
                >
                  {HOURS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      aria-label={`Schedule at ${h}:00`}
                      className="hover:bg-muted/40 absolute inset-x-0 border-b border-border/50 transition-colors"
                      style={{
                        top: (h - START_HOUR) * 60 * PX_PER_MINUTE,
                        height: 60 * PX_PER_MINUTE,
                      }}
                      onClick={() => onEmptySlotClick(day)}
                      onDragOver={(e) => {
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'copy'
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        const raw = e.dataTransfer.getData('application/sts-lead')
                        if (!raw) return
                        try {
                          const payload = JSON.parse(raw) as {
                            id?: string
                            name?: string
                          }
                          if (payload.id && payload.name) {
                            // Quarter hours: where in the hour the lead was dropped.
                            const rect = e.currentTarget.getBoundingClientRect()
                            const minute = Math.min(
                              45,
                              Math.max(0, Math.floor((e.clientY - rect.top) / PX_PER_MINUTE / 15) * 15),
                            )
                            onLeadDropOnSlot(day, h, minute, {
                              id: payload.id,
                              name: payload.name,
                            })
                          }
                        } catch {
                          /* ignore bad payload */
                        }
                      }}
                    />
                  ))}

                  {layoutDayChips(dayChips).map(({ chip, col, cols }) => (
                    <button
                      key={chip.id}
                      type="button"
                      draggable={Boolean(
                        chip.approach && chip.approach.state !== 'done' && chip.approach.state !== 'proposed',
                      )}
                      onDragStart={(e) => {
                        if (!chip.approach) return
                        e.dataTransfer.setData(
                          'application/sts-lead',
                          JSON.stringify({
                            id: chip.approach.id,
                            name: chip.approach.name,
                          }),
                        )
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        openChip(chip)
                      }}
                      className={cn(
                        'absolute z-[1] overflow-hidden rounded-md border px-1.5 text-left text-[11px] leading-tight shadow-sm transition-colors hover:brightness-95',
                        displayMinutes(chip) < 30 ? 'py-0' : 'py-1',
                        chip.approach ? APPROACH_CHIP[chip.approach.state] : KIND_CHIP[chip.kind],
                        chip.approach &&
                          chip.approach.state !== 'done' &&
                          chip.approach.state !== 'proposed' &&
                          'cursor-grab active:cursor-grabbing',
                      )}
                      style={{
                        top: clampEventTop(chip.start),
                        height: eventHeight(chip),
                        left: `calc(${(col / cols) * 100}% + 4px)`,
                        width: `calc(${100 / cols}% - 6px)`,
                      }}
                      title={`${chip.title} · ${chip.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                    >
                      {displayMinutes(chip) < 30 ? (
                        // Short slot: one line, the time is in the sheet.
                        <div className="flex h-full items-center gap-1">
                          <span
                            className={cn(
                              'h-3 w-0.5 shrink-0 rounded-full',
                              chip.approach ? APPROACH_BAR[chip.approach.state] : KIND_BAR[chip.kind],
                            )}
                          />
                          <span
                            className={cn('truncate font-semibold', chip.approach?.state === 'done' && 'line-through')}
                          >
                            {chip.title}
                          </span>
                        </div>
                      ) : (
                        <div className="flex h-full gap-1">
                          <span
                            className={cn(
                              'mt-0.5 w-0.5 shrink-0 rounded-full',
                              chip.approach ? APPROACH_BAR[chip.approach.state] : KIND_BAR[chip.kind],
                            )}
                          />
                          <div className="min-w-0">
                            <div
                              className={cn(
                                'truncate font-semibold',
                                chip.approach?.state === 'done' && 'line-through',
                              )}
                            >
                              {chip.title}
                            </div>
                            <div className="text-muted-foreground truncate">
                              {chip.start.toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                              {chip.approach ? ` · ${approachChannelLabel(chip.approach.channel)}` : ''}
                            </div>
                          </div>
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Detail Sheet — Cal BookingDetailsSheet pattern */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="w-full sm:max-w-md">
          {selected ? (
            <>
              <SheetHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">
                    {selected.approach ? approachChannelLabel(selected.approach.channel) : KIND_LABEL[selected.kind]}
                  </Badge>
                  {selected.approach ? (
                    <Badge variant="outline">
                      {selected.approach.state === 'ready'
                        ? 'Not booked'
                        : selected.approach.state === 'proposed'
                          ? 'Suggested by Sort'
                          : selected.approach.state === 'done'
                            ? 'Approached'
                            : selected.approach.state === 'missed'
                              ? 'Missed'
                              : 'Booked'}
                    </Badge>
                  ) : null}
                  {selected.approach ? (
                    <Badge variant="outline">{priorityLabel(selected.approach.priority)} priority</Badge>
                  ) : null}
                  {selected.outboundStatus ? (
                    <Badge variant="outline" className="capitalize">
                      {OUTBOUND_LABEL[selected.outboundStatus]}
                    </Badge>
                  ) : null}
                </div>
                <SheetTitle className="text-left">{selected.title}</SheetTitle>
                <SheetDescription className="text-left">
                  {selected.approach?.state === 'ready'
                    ? 'Drag it onto a time, or press Sort'
                    : selected.start.toLocaleString(undefined, {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-6 flex flex-col gap-4 px-1">
                {selected.summary ? <p className="text-muted-foreground text-sm">{selected.summary}</p> : null}
                {selected.approach ? (
                  <div className="flex flex-col gap-3">
                    {selected.approach.company && selected.approach.company !== selected.title ? (
                      <p className="text-muted-foreground text-sm">{selected.approach.company}</p>
                    ) : null}
                    <div className="rounded-lg border p-3 text-sm">
                      <div className="text-muted-foreground mb-1 text-xs font-medium uppercase">Plan</div>
                      {selected.approach.note ? (
                        <p className="whitespace-pre-wrap">{selected.approach.note}</p>
                      ) : (
                        <p className="text-muted-foreground">No plan written. Add one on the lead page.</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selected.approach.phone ? (
                        <>
                          <Button asChild size="sm" variant="outline">
                            <a href={`tel:${selected.approach.phone.replace(/[^\d+]/g, '')}`}>
                              <Phone className="mr-1.5 size-3.5" />
                              Call
                            </a>
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <a
                              href={`https://wa.me/${digitsOnly(selected.approach.phone)}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <MessageCircle className="mr-1.5 size-3.5" />
                              WhatsApp
                            </a>
                          </Button>
                        </>
                      ) : null}
                      {selected.approach.email ? (
                        <Button asChild size="sm" variant="outline">
                          <a href={`mailto:${selected.approach.email}`}>
                            <Mail className="mr-1.5 size-3.5" />
                            Email
                          </a>
                        </Button>
                      ) : null}
                    </div>
                    {selected.approach.state !== 'proposed' && selected.approach.state !== 'done' ? (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" disabled={pending} onClick={() => finishApproach(selected.approach!)}>
                          <Check className="mr-1.5 size-3.5" />
                          Mark approached
                        </Button>
                        {selected.approach.approachAt ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() => takeOffCalendar(selected.approach!)}
                          >
                            <Undo2 className="mr-1.5 size-3.5" />
                            Back to Ready
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {selected.note ? (
                  <div className="rounded-lg border p-3 text-sm">
                    <div className="text-muted-foreground mb-1 text-xs font-medium uppercase">Notes</div>
                    {selected.note}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {selected.meetLink || selected.htmlLink ? (
                    <Button asChild size="sm">
                      <a href={selected.meetLink || selected.htmlLink || '#'} target="_blank" rel="noreferrer">
                        Join
                        <ExternalLink className="ml-1 size-3 opacity-70" />
                      </a>
                    </Button>
                  ) : null}

                  {selected.leadId ? (
                    <>
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/lead/${selected.leadId}`} onClick={(event) => openLeadLink(event, `/lead/${selected.leadId}`)}>
                          Open lead
                        </Link>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => openNoteForLead(selected.leadId!, selected.title)}
                      >
                        <StickyNote className="mr-1.5 size-3.5" />
                        Note
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending || !gcalOk}
                        onClick={() => openMeetForLead(selected.leadId!, selected.title)}
                      >
                        <Video className="mr-1.5 size-3.5" />
                        Schedule Meet
                      </Button>
                      {selected.outboundStatus ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={pending}
                          onClick={() => {
                            const order: OutboundStatus[] = ['NEW', 'ON_PROCESS', 'DONE']
                            const next = order[(order.indexOf(selected.outboundStatus!) + 1) % order.length]!
                            startTransition(
                              guardAction(async () => {
                                const res = await setLeadOutboundStatus(selected.leadId!, next)
                                if (res.ok) {
                                  toast.success(`Marked ${OUTBOUND_LABEL[next]}`)
                                  setSelected({
                                    ...selected,
                                    outboundStatus: next,
                                  })
                                  router.refresh()
                                } else toast.error(res.error || 'Failed')
                              }),
                            )
                          }}
                        >
                          Cycle status
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={meetOpen} onOpenChange={setMeetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Schedule Google Meet</DialogTitle>
            <DialogDescription>Create a Meet for {slotLeadName} on your Google Calendar.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-2">
            <Label htmlFor="meet-start">Start</Label>
            <Input
              id="meet-start"
              type="datetime-local"
              value={meetStart}
              onChange={(e) => setMeetStart(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMeetOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending || !slotLeadId || !meetStart}
              onClick={() => {
                if (!slotLeadId) return
                startTransition(
                  guardAction(async () => {
                    const res = await scheduleLeadGoogleMeet({
                      leadId: slotLeadId,
                      startIso: new Date(meetStart).toISOString(),
                    })
                    if (res.ok) {
                      toast.success(res.data?.meetLink ? 'Meet scheduled' : 'Calendar event created')
                      setMeetOpen(false)
                      setSheetOpen(false)
                      router.refresh()
                    } else {
                      const needsSettings = /Settings|OAuth|reconnect|Connect Google/i.test(res.error || '')
                      toast.error(res.error || 'Failed', {
                        action: needsSettings
                          ? {
                              label: 'Google settings',
                              onClick: () => openLeadIntegration('google'),
                            }
                          : undefined,
                      })
                    }
                  }),
                )
              }}
            >
              Schedule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Note / follow-up</DialogTitle>
            <DialogDescription>Save approach history for {slotLeadName}.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-2">
              <Label htmlFor="note-text">Note</Label>
              <Input
                id="note-text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Said call next week…"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="follow-up">Follow-up (optional)</Label>
              <Input
                id="follow-up"
                type="datetime-local"
                value={followUpAt}
                onChange={(e) => setFollowUpAt(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoteOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending || !slotLeadId || !noteText.trim()}
              onClick={() => {
                if (!slotLeadId) return
                startTransition(
                  guardAction(async () => {
                    const res = await addLeadActivity({
                      leadId: slotLeadId,
                      type: followUpAt ? 'FOLLOW_UP' : 'NOTE',
                      note: noteText,
                      scheduledAt: followUpAt ? new Date(followUpAt).toISOString() : null,
                    })
                    if (res.ok) {
                      toast.success('Saved')
                      setNoteOpen(false)
                      router.refresh()
                    } else toast.error(res.error || 'Failed')
                  }),
                )
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
