import 'server-only'
import type { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { ASSISTANT_SERVICE_META, isAssistantService } from '@/lib/agents/assistantServices'
import { generateAssistantRoomName } from '@/lib/agents/assistantWrites'
import { getEngineForUser } from '@/lib/agents/engineSettings'
import { personaFirstMessage, personaPrompt } from '@/lib/agents/personaPrompt'
import { SERVICE_KIND, getBusinessServices, linkedAgentId, type ServiceAssistant } from '@/lib/services/serviceConfig'

/**
 * The assistants made for the creator, without asking: one for each message channel (WhatsApp,
 * Email) and one for each project. Each is a short persona prompt (who it is, how it writes);
 * what it knows comes from the Brain and, for a project, the project's own details at reply time,
 * so nothing in the prompt goes stale. Made the first time they are needed and then kept, so the
 * creator can open and edit them in AI Agents like any other assistant.
 */

type Owner = { userId: string; workspaceId: string; name: string }
type ChannelService = 'whatsapp' | 'email'

const SELECT = { id: true, name: true, service: true, systemPrompt: true, firstMessage: true, language: true } as const

function asAssistant(row: { id: string; name: string; service: string | null; systemPrompt: string | null; firstMessage: string | null; language: string }): ServiceAssistant {
  return { id: row.id, name: row.name, service: isAssistantService(row.service) ? row.service : null, systemPrompt: row.systemPrompt, firstMessage: row.firstMessage, language: row.language }
}

async function insertAssistant(
  userId: string,
  input: { name: string; service: 'whatsapp' | 'email' | 'project'; systemPrompt: string; firstMessage: string },
) {
  const { engine } = await getEngineForUser(userId)
  return prismaClient.liveKitAgent.create({
    data: {
      userId,
      name: input.name.slice(0, 80),
      roomName: generateAssistantRoomName(input.name),
      service: input.service,
      serviceSettings: {} as Prisma.InputJsonObject,
      systemPrompt: input.systemPrompt,
      firstMessage: input.firstMessage,
      language: 'en',
      llmProvider: engine.llmProvider,
      llmModel: engine.llmModel,
      voiceProvider: engine.voiceProvider,
      voiceModel: engine.voiceModel,
    },
    select: SELECT,
  })
}

/**
 * The assistant that answers on WhatsApp or email: the one the creator linked, or a new one made
 * for that channel and linked now. Never throws for a missing link; returns null only on a failure.
 */
export async function channelAssistant(owner: Owner, channel: ChannelService): Promise<ServiceAssistant | null> {
  try {
    const services = await getBusinessServices(owner.workspaceId)
    const current = services[channel].agent
    if (current) return current

    const created = await insertAssistant(owner.userId, {
      name: `${owner.name} ${ASSISTANT_SERVICE_META[channel].label}`,
      service: channel,
      systemPrompt: personaPrompt({ businessName: owner.name, service: channel, tone: 'friendly', goals: ['answer', 'sell', 'leads'], language: 'both' }),
      firstMessage: personaFirstMessage(owner.name, channel, 'both'),
    })
    const kind = SERVICE_KIND[channel]
    const row = await prismaClient.serviceConfig.findUnique({ where: { workspaceId_kind: { workspaceId: owner.workspaceId, kind } }, select: { config: true } })
    // Another message may have made one a moment ago: keep that one and drop ours.
    if (linkedAgentId(row?.config)) {
      await prismaClient.liveKitAgent.delete({ where: { id: created.id } }).catch(() => undefined)
      return (await getBusinessServices(owner.workspaceId))[channel].agent
    }
    const config = { ...((row?.config as Record<string, unknown> | null) ?? {}), agentId: created.id }
    await prismaClient.serviceConfig.upsert({
      where: { workspaceId_kind: { workspaceId: owner.workspaceId, kind } },
      create: { workspaceId: owner.workspaceId, kind, enabled: true, config: config as Prisma.InputJsonObject },
      update: { config: config as Prisma.InputJsonObject, enabled: true },
    })
    return asAssistant(created)
  } catch (error) {
    console.error(`[assistants] could not get the ${channel} assistant`, error instanceof Error ? error.message : error)
    return null
  }
}

/**
 * A project assistant's persona, by what the project is: a webinar (a live session people join)
 * or a product (something people buy). Its details (description, time, prices) are added per reply.
 */
export function projectAssistantPrompt(businessName: string, title: string, kind: 'PROJECT' | 'PRODUCT' = 'PRODUCT'): string {
  const job =
    kind === 'PROJECT'
      ? [
          `You are the host's assistant for "${title}", a live webinar by ${businessName}.`,
          'You answer questions about this webinar only: what it covers, who it is for, when it starts, how long it is, the price and how to join.',
          'Your goal is to get people to save their spot and show up: remind them of the start time, and when they are ready, help them register or pay.',
        ]
      : [
          `You are the assistant for "${title}", a product of ${businessName}.`,
          'You answer questions about this product only: what it is, who it is for, what is included, the price and how to get it.',
          'Help people decide, handle their concerns honestly, and when they are ready, help them order.',
        ]
  return [
    ...job,
    `If someone asks about something else at ${businessName}, answer briefly and offer to connect them with the team.`,
    'Be warm and clear. Use only the project details you are given. Never invent prices, dates, discounts or availability.',
    'Reply in the language the person uses (Bangla or English).',
  ].join('\n')
}

/**
 * The project's own assistant, made the first time the project needs one. The creator never picks
 * it: every project has exactly one, and it answers on the project's page, calls, WhatsApp and email.
 */
export async function projectAssistant(webinarId: string): Promise<ServiceAssistant | null> {
  try {
    const project = await prismaClient.webinar.findFirst({
      where: { id: webinarId, deletedAt: null },
      select: { id: true, title: true, kind: true, presenterId: true, livekitAgentId: true },
    })
    if (!project) return null
    if (project.livekitAgentId) {
      const linked = await prismaClient.liveKitAgent.findUnique({ where: { id: project.livekitAgentId }, select: SELECT })
      if (linked?.service === 'project') return asAssistant(linked)
    }
    const business = await prismaClient.publishProfile.findUnique({ where: { userId: project.presenterId }, select: { name: true } })
    const businessName = business?.name ?? 'the business'
    const created = await insertAssistant(project.presenterId, {
      name: `${project.title} assistant`,
      service: 'project',
      systemPrompt: projectAssistantPrompt(businessName, project.title, project.kind),
      firstMessage:
        project.kind === 'PROJECT'
          ? `Hi! Questions about ${project.title}? I can tell you what it covers and when it starts.`
          : `Hi! Any questions about ${project.title}? Ask me anything.`,
    })
    // Only the first caller links its assistant; a second one made at the same moment is dropped.
    const claimed = await prismaClient.webinar.updateMany({
      where: { id: project.id, livekitAgentId: project.livekitAgentId },
      data: { livekitAgentId: created.id },
    })
    if (claimed.count === 1) return asAssistant(created)
    await prismaClient.liveKitAgent.delete({ where: { id: created.id } }).catch(() => undefined)
    return projectAssistant(webinarId)
  } catch (error) {
    console.error('[assistants] could not get the project assistant', webinarId, error instanceof Error ? error.message : error)
    return null
  }
}
