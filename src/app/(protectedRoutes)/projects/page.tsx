import React from 'react'
import { userCanGoLive } from '@/lib/billing/paidAccess'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import { onAuthenticateUser } from '@/actions/auth'
import { ProjectsCarousel } from './_components/ProjectsCarousel'
import ProjectsEmptyState from './_components/ProjectsEmptyState'
import { ProjectWizard } from './_components/ProjectWizard'
import { listCreatorOffers, parseOfferFilter, type OfferFilter } from '@/lib/offers/creatorOffers'
import { cn } from '@/lib/utils'

type Props = {
  searchParams: Promise<{ filter?: string }>
}

/** Filters and + New in the carousel's type: small mono capitals, no backgrounds or borders. */
const TAB = 'font-mono text-[12px] uppercase tracking-[0.14em] underline-offset-[6px] transition-opacity focus-visible:underline focus-visible:outline-none'

const FILTER_TABS: { value: OfferFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'products', label: 'Products' },
  { value: 'webinars', label: 'Webinars' },
  { value: 'ended', label: 'Ended' },
]

/**
 * Products and webinars as a filmstrip hero (filtered via ?filter=): the focused project fills the
 * background with its actions. The project popup opens with ?new=1 or ?edit=<id>.
 */
const page = async ({ searchParams }: Props) => {
  const [{ filter: filterParam }, checkUser] = await Promise.all([
    searchParams,
    onAuthenticateUser(),
  ])

  if (!checkUser.user) {
    redirect('/')
  }

  const filter = parseOfferFilter(filterParam)

  // Default path: offers list only (cached). Stripe/LiveKit only when the legacy launcher opens.
  const [offers, canGoLive] = await Promise.all([
    listCreatorOffers(checkUser.user.id, filter),
    // A plan, or the creator's own Gemini key (free).
    userCanGoLive(checkUser.user.id),
  ])

  const overImage = offers.length > 0

  return (
    <>
      <ProjectWizard canCreate={canGoLive} />
      {offers.length > 0 ? (
        // Full bleed: the carousel fills the whole content area, up under the see-through header.
        <div className="fixed inset-x-0 top-0 bottom-14 z-0 md:bottom-0 md:left-28">
          {/* A new filter starts the strip from its first project. */}
          <ProjectsCarousel key={filter} projects={offers} />
        </div>
      ) : null}
      {/* PageViewport keeps the page itself from scrolling; the filters float over the carousel. */}
      <PageViewport bottomPad={16} className="pointer-events-none relative z-20 flex min-h-0 w-full flex-col gap-6">
        <nav
          aria-label="Filter projects"
          className={cn('pointer-events-auto flex w-full shrink-0 flex-wrap items-center gap-x-7 gap-y-3', overImage ? 'text-white' : 'text-foreground')}
        >
          {FILTER_TABS.map((tab) => (
            <Link
              key={tab.value}
              href={tab.value === 'all' ? '/projects' : `/projects?filter=${tab.value}`}
              aria-current={filter === tab.value ? 'page' : undefined}
              className={cn(TAB, filter === tab.value ? 'underline opacity-100' : 'opacity-60 hover:opacity-100')}
            >
              {tab.label}
            </Link>
          ))}
          <Link href="/projects/questions" className={cn(TAB, 'opacity-60 hover:opacity-100')}>
            General questions
          </Link>
          {canGoLive ? (
            <Link href={`/projects?${filter === 'all' ? '' : `filter=${filter}&`}new=1`} scroll={false} className={cn(TAB, 'ml-auto opacity-100 hover:underline')}>
              + New
            </Link>
          ) : null}
        </nav>

        {overImage ? null : (
          <div className="pointer-events-auto">
            <ProjectsEmptyState filter={filter} canCreate={canGoLive} />
          </div>
        )}
      </PageViewport>
    </>
  )
}

export default page
