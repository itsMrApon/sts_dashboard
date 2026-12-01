import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { setupLinksFor } from '@/lib/integrations/setupLinks'
import { loadLeadAppUrls } from '@/lib/leads/import/leadAppClients'
import type { LeadAppKind } from '@/lib/leads/import/leadAppInfo'
import { LeadAppSettings } from './LeadAppSettings'

/** /integrations/twenty, /listmonk and /mautic: the shared integration page for that app. */
export async function LeadAppPage({ kind }: { kind: LeadAppKind }) {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const urls = await loadLeadAppUrls(auth.user.id)

  return <LeadAppSettings kind={kind} connectedUrl={urls[kind]} setup={setupLinksFor(kind)} />
}
