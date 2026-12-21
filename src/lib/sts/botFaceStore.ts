import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { isBotFace, type BotFace } from './botFace'

/** The creator's bot face; plain until they pick one. */
export async function getBotFace(userId: string): Promise<BotFace> {
  const row = await prismaClient.workspace.findUnique({ where: { userId }, select: { botFace: true } })
  return isBotFace(row?.botFace) ? row.botFace : 'plain'
}

/** Saves the face on the creator's workspace (made at onboarding's business card). */
export async function setBotFace(userId: string, face: BotFace): Promise<void> {
  const updated = await prismaClient.workspace.updateMany({ where: { userId }, data: { botFace: face } })
  if (updated.count === 0) throw new Error('Create your business first.')
}
