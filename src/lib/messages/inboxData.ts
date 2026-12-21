import 'server-only'
import { getBotFace } from '@/lib/sts/botFaceStore'
import type { BotFace } from '@/lib/sts/botFace'
import { getPartnerConnectorsForWorkspace } from '@/actions/inboundConnectors'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { emailSourceFor } from '@/lib/email/sendEmail'
import { listInbox, type InboxThread } from './inbox'

/** What the partner assistant conversation needs: the business room and the apps connected to it. */
export type PartnerAssistantInfo = { tenantId: string; connectedPartners: { id: string; kind: string; label: string }[] }

/** Everything the Messages panel needs: the conversations, whether email can be sent, and the partner apps. */
export type InboxData = { threads: InboxThread[]; canEmail: boolean; partnerAssistant: PartnerAssistantInfo | null; botFace: BotFace }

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
  const [threads, source, partnerAssistant, botFace] = await Promise.all([
    listInbox(userId),
    emailSourceFor(userId),
    partnerAssistantFor(userId),
    getBotFace(userId).catch(() => 'plain' as const),
  ])
  return { threads, canEmail: source === 'creator', partnerAssistant, botFace }
}
