'use client'

import { ExternalLink } from 'lucide-react'
import { createComponentImplementation } from '@a2ui/react'
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1'
import { Catalog, type ComponentApi } from '@a2ui/web_core'
import { CampaignApi, OfferApi, PersonApi, STS_CATALOG_ID, StatApi } from '@/lib/a2ui/stsCatalogApi'
import { cn } from '@/lib/utils'

/**
 * The A2UI catalog Messages renders with: the A2UI basic components (Text, Row, Card, Button…) and
 * the STS components, drawn with the app's own look. The server checks the AI's UI against the
 * same components (lib/a2ui/surface.ts). Add a component here and in stsCatalogApi.ts together.
 */

type StatProps = { label?: string; value?: string; hint?: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' }
type PersonProps = { name?: string; detail?: string; status?: string; action?: () => void }
type OfferProps = { title?: string; subtitle?: string; url?: string }
type CampaignProps = { name?: string; keyword?: string; status?: string; sends?: string; clicks?: string; action?: () => void }

/** "12" → "12 DMs"; "12 sends" stays as the AI wrote it, so a unit is never doubled. */
function withUnit(value: string, unit: string): string {
  return /^[\d.,\s]+[kKmM]?$/.test(value.trim()) ? `${value.trim()} ${unit}` : value
}

const TONE: Record<NonNullable<StatProps['tone']>, string> = {
  neutral: 'text-foreground',
  good: 'text-emerald-600 dark:text-emerald-400',
  warn: 'text-amber-600 dark:text-amber-400',
  bad: 'text-red-600 dark:text-red-400',
}

const Stat = createComponentImplementation(StatApi, ({ props }) => {
  const p = props as StatProps
  return (
    <div className="bg-(color:--chatcn-card) shadow-(--chatcn-shadow-xs) min-w-28 flex-1 rounded-(--chatcn-radius-lg) px-3.5 py-2.5">
      <p className="text-(color:--chatcn-fg-subtle) text-[0.75rem]/[1rem]">{p.label}</p>
      <p className={cn('mt-0.5 text-xl font-semibold tabular-nums', TONE[p.tone ?? 'neutral'])}>{p.value}</p>
      {p.hint ? <p className="text-(color:--chatcn-fg-subtle) mt-0.5 text-[0.75rem]/[1rem]">{p.hint}</p> : null}
    </div>
  )
})

const Person = createComponentImplementation(PersonApi, ({ props }) => {
  const p = props as PersonProps
  const initial = (p.name ?? '?').trim().charAt(0).toUpperCase() || '?'
  const body = (
    <>
      <span className="bg-(color:--chatcn-fill) text-(color:--chatcn-fg-muted) grid size-8 shrink-0 place-items-center rounded-full text-xs font-medium">
        {initial}
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-medium">{p.name}</span>
        {p.detail ? <span className="text-(color:--chatcn-fg-subtle) block truncate text-[0.75rem]/[1rem]">{p.detail}</span> : null}
      </span>
      {p.status ? (
        <span className="bg-(color:--chatcn-fill) text-(color:--chatcn-fg-muted) shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem]">{p.status}</span>
      ) : null}
    </>
  )
  const shell = 'bg-(color:--chatcn-card) shadow-(--chatcn-shadow-xs) flex w-full items-center gap-3 rounded-(--chatcn-radius-lg) px-3 py-2.5'
  return p.action ? (
    <button type="button" onClick={p.action} className={cn(shell, 'chatcn-focus hover:bg-(color:--chatcn-fill-hover) transition-colors')}>
      {body}
    </button>
  ) : (
    <div className={shell}>{body}</div>
  )
})

/** Only web links open from an AI-drawn card. */
function safeUrl(url: string | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url, window.location.origin)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null
  } catch {
    return null
  }
}

const Offer = createComponentImplementation(OfferApi, ({ props }) => {
  const p = props as OfferProps
  const href = safeUrl(p.url)
  return (
    <div className="bg-(color:--chatcn-card) shadow-(--chatcn-shadow-xs) flex w-full items-center gap-3 rounded-(--chatcn-radius-lg) px-3.5 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{p.title}</span>
        {p.subtitle ? <span className="text-(color:--chatcn-fg-subtle) block truncate text-[0.75rem]/[1rem]">{p.subtitle}</span> : null}
      </span>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="chatcn-focus hover:bg-(color:--chatcn-fill-hover) text-(color:--chatcn-fg-muted) inline-flex h-7 shrink-0 items-center gap-1 rounded-(--chatcn-radius-sm) px-2 text-[0.8125rem]"
        >
          Open <ExternalLink className="size-3.5" />
        </a>
      ) : null}
    </div>
  )
})

const Campaign = createComponentImplementation(CampaignApi, ({ props }) => {
  const p = props as CampaignProps
  const on = p.status?.toLowerCase() === 'on' || p.status?.toLowerCase() === 'active'
  const body = (
    <>
      <span className="flex items-center gap-2">
        <span aria-hidden className={cn('size-2 shrink-0 rounded-full', on ? 'bg-emerald-500' : 'bg-(color:--chatcn-fg-faint)')} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
        {p.status ? <span className="text-(color:--chatcn-fg-subtle) text-[0.75rem]/[1rem]">{on ? 'On' : 'Off'}</span> : null}
      </span>
      <span className="text-(color:--chatcn-fg-subtle) mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[0.75rem]/[1rem]">
        {p.keyword ? (
          <span>
            Keyword <span className="text-(color:--chatcn-fg) font-mono">{p.keyword}</span>
          </span>
        ) : null}
        {p.sends ? <span className="tabular-nums">{withUnit(p.sends, 'DMs')}</span> : null}
        {p.clicks ? <span className="tabular-nums">{withUnit(p.clicks, 'clicks')}</span> : null}
      </span>
    </>
  )
  const shell = 'bg-(color:--chatcn-card) shadow-(--chatcn-shadow-xs) block w-full rounded-(--chatcn-radius-lg) px-3.5 py-2.5 text-left'
  return p.action ? (
    <button type="button" onClick={p.action} className={cn(shell, 'chatcn-focus hover:bg-(color:--chatcn-fill-hover) transition-colors')}>
      {body}
    </button>
  ) : (
    <div className={shell}>{body}</div>
  )
})

// The basic catalog's own entries carry their elements (BASIC_COMPONENTS is the API only).
export const MESSAGES_A2UI_CATALOG = new Catalog<ComponentApi>(
  STS_CATALOG_ID,
  '1.0',
  [...(basicCatalog.components.values() as Iterable<ComponentApi>), Stat, Person, Offer, Campaign],
  [...basicCatalog.functions.values()],
)
