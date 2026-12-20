import { Suspense } from 'react'
import { getLeadIntelData } from '@/lib/leads/import/leadIntelData'
import { LeadDashboardSkeleton } from '../_components/LeadDashboardSkeleton'
import { LeadSectionPage } from '../_components/LeadSectionPage'
import { LeadUnavailableState } from '../_components/LeadUnavailableState'
import { LeadImport } from './_components/LeadImport'

async function LeadImportLoader({ userId }: { userId: string }) {
  const data = await getLeadIntelData(userId)
  if ('unavailable' in data) return <LeadUnavailableState />
  return <LeadImport data={data} />
}

/** Lead → Import: every place leads come in from (n8n, Fathom, Maps, files, Twenty, listmonk, Mautic). */
export default function LeadImportPage() {
  return (
    <LeadSectionPage fullBleed>
      {(user) => (
        <Suspense fallback={<LeadDashboardSkeleton />}>
          <LeadImportLoader userId={user.id} />
        </Suspense>
      )}
    </LeadSectionPage>
  )
}
