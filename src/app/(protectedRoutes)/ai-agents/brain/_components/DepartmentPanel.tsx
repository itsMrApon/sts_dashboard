'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import {
  BrainCircuit,
  CalendarDays,
  Code2,
  ExternalLink,
  FileCheck2,
  Globe,
  LifeBuoy,
  Link2,
  Loader2,
  Megaphone,
  PhoneCall,
  Radio,
  Receipt,
  Rocket,
  Save,
  Settings2,
  ShoppingBag,
  Sparkles,
  Star,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { draftBusinessSection, fillFromWebsite, publishBusinessSite, saveBusinessSite } from '@/actions/businessSite'
import { useWebsiteGate } from '@/components/services/connection/WebsiteConnection'
import { CodeWalkthrough } from '@/components/services/studio/CodeWalkthrough'
import { MetadataList, MetadataListItem } from '@/components/ui/astryx-metadata-list'
import { Button } from '@/components/ui/button'
import type { MemoryView } from '@/lib/brain/memory/memoryTypes'
import type { SiteSection } from '@/lib/business/siteContent'
import { guardAction } from '@/lib/clientActionErrors'
import { serviceGuide, type GuideService } from '@/lib/services/snippets'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { PART_LABEL, type Department, type DepartmentId, type DepartmentPart } from '../_lib/brainParts'
import type { ReviewsData, SitePartsData, SiteStatus } from '../_lib/loadPartsData'
import { BusinessProductsCard } from './BusinessProductsCard'
import { MemoryRow, TellTheBrain } from './MemoryPanel'
import { IconTile, LIST_THEME, PanelBadge, PanelBody, PanelHeader, PanelShell, PanelTabs, SectionLabel, useNarrow } from './panelKit'
import { AskForReview, ReviewsTab } from './ReviewsTab'
import { DocsSection, FooterSection, KeyDatesSection, LiveSection, ServicesSection, SocialSection, type SectionProps } from './sections'

export const DEPARTMENT_ICON: Record<DepartmentId, LucideIcon> = {
  sales: TrendingUp,
  support: LifeBuoy,
  marketing: Megaphone,
  finance: Wallet,
  ops: Settings2,
}

const PART_ICON: Record<DepartmentPart, LucideIcon> = {
  menu: ShoppingBag,
  live: Radio,
  docs: FileCheck2,
  contact: PhoneCall,
  links: Link2,
  reviews: Star,
  keyDates: CalendarDays,
}

/** Website content parts: which section of the site they edit, and what can fill them. */
const SITE_PART: Partial<Record<DepartmentPart, { section: SiteSection; ai: boolean; fromWebsite: boolean; guide: GuideService }>> = {
  menu: { section: 'services', ai: true, fromWebsite: false, guide: 'menu' },
  live: { section: 'live', ai: false, fromWebsite: false, guide: 'live' },
  docs: { section: 'docs', ai: false, fromWebsite: false, guide: 'docs' },
  contact: { section: 'footer', ai: true, fromWebsite: true, guide: 'contact' },
  links: { section: 'social', ai: false, fromWebsite: true, guide: 'links' },
  keyDates: { section: 'keyDates', ai: true, fromWebsite: false, guide: 'menu' },
}

type Tab = DepartmentPart | 'notes'
type Notes = { suggested: MemoryView[]; approved: MemoryView[] }

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/**
 * One department of the business brain as a popup over the Brain map: what it knows at a glance,
 * the website content it owns (edited here, one Save & publish for the whole site), and its own
 * notes from Memory. "Tell the Brain" at the bottom files a note straight into this department.
 */
export function DepartmentPanel(props: {
  department: Department
  open: boolean
  onOpenChange: (open: boolean) => void
  initialPart?: DepartmentPart
  site: SitePartsData
  reviews: ReviewsData
  notes: Notes
}) {
  const dirty = useRef(false)
  const onOpenChange = (next: boolean) => {
    if (!next && dirty.current && !window.confirm('You have unsaved changes. Close without saving?')) return
    if (!next) dirty.current = false
    props.onOpenChange(next)
  }
  return (
    <PanelShell open={props.open} onOpenChange={onOpenChange} size={props.department.parts.some((part) => SITE_PART[part]) ? 'lg' : 'md'}>
      <DepartmentBody {...props} dirtyRef={dirty} />
    </PanelShell>
  )
}

