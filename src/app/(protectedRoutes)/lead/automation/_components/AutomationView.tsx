'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition, type ReactNode } from 'react'
import { Check, Loader2, MessageCircle, Sparkles } from 'lucide-react'
import { findLeadMatchesAction } from '@/actions/agentRequests'
import { setLeadOutcome } from '@/actions/leadApproach'
import { listMauticCampaignsAction, saveAutomationRulesAction } from '@/actions/leadAutomation'
import { approveLeadResearch, skipLeadResearch } from '@/actions/whatsappLeads'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { guardAction } from '@/lib/clientActionErrors'
import { approachChannelLabel } from '@/lib/leads/approach'
import type { AutomationData, ResearchWaiting, ReviewLead, WaitingLead, WaitingState } from '@/lib/leads/automation/automationData'
import { RESEARCH_PER_DAY, sanitizeAutomationRules, type AutomationRules } from '@/lib/leads/automation/rules'
import type { MauticCampaign } from '@/lib/leads/mautic/mauticClient'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { SortSettingsForm } from '../../_components/SortSettingsForm'
import type { CallGuideSettings } from '@/lib/leads/callGuide/guide'
import type { MorningSummarySetting as MorningSummary } from '@/lib/leads/morningSummarySetting'
import { MorningSummarySetting } from './MorningSummarySetting'
import { CallGuideEditor } from './CallGuideEditor'

