import 'server-only'
import type { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { resolveRoomOwnerUserId } from '@/lib/messages/resolveRoomOwnerUserId'
import { agentVisibleTo } from './agentVisibility'

export type AgentEditAccess =
  | { ok: true; agentId: string; roomName: string; claimed: boolean }
  | { ok: false; reason: 'NOT_FOUND' | 'FORBIDDEN' }

/**
 * Can `userId` edit this LiveKit agent?
 * - Owned agents: only the owner.
 * - Legacy agents (userId NULL): only the owner implied by business/channel links, who claims it on
 *   first edit. Claiming is idempotent and race-safe (the conditional update only matches while
 *   userId is still NULL).
 */
export async function ensureAgentEditAccess(agentId: string, userId: string): Promise<AgentEditAccess> {
  const agent = await prismaClient.liveKitAgent.findUnique({
    where: { id: agentId },
    select: { id: true, roomName: true, userId: true },
  })
  if (!agent) return { ok: false, reason: 'NOT_FOUND' }
  if (agent.userId) {
    return agent.userId === userId
      ? { ok: true, agentId: agent.id, roomName: agent.roomName, claimed: false }
      : { ok: false, reason: 'FORBIDDEN' }
  }

  // A legacy agent goes to the creator its business or channel links point to, and to no one else:
  // an agent linked to nobody is never claimed by whoever edits it first.
  const impliedOwner = await resolveRoomOwnerUserId(agent.id, agent.roomName)
  if (impliedOwner !== userId) return { ok: false, reason: 'FORBIDDEN' }

  const claim = await prismaClient.liveKitAgent.updateMany({
    where: { id: agent.id, userId: null },
    data: { userId },
  })
  if (claim.count === 0) {
    // Someone claimed it between our read and write; re-check against the winner.
    const current = await prismaClient.liveKitAgent.findUnique({
      where: { id: agent.id },
      select: { userId: true },
    })
    if (current?.userId !== userId) return { ok: false, reason: 'FORBIDDEN' }
  }
  return { ok: true, agentId: agent.id, roomName: agent.roomName, claimed: claim.count > 0 }
}

/**
 * The assistants a creator sees and may use: their own, plus classic unowned ones linked to their
 * business, minus any already running someone else's business. Same rule for /ai-agents and every service picker.
 */
export function myAssistantsWhere(userId: string): Prisma.LiveKitAgentWhereInput {
  return {
    AND: [
      agentVisibleTo(userId),
      { NOT: { publishAgents: { some: { publishProfile: { userId: { not: userId } } } } } },
    ],
  }
}
