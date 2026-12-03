'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useState, useSyncExternalStore } from 'react'
import { BrainCircuit, ClipboardList, Compass, MessageSquare, Mic, Sparkles, type LucideIcon } from 'lucide-react'
import {
  ProjectWorkflowTree,
  WorkflowAvatar,
  WorkflowBadge,
  WorkflowChip,
  type WorkflowEdge,
  type WorkflowNode,
} from '@/components/ui/project-workflow-tree'
import { cn } from '@/lib/utils'
import { DEPARTMENTS, PART_SHORT, type BrainPopup, type DepartmentId, type DepartmentPart } from '../_lib/brainParts'
import type { BrainFeeds, BrainSummary } from '../_lib/loadBrainSummary'
import type { MemoryData } from '../_lib/loadMemoryData'
import type { ReviewsData, SitePartsData } from '../_lib/loadPartsData'
import { DEPARTMENT_ICON, DepartmentPanel } from './DepartmentPanel'
import { MemoryPanel } from './MemoryPanel'

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** Same output on the server and in the browser (fixed locale and zone), so no hydration mismatch. */
const shortDate = (iso: string) => new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso))

const FEEDS: { key: keyof BrainFeeds; label: string; icon: LucideIcon; color: string }[] = [
  { key: 'chat', label: 'Chat AI', icon: MessageSquare, color: '#6366F1' },
  { key: 'voice', label: 'Voice AI', icon: Mic, color: '#0EA5E9' },
  { key: 'form', label: 'Form', icon: ClipboardList, color: '#F59E0B' },
  { key: 'tour', label: 'Tour', icon: Compass, color: '#10B981' },
]

const AVATAR_TONES = ['amber', 'violet', 'rose', 'sky', 'emerald'] as const

function Title({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h4 className={cn('text-foreground truncate text-[14.5px] leading-tight font-semibold tracking-[-0.025em]', className)}>{children}</h4>
}

function Muted({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('text-muted-foreground text-[11.5px] font-medium tracking-[-0.01em]', className)}>{children}</span>
}

function Divider() {
  return <span className="bg-border h-4 w-px shrink-0" aria-hidden="true" />
}

function SmallChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="bg-muted text-muted-foreground inline-flex h-[22px] max-w-[96px] items-center truncate rounded-[6px] px-2 text-[10.5px] font-medium">
      {children}
    </span>
  )
}

type Box = { x: number; y: number; w: number; h: number }
type NodeId = 'business' | 'brain' | 'memory' | 'departments' | DepartmentId
type Layout = { width: number; height: number; boxes: Record<NodeId, Box>; edges: WorkflowEdge[] }

const SHARED_EDGES: WorkflowEdge[] = [
  { from: 'business', to: 'brain' },
  // Memory is every department's inbox: what it learns flows into the brain.
  { from: 'memory', fromSide: 'right', to: 'brain', toSide: 'left', flow: true },
  { from: 'brain', to: 'departments' },
]

const toDepartments = (ids: DepartmentId[]): WorkflowEdge[] => ids.map((id) => ({ from: 'departments', to: id, kind: 'elbow', port: false }))

/** Wide screens: the five departments side by side under the brain. */
const WIDE: Layout = {
  width: 1180,
  height: 460,
  boxes: {
    business: { x: 442, y: 14, w: 296, h: 56 },
    brain: { x: 463, y: 100, w: 254, h: 122 },
    memory: { x: 170, y: 137, w: 222, h: 48 },
    departments: { x: 528, y: 254, w: 124, h: 32 },
    sales: { x: 14, y: 326, w: 216, h: 112 },
    support: { x: 250, y: 326, w: 216, h: 112 },
    finance: { x: 482, y: 326, w: 216, h: 112 },
    marketing: { x: 714, y: 326, w: 216, h: 112 },
    ops: { x: 950, y: 326, w: 216, h: 112 },
  },
  edges: [...SHARED_EDGES, ...toDepartments(['sales', 'support', 'finance', 'marketing', 'ops'])],
}

/** Laptops and tablets: three departments, then two, through the gaps between them. */
const COMPACT: Layout = {
  width: 830,
  height: 570,
  boxes: {
    business: { x: 267, y: 14, w: 296, h: 56 },
    brain: { x: 288, y: 100, w: 254, h: 122 },
    memory: { x: 24, y: 137, w: 222, h: 48 },
    // Wide label: its ends sit over the gaps between the top cards, so the lines to Finance and
    // Operations drop straight through them.
    departments: { x: 280, y: 254, w: 270, h: 32 },
    sales: { x: 20, y: 318, w: 250, h: 108 },
    support: { x: 290, y: 318, w: 250, h: 108 },
    marketing: { x: 560, y: 318, w: 250, h: 108 },
    finance: { x: 155, y: 448, w: 250, h: 108 },
    ops: { x: 425, y: 448, w: 250, h: 108 },
  },
  edges: [
    ...SHARED_EDGES,
    ...toDepartments(['sales', 'support', 'marketing']),
    { from: 'departments', fromSide: 'left', to: 'finance', kind: 'elbow', port: false },
    { from: 'departments', fromSide: 'right', to: 'ops', kind: 'elbow', port: false },
  ],
}