function DepartmentBody({
  department,
  initialPart,
  site,
  reviews,
  notes,
  dirtyRef,
}: {
  department: Department
  initialPart?: DepartmentPart
  site: SitePartsData
  reviews: ReviewsData
  notes: Notes
  dirtyRef: { current: boolean }
}) {
  const router = useRouter()
  const narrow = useNarrow()
  const requireWebsite = useWebsiteGate()
  const [content, setContent] = useState(site.content)
  const [saved, setSaved] = useState(() => JSON.stringify(site.content))
  const [status, setStatus] = useState<SiteStatus>(site.status)
  const [showGuide, setShowGuide] = useState(false)
  const [isSaving, startSaving] = useTransition()
  const [isPublishing, startPublishing] = useTransition()
  const [isDrafting, startDrafting] = useTransition()
  const [isReading, startReading] = useTransition()

  const waiting = notes.suggested.filter((memory) => memory.area === department.id)
  const kept = notes.approved.filter((memory) => memory.area === department.id)
  const [tab, setTab] = useState<Tab>(
    initialPart && department.parts.includes(initialPart) ? initialPart : waiting.length > 0 || department.parts.length === 0 ? 'notes' : department.parts[0],
  )

  const dirty = JSON.stringify(content) !== saved
  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty, dirtyRef])

  const sitePart = tab === 'notes' ? undefined : SITE_PART[tab]

  const save = (thenPublish = false) =>
    startSaving(
      guardAction(async () => {
        const result = await saveBusinessSite(content)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setContent(result.content)
        setSaved(JSON.stringify(result.content))
        setStatus(result.status)
        if (thenPublish) publish()
        else {
          toast.success("Saved! Publish whenever you're ready.")
          router.refresh()
        }
      }),
    )

  const publish = () =>
    startPublishing(
      guardAction(async () => {
        const result = await publishBusinessSite()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setStatus('PUBLISHED')
        toast.success("You're live! Your website and AI are using it now.")
        router.refresh()
      }),
    )

  const aiFill = (section: SiteSection, label: string) =>
    startDrafting(
      guardAction(async () => {
        const result = await draftBusinessSection(section, content)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setContent((current) => ({ ...current, ...result.patch }))
        toast.success(`Here's a draft for ${label}. Look it over, then save.`)
      }),
    )

  // Fills only empty fields and new accounts; the creator reviews, then saves.
  const readWebsite = () =>
    startReading(
      guardAction(async () => {
        const result = await fillFromWebsite(content)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setContent((current) => ({ ...current, ...result.patch }))
        if (result.added.length === 0) {
          toast.info(`Nothing new found on ${result.source}`)
          return
        }
        const searched = result.fromSearch.length ? ` (${result.fromSearch.join(', ')} found by Google search: please check)` : ''
        toast.success(`Added ${result.added.join(', ')}${searched}. Review, then Save`)
      }),
    )

  const glance = glanceRows({ department, site, reviews, content, keptCount: kept.length, waitingCount: waiting.length, onOpen: setTab })
  const sectionProps: SectionProps = { content, businessName: site.businessName, onChange: setContent }

  const badge = dirty ? (
    <PanelBadge tone="amber">Unsaved</PanelBadge>
  ) : waiting.length > 0 ? (
    <PanelBadge tone="amber">{waiting.length} to review</PanelBadge>
  ) : (
    <PanelBadge tone={kept.length ? 'emerald' : 'muted'}>{plural(kept.length, 'note')}</PanelBadge>
  )

  return (
    <>
      <PanelHeader icon={DEPARTMENT_ICON[department.id]} color={department.color} title={department.name} badge={badge} description={department.hint} />

      <PanelBody>
        <section className="flex flex-col gap-3" aria-label="At a glance">
          <SectionLabel>What {department.name} knows</SectionLabel>
          <div style={LIST_THEME}>
            <MetadataList label={{ position: 'start', width: narrow ? 104 : 132 }}>
              {glance.map((row) => (
                <MetadataListItem key={row.label} label={row.label} icon={<IconTile icon={row.icon} color={row.color} />}>
                  {row.value}
                </MetadataListItem>
              ))}
              <MetadataListItem label="Your AI" icon={<IconTile icon={Sparkles} color="#64748B" />}>
                <span className="text-muted-foreground">{department.uses}</span>
              </MetadataListItem>
            </MetadataList>
          </div>
        </section>

        <section className="flex flex-col gap-3" aria-label={`${department.name} content`}>
          {department.parts.length ? (
            <PanelTabs<Tab>
              label={`${department.name} sections`}
              value={tab}
              onChange={(next) => {
                setTab(next)
                setShowGuide(false)
              }}
              tabs={[
                ...department.parts.map((part) => ({ id: part as Tab, label: PART_LABEL[part] })),
                { id: 'notes', label: 'Notes', count: kept.length + waiting.length, alert: waiting.length > 0 },
              ]}
            />
          ) : null}

          {tab === 'notes' ? (
            <NotesList department={department} waiting={waiting} kept={kept} />
          ) : tab === 'reviews' ? (
            <ReviewsTab data={reviews} />
          ) : sitePart ? (
            <div className="flex flex-col gap-3">
              <SectionLabel
                right={
                  <div className="flex flex-wrap gap-1.5">
                    {sitePart.fromWebsite ? (
                      <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={readWebsite} disabled={isReading}>
                        {isReading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Globe className="h-3.5 w-3.5" aria-hidden />}
                        {isReading ? 'Reading…' : 'Grab from my website'}
                      </Button>
                    ) : null}
                    {sitePart.ai ? (
                      <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => aiFill(sitePart.section, PART_LABEL[tab as DepartmentPart])} disabled={isDrafting}>
                        {isDrafting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
                        Let AI fill it
                      </Button>
                    ) : null}
                  </div>
                }
              >
                {PART_LABEL[tab as DepartmentPart]}
              </SectionLabel>

              {tab === 'menu' ? (
                <>
                  <BusinessProductsCard projects={site.projects} linkedIds={site.linkedProjectIds} />
                  <ServicesSection {...sectionProps} />
                </>
              ) : null}
              {tab === 'live' ? <LiveSection {...sectionProps} sessions={site.liveSessions} /> : null}
              {tab === 'docs' ? (
                <>
                  <DocsSection {...sectionProps} />
                  <p className="text-muted-foreground text-xs">
                    Customers can print these as a checklist or save it as a PDF:{' '}
                    <a href={`${site.publicHref}/documents`} target="_blank" rel="noopener noreferrer" className="text-primary font-medium underline">
                      open the printable page
                    </a>
                    . It shows what is published.
                  </p>
                </>
              ) : null}
              {tab === 'contact' ? <FooterSection {...sectionProps} /> : null}
              {tab === 'links' ? <SocialSection {...sectionProps} /> : null}
              {tab === 'keyDates' ? <KeyDatesSection {...sectionProps} /> : null}

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <a
                  href={site.publicHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-muted-foreground hover:bg-muted/60 hover:text-foreground inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  Open your page
                </a>
                <button
                  type="button"
                  aria-expanded={showGuide}
                  onClick={() => setShowGuide((current) => !current)}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors',
                    showGuide ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  <Code2 className="h-3.5 w-3.5" aria-hidden />
                  Add to your website
                </button>
              </div>
              {showGuide ? <Guide service={sitePart.guide} publicHref={site.publicHref} published={status === 'PUBLISHED'} /> : null}
            </div>
          ) : null}
        </section>
      </PanelBody>

      {tab === 'notes' ? (
        <TellTheBrain area={department.id} placeholder={NOTE_PLACEHOLDER[department.id]} />
      ) : tab === 'reviews' ? (
        <AskForReview baseUrl={reviews.baseUrl} />
      ) : (
        <SaveBar
          dirty={dirty}
          status={status}
          saving={isSaving}
          publishing={isPublishing}
          onSave={() => save(false)}
          onPublish={() => {
            const run = () => (dirty ? save(true) : publish())
            // The first publish needs the website connection; later ones don't.
            if (site.publishedAt) run()
            else requireWebsite(run)
          }}
        />
      )}
    </>
  )
}

