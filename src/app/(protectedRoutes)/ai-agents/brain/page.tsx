import { WebsiteConnectionProvider } from '@/components/services/connection/WebsiteConnection'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import { isBrainPopup, type DepartmentPart, PART_LABEL } from './_lib/brainParts'
import { loadBrainSummary } from './_lib/loadBrainSummary'
import { loadMemoryData } from './_lib/loadMemoryData'
import { loadPartsData } from './_lib/loadPartsData'
import { BrainMap } from './_components/BrainMap'
import { loadServicesContext } from '../../services/_lib/servicesContext'

type Props = { searchParams: Promise<{ open?: string; part?: string }> }

const isPart = (value: unknown): value is DepartmentPart => typeof value === 'string' && value in PART_LABEL

/**
 * AI Agents → Brain: what every assistant knows about the business, as a workflow tree of five
 * departments. Each department and Memory open as a popup over the map (?open=<id>, and
 * &part=<part> picks the tab).
 */
export default async function BrainPage({ searchParams }: Props) {
  const [{ business, connection }, summary, memory, parts, params] = await Promise.all([
    loadServicesContext(),
    loadBrainSummary(),
    loadMemoryData(),
    loadPartsData(),
    searchParams,
  ])
  const initialOpen = isBrainPopup(params.open) ? params.open : null

  return (
    // Publishing the first time needs the website connection; the popups ask through this.
    <WebsiteConnectionProvider roomName={business.roomName} initial={connection}>
      <PageViewport bottomPad={16} className="flex min-h-0 w-full flex-col md:-mt-6">
        <h1 className="shrink-0 pb-1 text-center text-2xl font-semibold tracking-tight">Brain</h1>
        <div className="min-h-0 flex-1 overflow-y-auto md:overflow-hidden">
          <BrainMap
            summary={summary}
            memory={memory}
            site={parts.site}
            reviews={parts.reviews}
            initialOpen={initialOpen}
            initialPart={isPart(params.part) ? params.part : undefined}
          />
        </div>
      </PageViewport>
    </WebsiteConnectionProvider>
  )
}
