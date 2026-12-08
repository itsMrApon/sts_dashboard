import { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { sanitizeAutomationRules, type AutomationRules } from './rules'

/** The creator's automation rules (defaults until they change one). No Next.js imports: jobs use it too. */
export async function loadAutomationRules(userId: string): Promise<AutomationRules> {
  const row = await prismaClient.callIntelSettings.findUnique({ where: { userId }, select: { automationRules: true } })
  return sanitizeAutomationRules(row?.automationRules)
}

export async function saveAutomationRules(userId: string, rules: AutomationRules): Promise<AutomationRules> {
  const clean = sanitizeAutomationRules(rules)
  const json = clean as unknown as Prisma.InputJsonValue
  await prismaClient.callIntelSettings.upsert({
    where: { userId },
    create: { userId, automationRules: json },
    update: { automationRules: json },
  })
  return clean
}