const NOTE_PLACEHOLDER: Record<DepartmentId, string> = {
  sales: 'Couples who book together get 10% off.',
  support: 'Refund requests go to the owner, never promise one in chat.',
  marketing: 'We post a client story every Friday on Instagram.',
  finance: 'We take card or bank transfer; no cash.',
  ops: 'Most orders are ready in 3 business days.',
}

function Guide({ service, publicHref, published }: { service: GuideService; publicHref: string; published: boolean }) {
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])
  return (
    <CodeWalkthrough
      steps={serviceGuide(service, `${origin}${publicHref}`)}
      notice={published ? null : 'Not published yet. Publish so your page, the SDK and your AI use this content.'}
    />
  )
}

function NotesList({ department, waiting, kept }: { department: Department; waiting: MemoryView[]; kept: MemoryView[] }) {
  if (!waiting.length && !kept.length) {
    return (
      <p className="text-muted-foreground px-1 py-6 text-center text-[12.5px]">
        No {department.name.toLowerCase()} notes yet. Memory files what it learns here, or tell the Brain below.
      </p>
    )
  }
  return (
    <ul className="divide-border flex flex-col divide-y">
      {waiting.map((memory) => (
        <MemoryRow key={memory.id} memory={memory} waiting />
      ))}
      {kept.map((memory) => (
        <MemoryRow key={memory.id} memory={memory} />
      ))}
    </ul>
  )
}

