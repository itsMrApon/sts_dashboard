'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Globe, Loader2, Plus, X } from 'lucide-react'
import { toast } from '@/lib/toast'
import { buildTourPageFromLink } from '@/actions/voiceWizard'
import type { getWizardForOwner, WebsiteTourPage } from '@/lib/wizard/wizardRepo'
import { pageLabel } from '@/lib/wizard/tourPages'
import { guardAction } from '@/lib/clientActionErrors'
import { cn } from '@/lib/utils'
import { WizardConfigurator } from '../../services/wizard/_components/configurator/WizardConfigurator'

/** The website tour as the Tour assistant holds it: its pages, and the open page's sections. */
export type TourView = {
  pages: WebsiteTourPage[]
  current: NonNullable<Awaited<ReturnType<typeof getWizardForOwner>>> | null
  /** Tour spots your site reported on the open page (`data-sts-step` names). */
  sections: string[]
  /** The connected website's address, or null when none is connected. */
  websiteUrl: string | null
}

export const BUILDING_LINE = 'Reading the page, writing each section and recording the voice…'

const pageHref = (assistantId: string, slug: string) =>
  `/ai-agents/assistants?assistant=${encodeURIComponent(assistantId)}&page=${encodeURIComponent(slug)}`

/** "+ Page": paste a page of your website; the assistant reads it, writes and records its lines. */
function AddPage({ assistantId, websiteUrl, startOpen }: { assistantId: string; websiteUrl: string | null; startOpen: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(startOpen)
  const [link, setLink] = useState(websiteUrl ? `${websiteUrl.replace(/\/$/u, '')}/` : '')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const add = () =>
    startTransition(
      guardAction(async () => {
        setError(null)
        const result = await buildTourPageFromLink({ link })
        if (!result.ok) {
          // Said in the form too: the drawer can sit over the toast.
          setError(result.error)
          toast.error(result.error)
          return
        }
        toast.success(`${pageLabel(result.pagePath)}: ${result.sections} sections ready`, result.note ? { description: result.note } : undefined)
        setOpen(false)
        router.push(pageHref(assistantId, result.slug))
        router.refresh()
      }),
    )

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
        Page
      </button>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (link.trim() && !pending) add()
      }}
      className="flex w-full flex-col gap-2 rounded-2xl border border-border/80 bg-card p-3"
    >
      <label htmlFor="tour-page-link" className="text-sm font-medium">
        Page of your website
      </label>
      <div className="flex items-center gap-2">
        <input
          id="tour-page-link"
          autoFocus
          value={link}
          onChange={(event) => setLink(event.target.value)}
          placeholder="https://yoursite.com/pricing"
          maxLength={500}
          disabled={pending}
          className="h-9 min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={pending || !link.trim()}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {pending ? 'Building' : 'Add page'}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={pending}
          aria-label="Cancel"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {error && !pending ? (
        <p role="alert" className="text-xs text-red-500">
          {error}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {pending
          ? BUILDING_LINE
          : 'Your assistant reads every section tagged data-sts-step on that page and writes what it says there, in its own voice.'}
      </p>
    </form>
  )
}

export function TourPages({ assistantId, assistantName, tour }: { assistantId: string; assistantName: string; tour: TourView }) {
  const { pages, current } = tour

  if (!tour.websiteUrl && !pages.length) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center">
        <Globe className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden />
        <p className="mt-2 font-medium">Connect your website first</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          {assistantName} builds the tour from your website&apos;s pages, so it needs to know where your site is.
        </p>
        <Link href="/services/connection" className="mt-4 inline-block text-sm underline underline-offset-2">
          Connect your website
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <nav id="studio-pages" aria-label="Tour pages" className="flex scroll-mt-32 flex-wrap items-center gap-2">
        {pages.map((page) => {
          const active = page.slug === current?.slug
          return (
            <Link
              key={page.slug}
              href={pageHref(assistantId, page.slug)}
              aria-current={active ? 'page' : undefined}
              title={`${page.stepCount} line${page.stepCount === 1 ? '' : 's'} · ${page.isPublished ? 'on your site' : 'off'}`}
              className={cn(
                'flex max-w-[220px] shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors',
                active ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:bg-muted/60',
              )}
            >
              <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', page.isPublished ? 'bg-emerald-500' : 'bg-zinc-500')} />
              <span className="truncate">{pageLabel(page.pagePath)}</span>
            </Link>
          )
        })}
        <AddPage key={pages.length} assistantId={assistantId} websiteUrl={tour.websiteUrl} startOpen={pages.length === 0} />
      </nav>

      {current ? (
        // key: the editor's state is seeded from props, so each page gets a fresh one.
        <WizardConfigurator
          key={current.slug}
          part="assistant"
          initialWizard={current}
          assistantName={assistantName}
          page={{ pagePath: current.pagePath || '/', sections: tour.sections }}
          afterRemove={`/ai-agents/assistants?assistant=${encodeURIComponent(assistantId)}`}
        />
      ) : (
        <p className="rounded-2xl border border-dashed border-border px-6 py-8 text-center text-sm text-muted-foreground">
          Add your first page. {assistantName} writes a greeting, then one line for each section; visitors hear a section&apos;s line
          when they scroll to it.
        </p>
      )}
    </div>
  )
}
