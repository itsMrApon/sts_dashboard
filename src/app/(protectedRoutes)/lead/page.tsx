import { ConnectAgentButton } from '@/components/agent/ConnectAgentButton'
import { LeadSectionPage } from './_components/LeadSectionPage'
import { LeadIntel } from './_components/intel/LeadIntel'

/**
 * /lead: a tray of folders, List, Automation, Calendar and Apps, with the Connect agent button
 * centred over it. Importing leads is Lead → Import. (/lead/intel redirects here.)
 */
export default function LeadPage() {
  return (
    <LeadSectionPage>
      {() => (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex shrink-0 justify-center">
            <ConnectAgentButton />
          </div>
          <div className="min-h-0 flex-1">
            <LeadIntel />
          </div>
        </div>
      )}
    </LeadSectionPage>
  )
}
