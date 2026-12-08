'use server'

import type { Prisma } from '@prisma/client'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { ensureAgentEditAccess, myAssistantsWhere } from '@/lib/agents/agentAccess'
import { SLOT_SERVICES, canRunService, isAssistantService, isSlotService, type AssistantService, type SlotService } from '@/lib/agents/assistantServices'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import {
  ASSISTANT_LIMITS,
  createAssistantForOwner,
  linkAssistantForOwner,
  revalidateAssistants,
  saveAssistantBehaviourForOwner,
  type NewAssistantInput,
} from '@/lib/agents/assistantWrites'
import { SERVICE_KIND, linkedAgentId } from '@/lib/services/serviceConfig'
import { TONES, sanitizeChatConfig } from '@/lib/services/types'
import { sanitizeWhatsAppBehaviour, withCustomRequests, type WhatsAppBehaviour } from '@/lib/whatsapp/behaviour'
import {
  isAssistantGoal,
  isAssistantLanguage,
  personaFirstMessage,
  personaPrompt,
  type AssistantLanguage,
} from '@/lib/agents/personaPrompt'
import { chatStyleInstruction } from '@/lib/services/persona'
import { buildAgentContext } from '@/lib/messages/buildAgentContext'
import { generateReply } from '@/lib/messages/geminiText'
import { decryptToken } from '@/lib/messages/encrypt'
import { getUserVoiceCredentialByUserId } from '@/lib/voiceCredentialsRepo'

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string }

export type AssistantSummary = {
  id: string
  name: string
  /** Null = the business room (holds the business's public address; runs no service). */
  service: AssistantService | null
  /** Project assistants: the project they answer for. */
  project: { id: string; title: string } | null
  /** Services this assistant runs right now. */
  inUse: AssistantService[]
  /** Holds the business's public address: can't be deleted. */
  isBusinessAddress: boolean
  language: string
  firstMessage: string
  systemPrompt: string
  updatedAt: string
  /** WhatsApp assistants: their Behaviour (opening options, sales, leads, hand-off). */
  whatsapp: WhatsAppBehaviour | null
}

const NAME_MAX = ASSISTANT_LIMITS.name

async function signedInBusiness() {
  const auth = await onAuthenticateUser()
  if (!auth.user) return null
  const business = await getCreatorBusiness(auth.user.id)
  return business ? { userId: auth.user.id, business } : null
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** The signed-in creator's assistants, with what each one runs. */
export async function listAssistants(): Promise<AssistantSummary[]> {
  const me = await signedInBusiness()
  if (!me) return []
  const [agents, rows, projects] = await Promise.all([
    prismaClient.liveKitAgent.findMany({
      where: myAssistantsWhere(me.userId),
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, service: true, language: true, firstMessage: true, systemPrompt: true, updatedAt: true, serviceSettings: true },
    }),
    prismaClient.serviceConfig.findMany({
      where: { workspaceId: me.business.workspaceId },
      select: { kind: true, config: true },
    }),
    prismaClient.webinar.findMany({
      where: { presenterId: me.userId, deletedAt: null, livekitAgentId: { not: null } },
      select: { id: true, title: true, livekitAgentId: true },
    }),
  ])
  const projectOf = new Map(projects.map((project) => [project.livekitAgentId!, { id: project.id, title: project.title }]))
  const users = new Map<string, AssistantService[]>()
  for (const [agentId] of projectOf) users.set(agentId, ['project'])
  for (const service of SLOT_SERVICES) {
    const id = linkedAgentId(rows.find((row) => row.kind === SERVICE_KIND[service])?.config)
    if (id) users.set(id, [...(users.get(id) ?? []), service])
  }
  const summaries = agents.map((agent) => ({
    id: agent.id,
    name: agent.name,
    service: isAssistantService(agent.service) ? agent.service : null,
    project: agent.service === 'project' ? (projectOf.get(agent.id) ?? null) : null,
    inUse: (users.get(agent.id) ?? []).filter((service) => canRunService(agent.service, service)),
    isBusinessAddress: agent.id === me.business.agentId,
    language: agent.language,
    firstMessage: agent.firstMessage ?? '',
    systemPrompt: agent.systemPrompt ?? '',
    updatedAt: agent.updatedAt.toISOString(),
    whatsapp: agent.service === 'whatsapp' ? sanitizeWhatsAppBehaviour(record(agent.serviceSettings).whatsapp) : null,
  }))
  // Assistants that run something come first (the rest keep their creation order).
  return [...summaries.filter((item) => item.inUse.length > 0), ...summaries.filter((item) => item.inUse.length === 0)]
}

