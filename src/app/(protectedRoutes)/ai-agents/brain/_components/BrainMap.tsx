'use client'

import { useRouter } from 'next/navigation'
import { ClipboardList, Compass, FileCheck2, Link2, MessageSquare, Mic, PhoneCall, Radio, ShoppingBag, Sparkles, Star, type LucideIcon } from 'lucide-react'
import {
  ProjectWorkflowTree,
  WorkflowAvatar,
  WorkflowBadge,
  WorkflowChip,
  type WorkflowEdge,
  type WorkflowNode,
} from '@/components/ui/project-workflow-tree'
import { cn } from '@/lib/utils'
import { BRAIN_PARTS, type BrainPartId } from '../_lib/brainParts'
import type { BrainFeeds, BrainSummary } from '../_lib/loadBrainSummary'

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

function IconTile({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
  return (
    <span className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[7px] text-white shadow-sm" style={{ backgroundColor: color }} aria-hidden="true">
      <Icon className="h-[13px] w-[13px]" strokeWidth={2.4} />
    </span>
  )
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

/** The brain as a workflow tree: the business, what it knows, and every assistant that reads it. */
export function BrainMap({ summary }: { summary: BrainSummary }) {
  const router = useRouter()
  const open = (id: BrainPartId) => () => router.push(BRAIN_PARTS.find((part) => part.id === id)!.href)

  const { menu, docs, links, live, contact, reviews, assistants, feeds } = summary
  const shownAssistants = assistants.slice(0, 4)
  const statusLabel =
    summary.status === 'PUBLISHED' && summary.publishedAt
      ? `Published ${shortDate(summary.publishedAt)}`
      : summary.status === 'STALE'
        ? 'Needs publish'
        : 'Draft'
  const liveLabel = !live.enabled ? 'Off' : live.shown > 0 ? `${live.shown} upcoming` : live.upcoming > 0 ? 'None on website' : 'None scheduled'
  const reviewsLabel = reviews.approved > 0 ? `${reviews.approved}${reviews.average ? ` · ${reviews.average}★` : ''}` : reviews.waiting > 0 ? `${reviews.waiting} waiting` : 'None yet'

  const nodes: WorkflowNode[] = [
    {
      id: 'business',
      x: 252,
      y: 18,
      w: 296,
      h: 56,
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
      x: 273,
      y: 108,
      w: 254,
      h: 122,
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
      id: 'live',
      x: 12,
      y: 141,
      w: 222,
      h: 56,
      shape: 'pill',
      onOpen: open('live'),
      label: `Live: ${liveLabel}. Open Live`,
      content: (
        <>
          <IconTile icon={Radio} color="#F43F5E" />
          <span className="text-foreground text-[13.5px] font-semibold tracking-[-0.02em] whitespace-nowrap">Live</span>
          <Divider />
          <Muted className="truncate text-[11px]">{liveLabel}</Muted>
        </>
      ),
      popover: (
        <>
          <div className="text-foreground mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-[-0.01em]">
            <Sparkles className="h-3 w-3 text-sky-500" />
            Next session
          </div>
          {live.next ? (
            <>
              <span className="text-foreground">{live.next.title}</span> · {new Date(live.next.startsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
            </>
          ) : (
            'No webinars scheduled in Projects. Your assistants tell visitors about upcoming sessions shown here.'
          )}
        </>
      ),
    },
    {
      id: 'reviews',
      x: 558,
      y: 141,
      w: 258,
      h: 56,
      shape: 'pill',
      onOpen: open('reviews'),
      label: `Reviews: ${reviewsLabel}. Open Reviews`,
      content: (
        <>
          <IconTile icon={Star} color="#F59E0B" />
          <span className="text-foreground text-[13.5px] font-semibold tracking-[-0.02em] whitespace-nowrap">Reviews</span>
          <Divider />
          <Muted className="truncate text-[11px] tabular-nums">{reviewsLabel}</Muted>
        </>
      ),
      popover: (
        <>
          <div className="text-foreground mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-[-0.01em]">
            <Sparkles className="h-3 w-3 text-sky-500" />
            Latest review
          </div>
          {reviews.latest ? (
            <>
              <span className="text-foreground line-clamp-3">“{reviews.latest.text}”</span>
              <span className="mt-1 block">
                {reviews.latest.name ?? 'A customer'}
                {reviews.latest.rating ? ` · ${'★'.repeat(reviews.latest.rating)}` : ''}
              </span>
            </>
          ) : reviews.waiting > 0 ? (
            `${plural(reviews.waiting, 'review')} waiting for you to approve.`
          ) : (
            'No reviews yet. Ask buyers for one from Reviews.'
          )}
        </>
      ),
    },
    {
      id: 'menu',
      x: 72,
      y: 306,
      w: 256,
      h: 86,
      shape: 'card',
      rotate: 5.2,
      dragHint: true,
      className: 'justify-center',
      onOpen: open('menu'),
      label: `Menu: ${plural(menu.items, 'item')}. Open Menu`,
      content: (
        <>
          <span className="flex items-center gap-2">
            <ShoppingBag className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
            <Title>Menu: {plural(menu.items, 'item')}</Title>
          </span>
          <Muted className="mt-1.5 block">
            {menu.items ? `${plural(menu.offers, 'offer')} · ${plural(menu.services, 'service')}` : 'Add what you sell, with order links'}
          </Muted>
        </>
      ),
    },
    {
      id: 'docs',
      x: 86,
      y: 374,
      w: 250,
      h: 114,
      shape: 'card',
      rotate: 6,
      onOpen: open('docs'),
      label: `Docs: ${plural(docs.count, 'document')}. Open Docs`,
      content: (
        <>
          <div>
            <span className="flex items-center gap-2">
              <FileCheck2 className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
              <Title className="text-[14px]">Docs: {plural(docs.count, 'document')}</Title>
            </span>
            <Muted className="mt-1.5 block text-[11px]">Forms and PDFs customers ask for</Muted>
          </div>
          <div className="flex items-center gap-1.5">
            <WorkflowBadge>Shared</WorkflowBadge>
            {docs.names.length ? docs.names.slice(0, 2).map((name) => <SmallChip key={name}>{name}</SmallChip>) : <Muted className="text-[11px]">none yet</Muted>}
          </div>
        </>
      ),
    },
    {
      id: 'reach',
      x: 546,
      y: 292,
      w: 124,
      h: 32,
      shape: 'tag',
      label: 'How customers reach you',
      content: 'How to reach you',
    },
    {
      id: 'contact',
      x: 482,
      y: 344,
      w: 252,
      h: 112,
      shape: 'card',
      onOpen: open('contact'),
      label: `Contact: ${contact.ready ? 'ready' : 'add a phone or email'}. Open Contact`,
      content: (
        <>
          <div className="flex items-center gap-3">
            <WorkflowAvatar name="Contact" tone="sky" size="lg">
              <PhoneCall className="h-[18px] w-[18px]" aria-hidden="true" />
            </WorkflowAvatar>
            <div className="min-w-0">
              <Title>Contact</Title>
              <Muted className="mt-0.5 block truncate">{contact.phone || contact.email || 'Add a phone or email'}</Muted>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <WorkflowBadge>Hours</WorkflowBadge>
            <Muted className="truncate text-[11px]">{contact.hours || 'not set'}</Muted>
          </div>
        </>
      ),
    },
    {
      id: 'links',
      x: 482,
      y: 476,
      w: 252,
      h: 112,
      shape: 'card',
      onOpen: open('links'),
      label: `Links: ${plural(links.platforms.length, 'social account')}. Open Links`,
      content: (
        <>
          <div className="flex items-center gap-3">
            <WorkflowAvatar name="Links" tone="emerald" size="lg">
              <Link2 className="h-[18px] w-[18px]" aria-hidden="true" />
            </WorkflowAvatar>
            <div className="min-w-0">
              <Title>Links</Title>
              <Muted className="mt-0.5 block truncate">{plural(links.platforms.length, 'social account')}</Muted>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <WorkflowBadge>Socials</WorkflowBadge>
            <div className="flex items-center gap-1">
              {links.platforms.length ? (
                links.platforms.slice(0, 5).map((platform, index) => (
                  <WorkflowChip key={`${platform}-${index}`} label={platform}>
                    <span className="text-[10px] font-semibold uppercase">{Array.from(platform)[0] ?? '?'}</span>
                  </WorkflowChip>
                ))
              ) : (
                <Muted className="text-[11px]">none yet</Muted>
              )}
            </div>
          </div>
        </>
      ),
    },
  ]

  const edges: WorkflowEdge[] = [
    { from: 'business', to: 'brain' },
    { from: 'brain', fromSide: 'right', to: 'reviews', toSide: 'left' },
    { from: 'brain', fromSide: 'left', to: 'live', toSide: 'right' },
    { from: 'brain', to: 'menu', kind: 'dashed', toAt: 0.54 },
    { from: 'menu', to: 'docs' },
    { from: 'brain', to: 'reach', kind: 'elbow', flow: true },
    { from: 'reach', to: 'contact', port: false },
    { from: 'contact', to: 'links' },
  ]

  return (
    <ProjectWorkflowTree
      nodes={nodes}
      edges={edges}
      designWidth={830}
      designHeight={600}
      ariaLabel={`The business brain for ${summary.businessName}. Click a card to edit that part; drag cards or the canvas to rearrange.`}
    />
  )
}
