import { auth } from '@clerk/nextjs/server'
import type { LiveKitAgent } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { startPerf, timeAsync } from '@/lib/dev/perf'

type ResolvedUserContext = {
  id: string
  clerkId: string
}

export type VerifyRoomOwnershipResult =
  | { ok: true; agent: LiveKitAgent | null }
  | { ok: false; reason: 'UNAUTHENTICATED' | 'FORBIDDEN' }

/**
 * Messaging room access: the room's agent belongs to the current user (directly or through their
 * business), or the user owns a MessageChannel for this roomName (covers orphan channels after agent
 * deletion and channel-only navigation).
 */
export async function verifyRoomOwnership(
  roomName: string,
  resolvedUser?: ResolvedUserContext,
): Promise<VerifyRoomOwnershipResult> {
  const timer = startPerf('messages.verifyRoomOwnership', { roomName })
  const clerkId =
    resolvedUser?.clerkId ??
    (await timeAsync('messages.verifyRoomOwnership.auth', () => auth())).userId
  if (!clerkId) {
    timer.end({ result: 'unauthenticated' })
    return { ok: false, reason: 'UNAUTHENTICATED' }
  }

  const user = resolvedUser
    ? { id: resolvedUser.id }
    : await timeAsync('messages.verifyRoomOwnership.user.findUnique', () =>
        prismaClient.user.findUnique({
          where: { clerkId },
          select: { id: true },
        }),
      )
  if (!user) {
    timer.end({ result: 'missing-user' })
    return { ok: false, reason: 'UNAUTHENTICATED' }
  }

  const agent = await timeAsync('messages.verifyRoomOwnership.liveKitAgent.findUnique', () =>
    prismaClient.liveKitAgent.findUnique({
      where: { roomName },
    }),
  )

  if (agent) {
    // The agent must be this creator's: its own row, or linked to their business. An agent merely
    // existing is not enough (any signed-in creator could otherwise read or change another
    // creator's website settings by its room name).
    const owned =
      agent.userId === user.id ||
      (await prismaClient.publishAgent.count({ where: { agentId: agent.id, publishProfile: { userId: user.id } } })) > 0
    if (owned) {
      timer.end({ result: 'agent' })
      return { ok: true, agent }
    }
    timer.end({ result: 'forbidden' })
    return { ok: false, reason: 'FORBIDDEN' }
  }

  const userScopedChannel = await timeAsync(
    'messages.verifyRoomOwnership.messageChannel.findFirst',
    () =>
      prismaClient.messageChannel.findFirst({
        where: {
          roomName,
          OR: [{ userId: user.id }, { publishProfile: { userId: user.id } }],
        },
        select: { id: true },
      }),
  )

  if (userScopedChannel) {
    timer.end({ result: 'channel' })
    return { ok: true, agent: null }
  }

  timer.end({ result: 'forbidden' })
  return { ok: false, reason: 'FORBIDDEN' }
}
