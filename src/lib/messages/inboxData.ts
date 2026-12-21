import 'server-only'
import { getBusinessLogo } from '@/lib/business/logoStore'
import { getPartnerConnectorsForWorkspace } from '@/actions/inboundConnectors'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { emailSourceFor } from '@/lib/email/sendEmail'
import { listInbox, type InboxThread } from './inbox'

/** What the partner assistant conversation needs: the business room and the apps connected to it. */
export type PartnerAssistantInfo = { tenantId: string; connectedPartners: { id: string; kind: string; label: string }[] }

/** Everything the Messages panel needs: the conversations, whether email can be sent, and the partner apps. */
export type InboxData = { threads: InboxThread[]; canEmail: boolean; partnerAssistant: PartnerAssistantInfo | null; logo: string | null }

async function partnerAssistantFor(userId: string): Promise<PartnerAssistantInfo | null> {
  const business = await getCreatorBusiness(userId)
  if (!business?.workspaceId) return null
  const connectors = await getPartnerConnectorsForWorkspace(business.workspaceId, userId).catch(() => [])
  return {
    tenantId: business.workspaceId,
    connectedPartners: connectors
      .filter((connector) => connector.enabled)
      .map((connector) => ({ id: connector.id, kind: connector.kind, label: connector.label })),
  }
}

/** The Messages list, for the signed-in creator (GET /api/messages/threads and listInboxAction). */
export async function inboxDataFor(userId: string): Promise<InboxData> {
  const [threads, source, partnerAssistant, logo] = await Promise.all([
    listInbox(userId),
    emailSourceFor(userId),
    partnerAssistantFor(userId),
    getBusinessLogo(userId).catch(() => null),
  ])
  return { threads, canEmail: source === 'creator', partnerAssistant, logo }
}
