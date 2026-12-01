import { Suspense } from 'react'
import { getLeadIntelData } from '@/lib/leads/import/leadIntelData'
import { LeadDashboardSkeleton } from '../_components/LeadDashboardSkeleton'
import { LeadSectionPage } from '../_components/LeadSectionPage'
import { LeadUnavailableState } from '../_components/LeadUnavailableState'
import { LeadApps } from './_components/LeadApps'

async function LeadAppsLoader({ userId }: { userId: string }) {
  const data = await getLeadIntelData(userId)
  if ('unavailable' in data) return <LeadUnavailableState />
  return <LeadApps data={data} />
}

/** Lead → Apps: every place leads come in from (n8n, Fathom, Maps, files, Twenty, listmonk, Mautic). */
export default function LeadAppsPage() {
  return (
    <LeadSectionPage fullBleed>
      {(user) => (
        <Suspense fallback={<LeadDashboardSkeleton />}>
          <LeadAppsLoader userId={user.id} />
        </Suspense>
      )}
    </LeadSectionPage>
  )
}
