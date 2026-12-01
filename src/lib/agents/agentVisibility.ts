import type { Prisma } from '@prisma/client'

/**
 * The one rule for which assistants a creator may see and use: their own, plus legacy unowned ones
 * (userId NULL) only when linked to *their* business. An unowned agent linked to nobody belongs to
 * no creator, so it is shown to none (it used to be visible to, and claimable by, everyone).
 */
export function agentVisibleTo(userId: string): Prisma.LiveKitAgentWhereInput {
  return {
    OR: [{ userId }, { userId: null, publishAgents: { some: { publishProfile: { userId } } } }],
  }
}