function SaveBar({
  dirty,
  status,
  saving,
  publishing,
  onSave,
  onPublish,
}: {
  dirty: boolean
  status: SiteStatus
  saving: boolean
  publishing: boolean
  onSave: () => void
  onPublish: () => void
}) {
  const line = dirty ? 'Unsaved changes' : status === 'PUBLISHED' ? 'Saved and live on your website' : status === 'STALE' ? 'Saved, not published yet' : 'Draft, not published yet'
  return (
    <div className="bg-muted/30 flex items-center justify-between gap-3 border-t px-5 py-3">
      <span className="text-muted-foreground flex min-w-0 items-center gap-2 text-[12px]">
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dirty ? 'bg-amber-500' : status === 'PUBLISHED' ? 'bg-emerald-500' : 'bg-zinc-500')} aria-hidden />
        <span className="truncate">{line}</span>
      </span>
      <div className="flex shrink-0 gap-1.5">
        <Button size="sm" variant="outline" className="h-8" onClick={onSave} disabled={!dirty || saving}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Save className="h-3.5 w-3.5" aria-hidden />}
          Save
        </Button>
        <Button size="sm" className="h-8" onClick={onPublish} disabled={saving || publishing || (!dirty && status === 'PUBLISHED')}>
          {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Rocket className="h-3.5 w-3.5" aria-hidden />}
          {dirty ? 'Save & publish' : 'Publish'}
        </Button>
      </div>
    </div>
  )
}

type GlanceRow = { label: string; icon: LucideIcon; color: string; value: ReactNode }

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>
}