/** One assistant's service behaviour (merged with the live service when it runs it). */
export async function getAssistantServiceSettings(agentId: string): Promise<Result<{ settings: Record<string, unknown> }>> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  const access = await ensureAgentEditAccess(agentId, me.userId)
  if (!access.ok) return { ok: false, error: 'Assistant not found' }
  const agent = await prismaClient.liveKitAgent.findUnique({ where: { id: access.agentId }, select: { serviceSettings: true } })
  return { ok: true, settings: record(agent?.serviceSettings) }
}

/**
 * Makes `agentId` the assistant that runs `service` (null unlinks it, which takes the service
 * offline). Shared with the agent bridge: see linkAssistantForOwner.
 */
export async function linkAssistantToService(service: SlotService, agentId: string | null): Promise<Result> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  return linkAssistantForOwner({ userId: me.userId, workspaceId: me.business.workspaceId }, service, agentId)
}

/** Saves an assistant's behaviour for its service (Chat greeting, Form questions, call length…). */
export async function saveAssistantBehaviour(
  agentId: string,
  service: AssistantService,
  settings: unknown,
): Promise<Result<{ settings: Record<string, unknown> }>> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  return saveAssistantBehaviourForOwner(me.userId, agentId, service, settings)
}

export type { NewAssistantInput }

/** Creates an assistant made for one service. Text is stored exactly as given (Bangla intact). */
export async function createAssistant(input: NewAssistantInput): Promise<Result<{ id: string; linked: boolean }>> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  return createAssistantForOwner({ userId: me.userId, workspaceId: me.business.workspaceId }, input)
}

/**
 * New assistant in steps (service, name & voice, what it does): the prompt is a short persona;
 * the Brain gives it the business facts at reply time. `useNow` makes it run the service.
 */
export async function createAssistantFromSteps(input: {
  service: SlotService
  name: string
  tone: string
  language: AssistantLanguage
  goals: string[]
  note: string
  useNow: boolean
  /** WhatsApp only: its Behaviour and the custom-request questions (written into its prompt). */
  whatsapp?: WhatsAppBehaviour
  customRequests?: string
}): Promise<Result<{ id: string; linked: boolean }>> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  if (!isSlotService(input?.service)) return { ok: false, error: 'Pick a service' }
  const language: AssistantLanguage = isAssistantLanguage(input.language) ? input.language : 'both'
  const tone = TONES.some((item) => item.id === input.tone) ? input.tone : 'friendly'
  const goals = (Array.isArray(input.goals) ? input.goals : []).filter(isAssistantGoal)
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) : ''
  return createAssistantForOwner(
    { userId: me.userId, workspaceId: me.business.workspaceId },
    {
      name: typeof input.name === 'string' ? input.name : '',
      service: input.service,
      systemPrompt:
        input.service === 'whatsapp'
          ? withCustomRequests(
              personaPrompt({ businessName: me.business.name, service: input.service, tone, goals, note, language }),
              typeof input.customRequests === 'string' ? input.customRequests.slice(0, 2000) : '',
            )
          : personaPrompt({ businessName: me.business.name, service: input.service, tone, goals, note, language }),
      behaviour: input.service === 'whatsapp' ? sanitizeWhatsAppBehaviour(input.whatsapp) : undefined,
      firstMessage: personaFirstMessage(me.business.name, input.service, language),
      language: language === 'bn' ? 'bn' : 'en',
      link: input.useNow ? true : 'if-free',
    },
  )
}

