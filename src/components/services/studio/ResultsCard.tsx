'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowUpRight, BarChart3, Loader2 } from 'lucide-react'
import { loadServiceResultsAction } from '@/actions/services'
import { openWebsiteVisitors } from '@/components/messages/openMessages'
import type { ResultsKind, ServiceResults, TourResults } from '@/lib/services/serviceResults'
import { cn } from '@/lib/utils'
import { StudioSection } from './StudioPrimitives'

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' })

function dayLabels(count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date()
    date.setDate(date.getDate() - (count - 1 - index))
    return index === count - 1 ? 'Today' : DAY.format(date)
  })
}

/** Seven small bars, today last. Each bar says its day and count to screen readers and on hover. */
function Trend({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values)
  const days = dayLabels(values.length)
  return (
    <figure className="space-y-2">
      <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
      <ol className="flex h-16 items-end gap-1.5" aria-label={label}>
        {values.map((value, index) => (
          <li key={days[index]} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${days[index]}: ${value}`}>
            <span className="sr-only">{`${days[index]}: ${value}`}</span>
            <span
              aria-hidden
              className={cn('w-full rounded-t-[3px]', value ? 'bg-sky-500/80' : 'bg-muted')}
              style={{ height: `${Math.max(value ? 12 : 4, (value / max) * 100)}%` }}
            />
          </li>
        ))}
      </ol>
      <div className="flex gap-1.5 text-[10px] text-muted-foreground" aria-hidden>
        {days.map((day) => (
          <span key={day} className="flex-1 truncate text-center">
            {day}
          </span>
        ))}
      </div>
    </figure>
  )
}

/** How far visitors got in one tour: each step's reach, and its button clicks. */
function TourReach({ tour }: { tour: TourResults }) {
  const top = Math.max(1, tour.opened, ...tour.steps.map((step) => step.reached))
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">
        {tour.name} <span className="font-normal text-muted-foreground">· {tour.opened} started</span>
      </p>
      <ol className="space-y-1.5">
        {tour.steps.map((step, index) => (
          <li key={`${index}-${step.heading}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
            <span className="text-muted-foreground tabular-nums">{index + 1}</span>
            <span className="relative overflow-hidden rounded-md bg-muted/60 px-2 py-1">
              <span aria-hidden className="absolute inset-y-0 left-0 bg-sky-500/20" style={{ width: `${(step.reached / top) * 100}%` }} />
              <span className="relative block truncate">{step.heading}</span>
            </span>
            <span className="tabular-nums text-muted-foreground">
              {step.reached}
              {step.clicks ? ` · ${step.clicks} click${step.clicks === 1 ? '' : 's'}` : ''}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/**
 * Support → Results: the last 7 days of one service, and a way into the people behind the numbers
 * (Messages → Website, where their chats, calls and forms sit in one thread each).
 */
export function ResultsCard({ kind }: { kind: ResultsKind }) {
  const [results, setResults] = useState<ServiceResults | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void loadServiceResultsAction(kind)
      .then((res) => {
        if (!active) return
        if (res.ok) setResults(res.results)
        else setError(res.error)
      })
      .catch(() => active && setError('Couldn’t load results. Try again.'))
    return () => {
      active = false
    }
  }, [kind])

  const seeAll =
    kind === 'wizard' ? null : (
      <button
        type="button"
        onClick={openWebsiteVisitors}
        className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
      >
        See them in Messages
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
      </button>
    )

  return (
    <StudioSection
      id="results"
      icon={BarChart3}
      accent="sky"
      title="Results"
      description="The last 7 days on your website."
      action={seeAll}
    >
      {error ? (
        <p className="text-sm text-muted-foreground">{error}</p>
      ) : !results ? (
        <div className="flex h-24 items-center justify-center text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-label="Loading results" />
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
            {results.tiles.map((tile) => (
              <div key={tile.label} className="rounded-xl border border-border/60 bg-muted/30 p-3">
                <dt className="text-xs text-muted-foreground">{tile.label}</dt>
                <dd className="mt-1 text-xl font-semibold capitalize tabular-nums">{tile.value}</dd>
                {tile.hint ? <dd className="mt-0.5 text-[11px] text-muted-foreground">{tile.hint}</dd> : null}
              </div>
            ))}
          </dl>
          {results.warning ? (
            <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {results.warning}
            </p>
          ) : null}
          <Trend values={results.trend} label={results.trendLabel} />
          {results.tours?.length ? (
            <div className="space-y-4">
              {results.tours.map((tour) => (
                <TourReach key={tour.slug} tour={tour} />
              ))}
            </div>
          ) : kind === 'wizard' ? (
            <p className="text-xs text-muted-foreground">
              Step-by-step reach shows here once visitors play a tour on your website with @sts-ai/sdk 1.1.
            </p>
          ) : null}
        </>
      )}
    </StudioSection>
  )
}
