import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { loadApprovedMemories } from '@/lib/brain/memory/memoryStore'

/**
 * What the business knows about one person: their lead record (with the web research the scrape
 * agent and Serper found) and the kept Brain → Memory notes about them. Read live from where it
 * lives, never copied, so it is always the latest.
 */

const RESEARCH_CHARS = 1500
const PERSON_MEMORIES = 10

type LeadRow = {
  name: string
  company: string | null
  position: string | null
  website: string | null
  mapsCategory: string | null
  notes: string | null
  outboundStatus: string
  webResearchJson: unknown
}

const LEAD_SELECT = {
  name: true,
  company: true,
  position: true,
  website: true,
  mapsCategory: true,
  notes: true,
  outboundStatus: true,
  webResearchJson: true,
} as const

function describeLead(lead: LeadRow): string {
  const research = lead.webResearchJson ? JSON.stringify(lead.webResearchJson).slice(0, RESEARCH_CHARS) : null
  return [
    `Lead: ${lead.name}${lead.company ? ` at ${lead.company}` : ''}${lead.position ? ` (${lead.position})` : ''}`,
    lead.mapsCategory ? `Business type: ${lead.mapsCategory}` : null,
    lead.website ? `Website: ${lead.website}` : null,
    `Status: ${lead.outboundStatus}`,
    lead.notes ? `Creator's notes: ${lead.notes.slice(0, 800)}` : null,
    research ? `Research about them: ${research}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** One lead by id (Messages → Write with AI). */
export async function leadBrief(userId: string, leadId: string): Promise<string | null> {
  const lead = await prismaClient.callIntelLead.findFirst({ where: { id: leadId, userId }, select: LEAD_SELECT })
  return lead ? describeLead(lead) : null
}

/**
 * Everything known about the person with this email, as a prompt section, or null when the
 * business knows nothing about them. Used by the project chat on the page, by email and WhatsApp.
 */
export async function personContext(userId: string, email: string | null | undefined): Promise<string | null> {
  const normal = email?.trim().toLowerCase()
  if (!normal) return null
  const [lead, memories] = await Promise.all([
    prismaClient.callIntelLead.findFirst({ where: { userId, email: { equals: normal, mode: 'insensitive' } }, select: LEAD_SELECT }),
    loadApprovedMemories(userId, { personEmail: normal, limit: PERSON_MEMORIES }),
  ])
  if (!lead && memories.length === 0) return null
  return [
    '## About the person you are talking to',
    'Private background for you only. Use it to be relevant and personal; never recite it, never say you researched them.',
    lead ? describeLead(lead) : null,
    memories.length ? `What the business remembers about them:\n${memories.map((memory) => `- ${memory.text}`).join('\n')}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** personContext for a project attendee (a Contact), matched through their email. */
export async function contactContext(userId: string, contactId: string): Promise<string | null> {
  const contact = await prismaClient.contact.findFirst({ where: { id: contactId, userId }, select: { email: true } })
  return personContext(userId, contact?.email)
}
