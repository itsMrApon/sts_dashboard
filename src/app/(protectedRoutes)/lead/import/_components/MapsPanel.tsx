'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Loader2, MapPin, Sparkles } from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { guardAction } from '@/lib/clientActionErrors'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { saveDefaultSearchAction } from '@/actions/defaultSearch'
import { syncBusinessLeads } from '@/actions/callIntel'
import { FIND_PER_DAY } from '@/lib/leads/automation/rules'
import type { LeadIntelData } from '@/lib/leads/import/leadIntelData'
import { MAPS_LOCATION_SUGGESTIONS, MAPS_NICHE_SUGGESTIONS } from '@/lib/leads/leadFindSuggestions'
import { searchTypes } from '@/lib/leads/searchTypes'
import { SuggestField } from '../../_components/SuggestField'

type DefaultSearchData = LeadIntelData['defaultSearch']
type Tab = 'daily' | 'once'

const PER_DAY = [5, 10, 15, 20].filter((n) => n >= FIND_PER_DAY.min && n <= FIND_PER_DAY.max)
const BATCH_SIZES = [50, 100, 200, 500]
const LABEL_CLASS = 'text-muted-foreground font-mono text-[11px] font-normal tracking-wider uppercase'

/** 01:00 UTC in the creator's own time, worked out in the browser after it loads. */
function useLocalRunTime(): string | null {
  const [time, setTime] = useState<string | null>(null)
  useEffect(() => {
    const run = new Date()
    run.setUTCHours(1, 0, 0, 0)
    setTime(run.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))
  }, [])
  return time
}

/** Where the Default search stands, in one line: for the Maps tile and the panel. */
export function defaultSearchState(search: DefaultSearchData, hasSource: boolean): { line: string; waiting: boolean } {
  const { batch, find } = search
  if (!search.niche || !search.location) return { line: 'Set what to look for', waiting: false }
  if (!find.on) return { line: 'Every morning is off', waiting: false }
  if (!hasSource) return { line: 'Needs a Serper key', waiting: false }
  if (!batch) return { line: 'First leads tomorrow morning', waiting: false }
  if (batch.collected < find.batchSize) return { line: `${batch.collected} of ${find.batchSize} · ${batch.unchecked} to check`, waiting: false }
  if (batch.unchecked > 0) return { line: `Paused · check ${batch.unchecked} to go on`, waiting: true }
  return { line: 'Batch done · next one tomorrow', waiting: false }
}

/**
 * Lead → Import → Google Maps. One place for the Maps search: what it looks for every morning
 * (the Default search, which fills a batch and pauses until you've checked it), and a one-off
 * search now that leaves the morning search as it is.
 */
