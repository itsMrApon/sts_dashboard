import { Suspense } from 'react'
import { loadAutomationData } from '@/lib/leads/automation/automationData'
import { loadCallGuide } from '@/lib/leads/callGuide/loadCallGuide'
import { loadMorningSummarySetting } from '@/lib/leads/morningSummarySetting'
import { LeadDashboardSkeleton } from '../_components/LeadDashboardSkeleton'
import { LeadSectionPage } from '../_components/LeadSectionPage'
import { AutomationView } from './_components/AutomationView'

async function AutomationLoader({ userId }: { userId: string }) {
  const [data, callGuide, morningSummary] = await Promise.all([
    loadAutomationData(userId),
    loadCallGuide(userId),
    loadMorningSummarySetting(userId),
  ])
  return <AutomationView data={data} callGuide={callGuide} morningSummary={morningSummary} />
}

/**
 * Lead → Automation: sources → a segment worth acting on → the creator's own apps. It replaced
 * Lead → Approval: approving now happens in Notifications (the STS button).
 */
export default function LeadAutomationPage() {
  return (
    <LeadSectionPage>
      {(user) => (
        <Suspense fallback={<LeadDashboardSkeleton />}>
          <AutomationLoader userId={user.id} />
        </Suspense>
      )}
    </LeadSectionPage>
  )
}
