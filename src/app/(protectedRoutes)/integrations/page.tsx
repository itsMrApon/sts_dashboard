import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { getPartnerConnectorsForWorkspace } from '@/actions/inboundConnectors'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { prismaClient } from '@/lib/prismaClient'
import { startPerf, timeAsync } from '@/lib/dev/perf'
import { loadLeadAppUrls } from '@/lib/leads/import/leadAppClients'
import { loadLeadConnectionSettings } from '@/lib/leads/leadConnectionSettings'
import { loadTriggerSettings } from '@/lib/jobs/triggerSettings'
import { activeJobProvider, loadInngestStatus } from '@/lib/jobs/jobProvider'
import { IntegrationsFolders } from './_components/IntegrationsFolders'

/** "Inngest active" when the active runner is set up; nothing when no jobs can run. */
async function loadCronJobsStatus(): Promise<{ status: string | null }> {
  const [active, inngest, trigger] = await Promise.all([activeJobProvider(), loadInngestStatus(), loadTriggerSettings()])
  const ready = active === 'inngest' ? inngest.canSend && inngest.workerKeySet : trigger.source !== 'none'
  return { status: ready ? `${active === 'inngest' ? 'Inngest' : 'trigger.dev'} active` : null }
}

const page = async () => {
  const timer = startPerf('route.integrations')
  const auth = await timeAsync('route.integrations.onAuthenticateUser', () => onAuthenticateUser())
  if (!auth.user) redirect('/sign-in')

  const business = await getCreatorBusiness(auth.user.id)
  if (!business) redirect('/onboarding')

  const [connectors, telegram, phoneLine, leadSettings, leadApps] = await Promise.all([
    timeAsync('route.integrations.getPartnerConnectors', () =>
      getPartnerConnectorsForWorkspace(business.workspaceId, auth.user.id),
    ),
    prismaClient.telegramConnection.findFirst({
      where: { workspaceId: business.workspaceId, userId: auth.user.id, chatId: { not: null } },
      select: { workspaceId: true },
    }),
    prismaClient.phoneLine.findFirst({
      where: { workspaceId: business.workspaceId, userId: auth.user.id },
      select: { phoneNumber: true },
    }),
    loadLeadConnectionSettings(auth.user.id),
    loadLeadAppUrls(auth.user.id),
  ])
  const [whatsAppRow, instagramRow, emailRow] = await Promise.all([
    prismaClient.whatsAppConnection.findUnique({ where: { userId: auth.user.id }, select: { displayPhone: true } }),
    prismaClient.instagramConnection.findUnique({ where: { userId: auth.user.id }, select: { username: true } }),
    prismaClient.emailConnection.findUnique({ where: { userId: auth.user.id }, select: { fromEmail: true } }),
  ])
  // Every creator sees which runner is up; only platform owners can change it (the page and actions check).
  const cronJobs = await loadCronJobsStatus()
  const connectedPartners = connectors
    .filter((connector) => connector.enabled)
    .map((connector) => ({ id: connector.id, kind: connector.kind, label: connector.label }))

  timer.end({ partnerCount: connectedPartners.length })
  return (
    <IntegrationsFolders
      workspaceId={business.workspaceId}
      connectedPartners={connectedPartners}
      telegramLinked={Boolean(telegram)}
      phoneNumber={phoneLine?.phoneNumber ?? null}
      leadSources={{
        fathomOk: leadSettings.fathomOk,
        googleOk: leadSettings.googleOAuthConfigured,
        gcalLinked: leadSettings.gcalOk && !leadSettings.gcalNeedsReconnect,
        serperOk: leadSettings.serperConfigured,
      }}
      leadApps={leadApps}
      cronJobs={cronJobs}
      whatsApp={whatsAppRow ? whatsAppRow.displayPhone || 'Connected' : null}
      instagram={instagramRow ? instagramRow.username || 'your account' : null}
      email={emailRow?.fromEmail ?? null}
    />
  )
}

export default page