/** The department's numbers, live from what is being edited. A part's row opens its tab. */
function glanceRows({
  department,
  site,
  reviews,
  content,
  keptCount,
  waitingCount,
  onOpen,
}: {
  department: Department
  site: SitePartsData
  reviews: ReviewsData
  content: SitePartsData['content']
  keptCount: number
  waitingCount: number
  onOpen: (tab: Tab) => void
}): GlanceRow[] {
  const open = (tab: Tab, children: ReactNode) => (
    <button type="button" onClick={() => onOpen(tab)} className="hover:text-foreground text-left underline-offset-4 hover:underline">
      {children}
    </button>
  )
  const active = content.services.filter((service) => service.active)
  const footer = content.footer
  const rows: GlanceRow[] = []

  for (const part of department.parts) {
    const base = { label: PART_LABEL[part], icon: PART_ICON[part], color: department.color }
    if (part === 'menu') {
      rows.push({
        ...base,
        value: open('menu', active.length || site.offers.length ? <>{plural(active.length, 'service')} · {plural(site.offers.length, 'offer')}</> : <Muted>Add what you sell, with order links</Muted>),
      })
    }
    if (part === 'live') {
      const shown = site.liveSessions.filter((session) => session.joinUrl && !content.live.hiddenSlugs.includes(session.slug)).length
      rows.push({
        ...base,
        value: open('live', !content.live.enabled ? <Muted>Off on your website</Muted> : site.liveSessions.length ? `${shown} of ${site.liveSessions.length} upcoming shown` : <Muted>No webinars scheduled in Projects</Muted>),
      })
    }
    if (part === 'docs') {
      const names = content.docs.map((doc) => doc.name).filter(Boolean)
      rows.push({
        ...base,
        value: open('docs', content.docs.length ? <>{plural(content.docs.length, 'document')}{names.length ? <Muted> · {names.slice(0, 2).join(', ')}</Muted> : null}</> : <Muted>Add forms and PDFs customers need</Muted>),
      })
    }
    if (part === 'contact') {
      const reach = footer.phone || footer.email
      rows.push({ ...base, value: open('contact', reach ? <>{reach}{footer.hours ? <Muted> · {footer.hours}</Muted> : null}</> : <Muted>Add a phone or email</Muted>) })
    }
    if (part === 'links') {
      const platforms = content.social.accounts.map((account) => account.platform)
      rows.push({
        ...base,
        value: open('links', platforms.length ? <>{plural(platforms.length, 'account')}<Muted> · {platforms.slice(0, 4).join(', ')}</Muted></> : <Muted>Add your social accounts</Muted>),
      })
    }
    if (part === 'reviews') {
      const shown = reviews.reviews.filter((review) => review.status === 'APPROVED')
      const fresh = reviews.reviews.filter((review) => review.status === 'SUBMITTED').length
      const rated = shown.map((review) => review.rating).filter((rating): rating is number => typeof rating === 'number')
      const average = rated.length ? Math.round((rated.reduce((sum, rating) => sum + rating, 0) / rated.length) * 10) / 10 : null
      rows.push({
        ...base,
        value: open(
          'reviews',
          <>
            {shown.length} on website{average ? ` · ${average}★` : ''}
            {fresh ? <span className="text-amber-600 dark:text-amber-400"> · {fresh} new</span> : null}
          </>,
        ),
      })
    }
    if (part === 'keyDates') {
      const today = new Date().toISOString().slice(0, 10)
      const next = content.keyDates.filter((date) => date.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]
      rows.push({
        ...base,
        value: open('keyDates', content.keyDates.length ? <>{plural(content.keyDates.length, 'date')}{next ? <Muted> · next: {next.title || next.date}</Muted> : null}</> : <Muted>Add fees, deadlines and promos</Muted>),
      })
    }
  }

  // Finance reads the prices Sales keeps; Operations reads the hours Support keeps. Edited there.
  if (department.id === 'finance') {
    const priced = active.filter((service) => service.price.trim()).length
    rows.unshift({
      label: 'Prices',
      icon: Receipt,
      color: department.color,
      value: active.length ? <>{priced} of {plural(active.length, 'service')} priced<Muted> · set in Sales → Menu</Muted></> : <Muted>No services yet · add them in Sales → Menu</Muted>,
    })
  }
  if (department.id === 'ops') {
    rows.push(
      { label: 'Hours', icon: CalendarDays, color: department.color, value: footer.hours || <Muted>Not set · add in Support → Contact</Muted> },
      { label: 'Location', icon: Globe, color: department.color, value: footer.address || <Muted>Not set · add in Support → Contact</Muted> },
    )
  }

  rows.push({
    label: 'Notes',
    icon: BrainCircuit,
    color: '#8B5CF6',
    value: open(
      'notes',
      <>
        {keptCount} kept
        {waitingCount ? <span className="text-amber-600 dark:text-amber-400"> · {waitingCount} to review</span> : null}
      </>,
    ),
  })
  return rows
}