const WIDE_QUERY = '(min-width: 1280px)'
const subscribeWide = (callback: () => void) => {
  const query = window.matchMedia(WIDE_QUERY)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

type Props = {
  summary: BrainSummary
  memory: MemoryData
  site: SitePartsData
  reviews: ReviewsData
  initialOpen: BrainPopup | null
  initialPart?: DepartmentPart
}

/** The brain as a workflow tree: the business, its departments, Memory feeding it, and who reads it. */
export function BrainMap({ summary, memory: memoryData, site, reviews, initialOpen, initialPart }: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => false)
  const layout = wide ? WIDE : COMPACT
  const [openPopup, setOpenPopup] = useState<BrainPopup | null>(initialOpen)
  // Popups open over the map; ?open= keeps one open on reload and from links elsewhere.
  const show = (next: BrainPopup | null) => {
    setOpenPopup(next)
    router.replace(next ? `${pathname}?open=${next}` : pathname, { scroll: false })
  }

  const { menu, docs, links, live, contact, reviews: reviewCounts, memory, assistants, feeds, finance, ops } = summary
  const shownAssistants = assistants.slice(0, 4)
  const statusLabel =
    summary.status === 'PUBLISHED' && summary.publishedAt
      ? `Published ${shortDate(summary.publishedAt)}`
      : summary.status === 'STALE'
        ? 'Needs publish'
        : 'Draft'
  const memoryLabel = memory.waiting > 0 ? `${memory.waiting} to review` : memory.kept > 0 ? `${memory.kept} kept` : 'Learning'

  /** Each department card: its parts with a number, so the map shows what is filled at a glance. */
  const partStat: Record<DepartmentPart, string> = {
    menu: String(menu.items),
    live: live.enabled ? String(live.shown) : 'off',
    docs: String(docs.count),
    contact: contact.ready ? '✓' : '–',
    links: String(links.platforms.length),
    reviews: reviewCounts.average ? `${reviewCounts.approved} · ${reviewCounts.average}★` : String(reviewCounts.approved),
    keyDates: String(finance.keyDates),
  }
  const extraStat: Partial<Record<DepartmentId, string>> = {
    finance: `Priced ${finance.priced}`,
    ops: ops.hours ? 'Hours ✓' : 'Hours –',
  }

  const departmentNodes: WorkflowNode[] = DEPARTMENTS.map((department) => {
    const Icon = DEPARTMENT_ICON[department.id]
    const notes = memory.byArea[department.id]
    const chips = [...department.parts.map((part) => `${PART_SHORT[part]} ${partStat[part]}`), ...(extraStat[department.id] ? [extraStat[department.id]!] : [])]
    return {
      id: department.id,
      ...layout.boxes[department.id],
      shape: 'card',
      onOpen: () => show(department.id),
      label: `${department.name}: ${department.hint}. ${plural(notes.kept, 'note')}${notes.waiting ? `, ${notes.waiting} to review` : ''}. Open ${department.name}`,
      content: (
        <>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] text-white shadow-sm" style={{ backgroundColor: department.color }} aria-hidden="true">
              <Icon className="h-[16px] w-[16px]" strokeWidth={2.3} />
            </span>
            <div className="min-w-0">
              <Title>{department.name}</Title>
              <Muted className="mt-0.5 block truncate text-[11px]">{department.short}</Muted>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            {chips.slice(0, 2).map((chip) => (
              <SmallChip key={chip}>{chip}</SmallChip>
            ))}
            <span
              className={cn(
                'ml-auto inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium tabular-nums',
                notes.waiting ? 'bg-amber-500/12 text-amber-600 dark:text-amber-300' : 'bg-muted text-muted-foreground',
              )}
              title={notes.waiting ? `${notes.waiting} notes to review` : `${notes.kept} notes kept`}
            >
              <BrainCircuit className="h-3 w-3" aria-hidden="true" />
              {notes.waiting ? `${notes.waiting} new` : notes.kept}
            </span>
          </div>
        </>
      ),
      popover: (
        <>
          <div className="text-foreground mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-[-0.01em]">
            <Sparkles className="h-3 w-3 text-sky-500" />
            What your AI does with it
          </div>
          {department.uses}
        </>
      ),
    }
  })

  const nodes: WorkflowNode[] = [
    {
      id: 'business',
      ...layout.boxes.business,
      shape: 'pill',
      className: 'justify-between px-4',
      label: `Business ${summary.businessName}, ${statusLabel}`,
      content: (
        <>
          <span className="flex min-w-0 items-center gap-2">
            <Muted className="text-[13px]">Business:</Muted>
            <span
              className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[7px] bg-gradient-to-br from-[#6D73F5] to-[#4F46E5] shadow-[0_2px_8px_rgba(79,70,229,0.34)]"
              aria-hidden="true"
            >
              <Sparkles className="h-[13px] w-[13px] text-white" />
            </span>
            <span className="text-foreground truncate text-[14.5px] font-semibold tracking-[-0.025em]">{summary.businessName}</span>
          </span>
          <Muted className="text-[11px] whitespace-nowrap tabular-nums">{statusLabel}</Muted>
        </>
      ),
    },
    {
      id: 'brain',
      ...layout.boxes.brain,
      shape: 'card',
      label: `Brain, read by ${plural(assistants.length, 'assistant')}`,
      content: (
        <>
          <div>
            <h3 className="text-foreground text-[15px] leading-snug font-semibold tracking-[-0.025em]">Brain: what your AI knows</h3>
            <div className="mt-1.5 flex items-center gap-2">
              <Muted>{assistants.length ? 'Read by' : 'No assistants yet'}</Muted>
              <div className="flex items-center gap-1">
                {shownAssistants.map((assistant, index) => (
                  <WorkflowAvatar key={assistant.id} name={assistant.name} tone={AVATAR_TONES[index % AVATAR_TONES.length]} />
                ))}
                {assistants.length > shownAssistants.length ? <Muted className="text-[10.5px]">+{assistants.length - shownAssistants.length}</Muted> : null}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <WorkflowBadge>Feeds</WorkflowBadge>
            <div className="flex items-center gap-1">
              {FEEDS.map((feed) => (
                <WorkflowChip key={feed.key} label={`${feed.label} · ${feeds[feed.key] ? 'on' : 'off'}`} color={feed.color} muted={!feeds[feed.key]}>
                  <feed.icon className="h-[13px] w-[13px]" strokeWidth={2.4} />
                </WorkflowChip>
              ))}
            </div>
          </div>
        </>
      ),
    },
    {
      id: 'memory',
      ...layout.boxes.memory,
      shape: 'pill',
      onOpen: () => show('memory'),
      label: `Memory: ${memoryLabel}. Open Memory`,
      content: (
        <>
          <span className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[7px] bg-[#8B5CF6] text-white shadow-sm" aria-hidden="true">
            <BrainCircuit className="h-[13px] w-[13px]" strokeWidth={2.4} />
          </span>
          <span className="text-foreground text-[13.5px] font-semibold tracking-[-0.02em] whitespace-nowrap">Memory</span>
          <Divider />
          <Muted className={cn('truncate text-[11px] tabular-nums', memory.waiting > 0 && 'text-amber-600 dark:text-amber-400')}>{memoryLabel}</Muted>
        </>
      ),
      popover: (
        <>
          <div className="text-foreground mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-[-0.01em]">
            <Sparkles className="h-3 w-3 text-sky-500" />
            Every department&apos;s inbox
          </div>
          {memory.waiting > 0
            ? `${plural(memory.waiting, 'new memory')} from chats, calls and your website, waiting for you to keep or discard.`
            : memory.latest
              ? <>Latest kept: <span className="text-foreground">{memory.latest}</span></>
              : 'Your AI learns from chats, emails, calls, meetings and your website every night, and files each note under a department.'}
        </>
      ),
    },
    {
      id: 'departments',
      ...layout.boxes.departments,
      shape: 'tag',
      label: 'Departments',
      content: 'Departments',
    },
    ...departmentNodes,
  ]

  return (
    <>
      <ProjectWorkflowTree
        key={wide ? 'wide' : 'compact'}
        nodes={nodes}
        edges={layout.edges}
        designWidth={layout.width}
        designHeight={layout.height}
        ariaLabel={`The business brain for ${summary.businessName}. Click a department to see and edit what it knows; drag cards or the canvas to rearrange.`}
      />
      <MemoryPanel data={memoryData} open={openPopup === 'memory'} onOpenChange={(next) => show(next ? 'memory' : null)} />
      {DEPARTMENTS.map((department) => (
        <DepartmentPanel
          key={department.id}
          department={department}
          open={openPopup === department.id}
          onOpenChange={(next) => show(next ? department.id : null)}
          initialPart={initialOpen === department.id ? initialPart : undefined}
          site={site}
          reviews={reviews}
          notes={{ suggested: memoryData.suggested, approved: memoryData.approved }}
        />
      ))}
    </>
  )
}
