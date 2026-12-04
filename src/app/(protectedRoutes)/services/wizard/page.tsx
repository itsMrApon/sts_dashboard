import Link from 'next/link'
import { listAssistants } from '@/actions/assistants'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { getOrCreateBusinessWizard, listWebsitePages, listWebsiteTours } from '@/lib/wizard/wizardRepo'
import { pageLabel, pageMatches } from '@/lib/wizard/tourPages'
import { cn } from '@/lib/utils'
import { loadServicesContext } from '../_lib/servicesContext'
import { ServicesShell } from '../_components/ServicesShell'
import { WizardConfigurator } from './_components/configurator/WizardConfigurator'
import { AddTourPage } from './_components/AddTourPage'

type Props = { searchParams: Promise<{ page?: string }> }

/**
 * Support → Tour: one tour per page of your website (Home, /pricing, /blog/*…). Your site plays the
 * tour for the page the visitor is on. A product's tour lives in its project instead.
 */
export default async function WizardPage({ searchParams }: Props) {
  const [{ business }, { page }] = await Promise.all([loadServicesContext(), searchParams])
  const wizard = await getOrCreateBusinessWizard(business, page ?? null)
  const [tours, seenPages, assistants, services] = await Promise.all([
    listWebsiteTours(business.userId),
    listWebsitePages(business.workspaceId),
    listAssistants(),
    getBusinessServices(business.workspaceId),
  ])

  const pagePath = wizard.pagePath || '/'
  // The tour spots on this page (for a pattern: on every page under it the SDK has seen).
  const sections = [...new Set(seenPages.filter((seen) => pageMatches(pagePath, seen.path)).flatMap((seen) => seen.sections))]
  const suggestions = seenPages.map((seen) => seen.path).filter((path) => !tours.some((tour) => tour.pagePath === path))

  return (
    <ServicesShell title="Tour">
      <nav aria-label="Tour pages" className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
        {tours.map((tour) => {
          const active = tour.slug === wizard.slug
          return (
            <Link
              key={tour.slug}
              href={tour.pagePath === '/' ? '/services/wizard' : `/services/wizard?page=${encodeURIComponent(tour.slug)}`}
              aria-current={active ? 'page' : undefined}
              title={`${tour.stepCount} step${tour.stepCount === 1 ? '' : 's'} · ${tour.isPublished ? 'on' : 'off'}`}
              className={cn(
                'flex max-w-[220px] shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors',
                active ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:bg-muted/60',
              )}
            >
              <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', tour.isPublished ? 'bg-emerald-500' : 'bg-zinc-500')} />
              <span className="truncate">{pageLabel(tour.pagePath)}</span>
            </Link>
          )
        })}
        <AddTourPage suggestions={suggestions} />
      </nav>
      {/* key: the editor's state is seeded from props, so each page gets a fresh one. */}
      <WizardConfigurator
        key={wizard.slug}
        initialWizard={wizard}
        part="service"
        assistants={assistants}
        tourAssistantId={services.tour.agent?.id ?? null}
        businessName={business.name}
        page={{ pagePath, sections, isHome: pagePath === '/' }}
      />
    </ServicesShell>
  )
}
