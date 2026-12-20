import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { readCallGuide, type CallGuideSettings } from './guide'

/** The creator's call guide from Lead → Automation, or the built-in one. */
export async function loadCallGuide(userId: string): Promise<CallGuideSettings> {
  const row = await prismaClient.callIntelSettings.findUnique({ where: { userId }, select: { callGuide: true } })
  return readCallGuide(row?.callGuide ?? null)
}