export function MapsPanel({
  search,
  serperConfigured,
  serperLink,
  n8nDaily,
  recentSearches,
  onClose,
}: {
  search: DefaultSearchData
  serperConfigured: boolean
  serperLink: string
  /** An n8n workflow also adds to the batch every morning (picked on the n8n tile). */
  n8nDaily: boolean
  recentSearches: Array<{ location: string; niche: string }>
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>('daily')

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="cfg-flat max-h-[90dvh] gap-0 overflow-y-auto rounded-none p-0 sm:max-w-lg">
        <PlainControls>
          <DialogHeader className="border-b px-5 pt-5 pb-4">
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="size-4" aria-hidden /> Google Maps
            </DialogTitle>
            <DialogDescription>Businesses near you, found by kind of business.</DialogDescription>
          </DialogHeader>

          <div role="tablist" aria-label="Google Maps search" className="grid grid-cols-2 border-b">
            {(
              [
                ['daily', 'Every morning'],
                ['once', 'Search once now'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`maps-tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`maps-panel-${id}`}
                onClick={() => setTab(id)}
                className={cn(
                  'border-b-2 px-4 py-2.5 font-mono text-[11px] tracking-wider uppercase transition-colors',
                  tab === id ? 'border-foreground text-foreground' : 'text-muted-foreground hover:text-foreground border-transparent',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`maps-panel-${tab}`} aria-labelledby={`maps-tab-${tab}`} className="px-5 pt-4 pb-5">
            {!serperConfigured ? (
              <p className="mb-4 border border-amber-500/40 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                Maps search runs on your Serper key.{' '}
                <Link href={serperLink} className="underline underline-offset-2">
                  Add it in Integrations
                </Link>
              </p>
            ) : null}
            {tab === 'daily' ? (
              <EveryMorning search={search} serperConfigured={serperConfigured} n8nDaily={n8nDaily} />
            ) : (
              <SearchOnce search={search} serperConfigured={serperConfigured} recentSearches={recentSearches} onDone={onClose} />
            )}
          </div>
        </PlainControls>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className={LABEL_CLASS}>
        {label}
      </Label>
      {children}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  )
}

function EveryMorning({
  search,
  serperConfigured,
  n8nDaily,
}: {
  search: DefaultSearchData
  serperConfigured: boolean
  n8nDaily: boolean
}) {
  const router = useRouter()
  const runTime = useLocalRunTime()
  const [pending, startTransition] = useTransition()
  const [niche, setNiche] = useState(search.niche)
  const [location, setLocation] = useState(search.location)
  const [on, setOn] = useState(search.find.on)
  const [perDay, setPerDay] = useState(search.find.perDay)
  const [batchSize, setBatchSize] = useState(search.find.batchSize)

  const saved = search.find
  const dirty =
    niche.trim() !== search.niche ||
    location.trim() !== search.location ||
    on !== saved.on ||
    perDay !== saved.perDay ||
    batchSize !== saved.batchSize
  const types = useMemo(() => searchTypes(niche), [niche])
  const sizes = BATCH_SIZES.includes(batchSize) ? BATCH_SIZES : [...BATCH_SIZES, batchSize].sort((a, b) => a - b)
  const hasSource = serperConfigured || n8nDaily
  const state = defaultSearchState(search, hasSource)
  const { batch } = search
  const share = batch ? Math.min(100, Math.round((batch.collected / saved.batchSize) * 100)) : 0

  function save() {
    startTransition(
      guardAction(async () => {
        const res = await saveDefaultSearchAction({ niche, location, on, perDay, batchSize, n8nScriptId: saved.n8nScriptId })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        toast.success(on ? 'Saved' : 'Saved and switched off', {
          description: on ? `${perDay} new leads every morning, until ${batchSize} are waiting for you.` : undefined,
        })
        router.refresh()
      }),
    )
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <div className="flex items-center justify-between gap-4 border px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium">Find new leads every morning</p>
          <p className="text-muted-foreground text-xs">At {runTime ?? '01:00 UTC'}, by itself.</p>
        </div>
        <Switch checked={on} onCheckedChange={setOn} aria-label="Find new leads every morning" />
      </div>

      <div className={cn('space-y-4', !on && 'opacity-60')}>
        <Field
          label="Kind of business"
          htmlFor="maps-daily-niche"
          hint={
            <>
              {types.length > 1 ? `${types.length} kinds, one each morning in turn. ` : 'As you’d type it in Google Maps. Separate several with commas. '}
              Maps can’t tell who needs a front desk; each lead’s fit is scored after it comes in.
            </>
          }
        >
          <Input
            id="maps-daily-niche"
            value={niche}
            onChange={(e) => setNiche(e.target.value)}
            placeholder="dental clinic, law office, real estate agency"
            maxLength={255}
            autoComplete="off"
          />
        </Field>

        <Field label="Where" htmlFor="maps-daily-location">
          <Input
            id="maps-daily-location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Queens, New York"
            maxLength={255}
            autoComplete="off"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="New each morning" htmlFor="maps-daily-per-day">
            <Select value={String(perDay)} onValueChange={(value) => setPerDay(Number(value))}>
              <SelectTrigger id="maps-daily-per-day" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PER_DAY.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} leads
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Pause at" htmlFor="maps-daily-batch">
            <Select value={String(batchSize)} onValueChange={(value) => setBatchSize(Number(value))}>
              <SelectTrigger id="maps-daily-batch" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sizes.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} to check
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <p className="text-muted-foreground -mt-2 text-xs">
          When that many are waiting, nothing new comes in until you’ve checked them all. Then a new batch starts.
        </p>
      </div>

      <div className="border-t pt-4">
        <div className="flex items-center justify-between gap-3">
          <p className={cn('text-sm', state.waiting && 'font-medium')}>{state.line}</p>
          {batch && batch.collected > 0 ? (
            <Link
              href={`/lead/list?batch=${batch.id}`}
              className="text-muted-foreground hover:text-foreground inline-flex flex-none items-center gap-1 text-xs"
            >
              Open batch <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          ) : null}
        </div>
        {batch && saved.on ? (
          <div
            className="bg-border mt-2 h-1 overflow-hidden"
            role="progressbar"
            aria-label="Current batch"
            aria-valuemin={0}
            aria-valuemax={saved.batchSize}
            aria-valuenow={batch.collected}
          >
            <div className="bg-foreground h-full transition-[width]" style={{ width: `${share}%` }} />
          </div>
        ) : null}
        <p className="text-muted-foreground mt-2 text-xs">
          {n8nDaily
            ? 'Your n8n workflow adds to the same batch each morning.'
            : 'An n8n workflow can add to the same batch: pick it on the n8n tile.'}
        </p>
      </div>

      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={pending || !dirty}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {pending ? 'Saving…' : dirty ? 'Save' : 'Saved'}
        </Button>
      </div>
    </form>
  )
}

function SearchOnce({
  search,
  serperConfigured,
  recentSearches,
  onDone,
}: {
  search: DefaultSearchData
  serperConfigured: boolean
  recentSearches: Array<{ location: string; niche: string }>
  onDone: () => void
}) {
  const router = useRouter()
  const [location, setLocation] = useState(search.location)
  const [niche, setNiche] = useState(searchTypes(search.niche)[0] ?? '')
  const [pending, startTransition] = useTransition()
  const recent = recentSearches
    .filter((r) => r.location.trim() && r.niche.trim())
    .filter((r, i, all) => all.findIndex((o) => `${o.niche}|${o.location}`.toLowerCase() === `${r.niche}|${r.location}`.toLowerCase()) === i)
    .slice(0, 4)

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        startTransition(
          guardAction(async () => {
            const res = await syncBusinessLeads({ location, niche })
            if (!res.ok) {
              toast.error(res.error || 'The search failed.')
              return
            }
            toast.success(`Found ${res.data?.count ?? 0} businesses, ${res.data?.created ?? 0} new`, {
              action: { label: 'Open in List', onClick: () => router.push('/lead/list') },
            })
            onDone()
            router.refresh()
          }),
        )
      }}
    >
      <p className="text-muted-foreground text-xs">Pulls 10 new businesses now. Your every-morning search stays as it is.</p>
      <SuggestField
        id="maps-once-location"
        label="Where"
        hint="Area, city, or neighborhood"
        placeholder="e.g. Queens, New York"
        value={location}
        mode="location"
        icon={<MapPin className="size-4" />}
        onChange={setLocation}
        seedChips={MAPS_LOCATION_SUGGESTIONS}
        labelClassName={LABEL_CLASS}
      />
      <SuggestField
        id="maps-once-niche"
        label="Kind of business"
        hint="One kind"
        placeholder="e.g. dental clinic"
        value={niche}
        mode="niche"
        icon={<Sparkles className="size-4" />}
        onChange={setNiche}
        seedChips={MAPS_NICHE_SUGGESTIONS}
        labelClassName={LABEL_CLASS}
      />
      {recent.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {recent.map((row) => (
            <button
              key={`${row.niche}|${row.location}`}
              type="button"
              className="text-muted-foreground hover:text-foreground hover:border-foreground/30 border px-2 py-1 text-[11px]"
              onClick={() => {
                setLocation(row.location)
                setNiche(row.niche)
              }}
            >
              {row.niche} · {row.location}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={pending || !serperConfigured || !location.trim() || !niche.trim()}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {pending ? 'Searching…' : 'Pull 10'}
        </Button>
      </div>
    </form>
  )
}
