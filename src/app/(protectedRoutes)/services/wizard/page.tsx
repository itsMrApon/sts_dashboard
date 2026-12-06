import { listAssistants } from '@/actions/assistants'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { listWebsiteTours } from '@/lib/wizard/wizardRepo'
import { pageLabel } from '@/lib/wizard/tourPages'
import { ServiceAssistantPicker } from '@/components/services/studio/ServiceAssistantPicker'
import { ResultsCard } from '@/components/services/studio/ResultsCard'
import { loadServicesContext } from '../_lib/servicesContext'
import { ServicesShell } from '../_components/ServicesShell'
import { TourPagesSummary } from './_components/TourPagesSummary'

/**
 * Support → Tour: how your website tour is doing. The tour itself (its pages and what the guide
 * says at each section) belongs to the Tour assistant, in AI Agents. A product's tour lives in its
 * project.
 */
export default async function WizardPage() {
  const { business } = await loadServicesContext()
  const [pages, assistants, services] = await Promise.all([
    listWebsiteTours(business.userId),
    listAssistants(),
    getBusinessServices(business.workspaceId),
  ])
  const guide = services.tour.agent
  const editHref = guide ? `/ai-agents/assistants?assistant=${encodeURIComponent(guide.id)}` : '/ai-agents/assistants?new=tour'
  const pageHref = (slug: string) => (guide ? `${editHref}&page=${encodeURIComponent(slug)}` : editHref)

  return (
    <ServicesShell title="Tour">
      <div className="flex flex-col gap-5">
        <ServiceAssistantPicker service="tour" assistants={assistants} currentId={guide?.id ?? null} />

        <TourPagesSummary
          guideName={guide?.name ?? null}
          editHref={editHref}
          pages={pages.map((page) => ({ slug: page.slug, label: pageLabel(page.pagePath), on: page.isPublished, href: pageHref(page.slug) }))}
        />

        <ResultsCard kind="wizard" />
      </div>
    </ServicesShell>
  )
}