/** Renames an assistant. (Prompt, first message and language: updateLiveKitAgent.) */
export async function renameAssistant(agentId: string, name: string): Promise<Result> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  const clean = (name ?? '').trim().slice(0, NAME_MAX)
  if (!clean) return { ok: false, error: 'Give the assistant a name' }
  const access = await ensureAgentEditAccess(agentId, me.userId)
  if (!access.ok) return { ok: false, error: 'Assistant not found' }
  await prismaClient.liveKitAgent.update({ where: { id: access.agentId }, data: { name: clean } })
  revalidateAssistants()
  return { ok: true }
}

/** Deletes an assistant. Services it ran go offline until another assistant is picked. */
export async function deleteAssistant(agentId: string): Promise<Result> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  const access = await ensureAgentEditAccess(agentId, me.userId)
  if (!access.ok) return { ok: false, error: 'Assistant not found' }
  // The business's public links (/chat/<room>, site key) hang off this assistant's room.
  if (access.agentId === me.business.agentId) {
    return { ok: false, error: "This assistant holds your business's public address, so it can't be deleted. You can still stop using it for every service." }
  }
  // A project assistant lives as long as its project: it is that project's only voice.
  const project = await prismaClient.webinar.findFirst({
    where: { livekitAgentId: access.agentId, deletedAt: null },
    select: { title: true },
  })
  if (project) {
    return { ok: false, error: `This assistant answers for ${project.title}. Edit its prompt instead, or delete the project.` }
  }
  const rows = await prismaClient.serviceConfig.findMany({
    where: { workspaceId: me.business.workspaceId },
    select: { kind: true, config: true },
  })
  for (const row of rows) {
    if (linkedAgentId(row.config) !== access.agentId) continue
    const config = { ...record(row.config) }
    delete config.agentId
    await prismaClient.serviceConfig.update({
      where: { workspaceId_kind: { workspaceId: me.business.workspaceId, kind: row.kind } },
      data: { config: config as Prisma.InputJsonObject, enabled: false },
    })
  }
  await prismaClient.liveKitAgent.delete({ where: { id: access.agentId } })
  revalidateAssistants()
  return { ok: true }
}

const PREVIEW_HISTORY = 12

/**
 * Owner-only test chat for an assistant that may not be live yet: replies with this assistant's
 * prompt and the (unsaved) chat settings from the editor. Nothing is stored.
 */
export async function previewAssistantChat(input: {
  agentId: string
  config: unknown
  history: { role: 'user' | 'assistant'; content: string }[]
  message: string
}): Promise<Result<{ reply: string }>> {
  const me = await signedInBusiness()
  if (!me) return { ok: false, error: 'UNAUTHENTICATED' }
  const access = await ensureAgentEditAccess(input.agentId, me.userId)
  if (!access.ok) return { ok: false, error: 'Assistant not found' }
  const message = typeof input.message === 'string' ? input.message.trim().slice(0, 4000) : ''
  if (!message) return { ok: false, error: 'Type a message' }

  const [agent, credential] = await Promise.all([
    prismaClient.liveKitAgent.findUnique({
      where: { id: access.agentId },
      select: { name: true, systemPrompt: true, firstMessage: true, llmModel: true },
    }),
    getUserVoiceCredentialByUserId(me.userId),
  ])
  if (!agent) return { ok: false, error: 'Assistant not found' }
  let apiKey: string | null = null
  try {
    apiKey = decryptToken(credential?.googleApiKey) || null
  } catch {
    apiKey = null
  }

  const context = await buildAgentContext(me.business.roomName, {
    persona: { name: agent.name, systemPrompt: agent.systemPrompt, firstMessage: agent.firstMessage },
  })
  const history = (Array.isArray(input.history) ? input.history : [])
    .filter((turn) => (turn.role === 'user' || turn.role === 'assistant') && typeof turn.content === 'string')
    .slice(-PREVIEW_HISTORY)
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 4000), timestamp: new Date().toISOString() }))
  const result = await generateReply({
    userMessage: message,
    history,
    systemPrompt: `${context.systemInstruction}\n\n${chatStyleInstruction(sanitizeChatConfig(input.config))}`,
    llmModel: agent.llmModel || undefined,
    apiKey,
    accountUserId: me.userId,
    usageSurface: 'messages',
  })
  return result.ok ? { ok: true, reply: result.text } : { ok: false, error: result.error }
}