const plural = (count: number, word: string) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`

const DAY_MS = 86_400_000

function daysAgo(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / DAY_MS)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

function inDays(iso: string): string {
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / DAY_MS)
  return days <= 0 ? 'at the next check' : days === 1 ? 'tomorrow' : `in ${days} days`
}

const WAITING_STATE: Record<WaitingState, { label: string; className: string }> = {
  waiting: { label: 'No reply yet', className: 'text-muted-foreground' },
  replied: { label: 'Replied: answer in Messages', className: 'text-emerald-600 dark:text-emerald-400' },
  emailing: { label: 'Mautic follow-up emails running', className: 'text-sky-600 dark:text-sky-400' },
  opened: { label: 'Opened a follow-up email', className: 'text-sky-600 dark:text-sky-400' },
  stopped: { label: 'Follow-up emails stopped', className: 'text-muted-foreground' },
}

/**
 * Lead → Automation: how far each lead got (found → won), the ones worth studying, the ones
 * waiting for a reply after an approach, and the rules that run by themselves in between.
 */
export function AutomationView({
  data,
  callGuide,
  morningSummary,
}: {
  data: AutomationData
  callGuide: CallGuideSettings
  morningSummary: MorningSummary
}) {
  const router = useRouter()
  const [finding, startFinding] = useTransition()

  const findMatches = () =>
    startFinding(
      guardAction(async () => {
        const result = await findLeadMatchesAction()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        const { looked, matched } = result.data
        if (looked === 0) toast.info('No new leads to check', { description: 'Every open lead with an email was checked recently.' })
        else if (matched === 0) toast.info(`Checked ${plural(looked, 'lead')}`, { description: 'None clearly needs what you sell yet.' })
        else toast.success(`${plural(matched, 'match')} found`, { description: 'They are in To review, each with an email waiting in Notifications.' })
        router.refresh()
      }),
    )

  return (
    <PlainControls>
      <div className="h-full overflow-y-auto overscroll-contain pb-12 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pt-6">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold">Lead automation</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Leads are found and researched by themselves. You study the best ones and approve them; after an approach, a
                follow-up goes out when nobody answers.
              </p>
            </div>
            <Button variant="outline" onClick={findMatches} disabled={finding}>
              {finding ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
              {finding ? 'Checking your leads…' : 'Match leads to your offers'}
            </Button>
          </header>

          <Funnel steps={data.funnel} />

          <ToReview leads={data.toReview} total={data.toReviewTotal} research={data.researchWaiting} minFit={data.rules.shortlist.minFit} />

          <Waiting leads={data.waiting} total={data.waitingTotal} />

          <Rules data={data} />

          <CallGuideEditor initial={callGuide} />
          <MorningSummarySetting initial={morningSummary} />

          {data.unpaidOrders ? (
            <p className="text-xs text-muted-foreground">
              {plural(data.unpaidOrders, 'order')} started in the last two weeks and not paid.{' '}
              <Link href="/projects" className="font-medium text-foreground underline-offset-2 hover:underline">
                Open Projects
              </Link>
            </p>
          ) : null}
        </div>
      </div>
    </PlainControls>
  )
}

function Funnel({ steps }: { steps: AutomationData['funnel'] }) {
  return (
    <nav aria-label="Lead funnel" className="grid grid-cols-4 border-l border-t border-border lg:grid-cols-7">
      {steps.map((step) => (
        <Link
          key={step.id}
          href={step.href}
          className="group flex min-w-0 flex-col gap-0.5 border-b border-r border-border px-2.5 py-2 transition-colors hover:bg-muted/40"
        >
          <span className="truncate font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{step.label}</span>
          <span
            className={cn(
              'text-xl font-semibold tabular-nums',
              step.id === 'won' && step.count ? 'text-emerald-600 dark:text-emerald-400' : '',
              step.id === 'toReview' && step.count ? 'text-indigo-600 dark:text-indigo-400' : '',
              !step.count && 'text-muted-foreground/60',
            )}
          >
            {step.count.toLocaleString('en-US')}
          </span>
        </Link>
      ))}
    </nav>
  )
}

function Section({ id, title, meta, intro, children }: { id: string; title: string; meta?: string; intro: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {meta ? <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{meta}</span> : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{intro}</p>
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** Hide a row at once and run the action; a failure brings it back. */
function useRowAction() {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [gone, setGone] = useState<Set<string>>(() => new Set())
  const [, startTransition] = useTransition()

  const run = (id: string, action: () => Promise<{ ok: true; note?: string } | { ok: false; error: string }>, success?: (note?: string) => void) => {
    setBusy(id)
    startTransition(
      guardAction(async () => {
        const result = await action()
        setBusy(null)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setGone((current) => new Set(current).add(id))
        success?.(result.note)
        router.refresh()
      }),
    )
  }
  return { busy, gone, run }
}

function ToReview({ leads, total, research, minFit }: { leads: ReviewLead[]; total: number; research: ResearchWaiting[]; minFit: number }) {
  const { busy, gone, run } = useRowAction()
  const openResearch = research.filter((lead) => !gone.has(lead.id))
  const openLeads = leads.filter((lead) => !gone.has(lead.id))
  const count = Math.max(0, total - leads.length + openLeads.length) + openResearch.length

  return (
    <Section
      id="to-review"
      title="To review"
      meta={count ? `${plural(count, 'lead')}` : undefined}
      intro={`Leads with a fit of ${minFit}% or more, and people your WhatsApp AI talked to. Study one, then approve it on its page with how you'll approach them.`}
    >
      {openResearch.length || openLeads.length ? (
        <ul className="divide-y divide-border border border-border">
          {openResearch.map((lead) => (
            <li key={lead.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <MessageCircle className="h-4 w-4 shrink-0 text-green-500" aria-hidden />
              <Link href={`/lead/${lead.id}`} className="min-w-0 flex-1 hover:underline">
                <span className="block truncate text-sm font-medium">{lead.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  WhatsApp ·{' '}
                  {[lead.company, lead.email, lead.website?.replace(/^https?:\/\//, ''), lead.phone].filter(Boolean).join(' · ')}
                </span>
              </Link>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => run(lead.id, () => skipLeadResearch(lead.id))}
              >
                Not now
              </Button>
              <Button
                size="sm"
                disabled={busy !== null}
                onClick={() =>
                  run(
                    lead.id,
                    () => approveLeadResearch(lead.id),
                    (note) => toast.success(`${lead.name} researched`, { description: note ?? 'Your WhatsApp AI uses it the next time they write.' }),
                  )
                }
              >
                {busy === lead.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
                {busy === lead.id ? 'Researching…' : 'Approve research'}
              </Button>
            </li>
          ))}
          {openLeads.map((lead) => (
            <li key={lead.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <span
                className={cn(
                  'w-11 shrink-0 text-center font-mono text-xs font-semibold tabular-nums',
                  lead.fit >= 85 ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400',
                )}
                title="Fit with your business"
              >
                {lead.fit}%
              </span>
              <Link href={`/lead/${lead.id}`} className="min-w-0 flex-1 hover:underline">
                <span className="block truncate text-sm font-medium">{lead.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[lead.detail, lead.reason === 'match' ? 'AI match, its email waits in Notifications' : null].filter(Boolean).join(' · ') ||
                    'Researched'}
                </span>
              </Link>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => run(lead.id, () => setLeadOutcome(lead.id, 'NOT_A_FIT'))}
              >
                {busy === lead.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                Not a fit
              </Button>
              <Button size="sm" asChild>
                <Link href={`/lead/${lead.id}`}>Study</Link>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          Nothing to review. New leads are researched every morning and the best ones land here.
        </p>
      )}
      {openLeads.length < total - (leads.length - openLeads.length) ? (
        <p className="mt-2 text-xs text-muted-foreground">Showing the newest {openLeads.length}. The rest come up as you review these.</p>
      ) : null}
    </Section>
  )
}

function Waiting({ leads, total }: { leads: WaitingLead[]; total: number }) {
  const { busy, gone, run } = useRowAction()
  const open = leads.filter((lead) => !gone.has(lead.id))
  return (
    <Section
      id="waiting"
      title="Waiting for a reply"
      meta={total ? plural(total - (leads.length - open.length), 'lead') : undefined}
      intro="You approached them. A reply in Messages stops the follow-ups; mark how it ended when you know."
    >
      {open.length ? (
        <ul className="divide-y divide-border border border-border">
          {open.map((lead) => {
            const state = WAITING_STATE[lead.state]
            return (
              <li key={lead.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <Link href={`/lead/${lead.id}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block truncate text-sm font-medium">
                    {lead.name}
                    {lead.detail ? <span className="font-normal text-muted-foreground"> · {lead.detail}</span> : null}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {approachChannelLabel(lead.channel)} {daysAgo(lead.approachedAt)}
                    {lead.followUpRound ? ` · follow-up ${lead.followUpRound}` : ''} ·{' '}
                    <span className={state.className}>{state.label}</span>
                    {lead.followUpAt ? ` · follows up ${inDays(lead.followUpAt)}` : ''}
                  </span>
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => run(lead.id, () => setLeadOutcome(lead.id, 'NOT_A_FIT'))}
                >
                  Not a fit
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => run(lead.id, () => setLeadOutcome(lead.id, 'WON'), () => toast.success(`${lead.name} won`))}
                >
                  {busy === lead.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
                  Won
                </Button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          Nobody waiting. When you mark a lead approached on the calendar, it waits here until they answer.
        </p>
      )}
    </Section>
  )
}

function RuleCard({
  title,
  on,
  onToggle,
  intro,
  children,
}: {
  title: string
  on?: boolean
  onToggle?: (on: boolean) => void
  intro: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-r border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium">{title}</h3>
        {onToggle ? <Switch checked={on} onCheckedChange={onToggle} aria-label={`${title} on`} /> : null}
      </div>
      <p className="text-xs text-muted-foreground">{intro}</p>
      {children ? <div className={cn('flex flex-col gap-2 text-sm', on === false && 'pointer-events-none opacity-50')}>{children}</div> : null}
    </div>
  )
}

function NumberField({
  label,
  value,
  min,
  max,
  suffix,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  suffix?: string
  onChange: (value: number) => void
}) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs">{label}</span>
      <Input
        type="number"
        min={min}
        max={max}
        className="h-8 w-20"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onBlur={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
      />
      {suffix ? <span className="text-xs text-muted-foreground">{suffix}</span> : null}
    </label>
  )
}

type CampaignState = { status: 'loading' } | { status: 'off' } | { status: 'error'; error: string } | { status: 'ready'; campaigns: MauticCampaign[] }

function Rules({ data }: { data: AutomationData }) {
  const router = useRouter()
  const [rules, setRules] = useState<AutomationRules>(data.rules)
  const [saved, setSaved] = useState(() => JSON.stringify(data.rules))
  const [saving, startSaving] = useTransition()
  const [campaigns, setCampaigns] = useState<CampaignState>(data.mauticConnected ? { status: 'loading' } : { status: 'off' })
  const dirty = JSON.stringify(rules) !== saved

  useEffect(() => {
    if (!data.mauticConnected) return
    let live = true
    listMauticCampaignsAction()
      .then((result) => {
        if (!live) return
        if (!result.ok) setCampaigns({ status: 'error', error: result.error })
        else if (!result.connected) setCampaigns({ status: 'off' })
        else setCampaigns({ status: 'ready', campaigns: result.campaigns })
      })
      .catch(() => live && setCampaigns({ status: 'error', error: 'Couldn’t read your Mautic campaigns.' }))
    return () => {
      live = false
    }
  }, [data.mauticConnected])

  const save = () =>
    startSaving(
      guardAction(async () => {
        const result = await saveAutomationRulesAction(sanitizeAutomationRules(rules))
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setRules(result.rules)
        setSaved(JSON.stringify(result.rules))
        toast.success('Rules saved')
        router.refresh()
      }),
    )

  const set = <K extends keyof AutomationRules>(key: K, value: Partial<AutomationRules[K]>) =>
    setRules((current) => ({ ...current, [key]: { ...current[key], ...value } }))

  const campaignName =
    campaigns.status === 'ready' ? campaigns.campaigns.find((c) => c.id === rules.followUp.mauticCampaignId)?.name : undefined

  return (
    <section id="rules" className="scroll-mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Rules</h2>
          <p className="mt-1 text-xs text-muted-foreground">What runs by itself. Approving and approaching stay yours.</p>
        </div>
        <div className="flex items-center gap-2">
          {dirty ? (
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setRules(JSON.parse(saved) as AutomationRules)}>
              Undo changes
            </Button>
          ) : null}
          <Button size="sm" disabled={!dirty || saving} onClick={save}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {saving ? 'Saving…' : dirty ? 'Save rules' : 'Saved'}
          </Button>
        </div>
      </div>

      <div className="mt-3 grid border-l border-t border-border md:grid-cols-2 lg:grid-cols-3">
        {/* Set on Lead → Import (the Google Maps tile), so there is one place to change it. */}
        <RuleCard
          title="1. Find"
          intro={
            !data.area.location || !data.area.niche
              ? 'Not set up yet. Say what to look for and where on the Google Maps tile in Import.'
              : rules.find.on
                ? `Every morning, ${rules.find.perDay} new ${data.area.niche} in ${data.area.location}, until ${rules.find.batchSize} are waiting for you to check.`
                : `Off. It would look for ${data.area.niche} in ${data.area.location}.`
          }
        >
          <Link href="/lead/import" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            Change it in Import
          </Link>
        </RuleCard>

        <RuleCard
          title="2. Research"
          on={rules.research.on}
          onToggle={(on) => set('research', { on })}
          intro="Half an hour later, look up the new Maps and imported leads and score how well each fits your business."
        >
          <NumberField
            label="Leads per day"
            value={rules.research.perDay}
            min={RESEARCH_PER_DAY.min}
            max={RESEARCH_PER_DAY.max}
            onChange={(perDay) => set('research', { perDay })}
          />
        </RuleCard>

        <RuleCard title="3. Shortlist" intro="Leads that fit at least this well go to To review. The rest stay in the lead list.">
          <NumberField
            label="Fit at least"
            value={rules.shortlist.minFit}
            min={0}
            max={100}
            suffix="%"
            onChange={(minFit) => set('shortlist', { minFit })}
          />
        </RuleCard>

        <RuleCard title="4. Sort" intro="What Sort on the calendar uses to book your approved leads.">
          <SortSettingsForm title={false} value={rules.sort} onChange={(sort) => setRules((current) => ({ ...current, sort }))} />
        </RuleCard>

        <RuleCard
          title="5. Follow up"
          on={rules.followUp.on}
          onToggle={(on) => set('followUp', { on })}
          intro={
            rules.followUp.mauticCampaignId
              ? `No reply after the wait: they go into your Mautic campaign${campaignName ? ` “${campaignName}”` : ''} once (if they have an email), and back to Ready to approach after that.`
              : 'No reply after the wait: they go back to Ready to approach for another call or WhatsApp.'
          }
        >
          <NumberField
            label="Wait"
            value={rules.followUp.afterDays}
            min={1}
            max={30}
            suffix="days"
            onChange={(afterDays) => set('followUp', { afterDays })}
          />
          <NumberField
            label="Back to Ready"
            value={rules.followUp.maxRounds}
            min={0}
            max={5}
            suffix="times at most"
            onChange={(maxRounds) => set('followUp', { maxRounds })}
          />
          <MauticPicker
            state={campaigns}
            value={rules.followUp.mauticCampaignId}
            onChange={(mauticCampaignId) => set('followUp', { mauticCampaignId })}
          />
        </RuleCard>

        <RuleCard
          title="When they answer"
          intro="A reply in Messages (email or WhatsApp) or a booked meeting stops the emails. A click in a follow-up email stops them too and brings the lead back to Ready as High priority: call them while they're looking."
        />
      </div>
    </section>
  )
}

function MauticPicker({ state, value, onChange }: { state: CampaignState; value: number | null; onChange: (id: number | null) => void }) {
  if (state.status === 'off') {
    return (
      <p className="text-xs text-muted-foreground">
        Emails need Mautic.{' '}
        <Link href="/lead/import" className="font-medium text-foreground underline-offset-2 hover:underline">
          Connect it in Lead → Import
        </Link>
      </p>
    )
  }
  if (state.status === 'loading') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Reading your Mautic campaigns…
      </p>
    )
  }
  if (state.status === 'error') return <p className="text-xs text-destructive">{state.error}</p>
  const known = value === null || state.campaigns.some((campaign) => campaign.id === value)
  return (
    <label className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs">Mautic campaign</span>
      <select
        className="h-8 min-w-0 flex-1 border border-input bg-background px-2 text-sm"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">No emails</option>
        {state.campaigns.map((campaign) => (
          <option key={campaign.id} value={campaign.id}>
            {campaign.name}
            {campaign.published ? '' : ' (not published)'}
          </option>
        ))}
        {!known && value !== null ? <option value={value}>Campaign {value} (not found)</option> : null}
      </select>
    </label>
  )
}
