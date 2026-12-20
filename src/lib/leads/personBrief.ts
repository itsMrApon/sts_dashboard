import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { loadPersonMemories } from '@/lib/brain/memory/memoryStore'
import { askedContextLines, isAskedPeriod } from '@/lib/leads/asked'
import { readAskedCalcs } from '@/lib/leads/callGuide/guide'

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
  mapsRating: number | null
  mapsReviewCount: number | null
  address: string | null
  notes: string | null
  outboundStatus: string
  webResearchJson: unknown
  askedProblem: string | null
  askedCost: number | null
  askedCurrency: string | null
  askedPeriod: string | null
  askedCalc: unknown
}

const LEAD_SELECT = {
  name: true,
  company: true,
  position: true,
  website: true,
  mapsCategory: true,
  mapsRating: true,
  mapsReviewCount: true,
  address: true,
  notes: true,
  outboundStatus: true,
  webResearchJson: true,
  askedProblem: true,
  askedCost: true,
  askedCurrency: true,
  askedPeriod: true,
  askedCalc: true,
} as const

function describeLead(lead: LeadRow): string {
  const research = lead.webResearchJson ? JSON.stringify(lead.webResearchJson).slice(0, RESEARCH_CHARS) : null
  return [
    `Lead: ${lead.name}${lead.company ? ` at ${lead.company}` : ''}${lead.position ? ` (${lead.position})` : ''}`,
    lead.mapsCategory ? `Business type: ${lead.mapsCategory}` : null,
    lead.website ? `Website: ${lead.website}` : null,
    lead.address ? `Address: ${lead.address}` : null,
    lead.mapsRating != null ? `Google rating: ${lead.mapsRating}${lead.mapsReviewCount != null ? ` from ${lead.mapsReviewCount} reviews` : ''}` : null,
    `Status: ${lead.outboundStatus}`,
    // What they said hurts and what it costs them: the AI speaks to it, in their numbers.
    ...askedContextLines({
      problem: lead.askedProblem,
      cost: lead.askedCost,
      currency: lead.askedCurrency,
      period: isAskedPeriod(lead.askedPeriod) ? lead.askedPeriod : null,
      from: null,
      at: null,
      calcs: readAskedCalcs(lead.askedCalc),
    }),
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

function personSection(lead: LeadRow | null, memories: { text: string }[]): string | null {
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

/**
 * Everything known about the person with this email, as a prompt section, or null when the
 * business knows nothing about them. Used by the project chat on the page, by email and WhatsApp.
 */
export async function personContext(userId: string, email: string | null | undefined): Promise<string | null> {
  const normal = email?.trim().toLowerCase()
  if (!normal) return null
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { userId, email: { equals: normal, mode: 'insensitive' } },
    select: { ...LEAD_SELECT, id: true },
  })
  const memories = await loadPersonMemories(userId, { leadId: lead?.id, email: normal }, PERSON_MEMORIES)
  return personSection(lead, memories)
}

/** The same for a known lead (by id), so leads with no real email (Google Maps, WhatsApp) work too. */
export async function leadPersonContext(userId: string, leadId: string): Promise<string | null> {
  const lead = await prismaClient.callIntelLead.findFirst({ where: { id: leadId, userId }, select: { ...LEAD_SELECT, email: true } })
  if (!lead) return null
  const memories = await loadPersonMemories(userId, { leadId, email: lead.email }, PERSON_MEMORIES)
  return personSection(lead, memories)
}

/**
 * personContext for a project buyer (a Contact): by the lead they belong to (they came through the
 * lead's personal link), else matched through their email.
 */
export async function contactContext(userId: string, contactId: string): Promise<string | null> {
  const contact = await prismaClient.contact.findFirst({ where: { id: contactId, userId }, select: { email: true, leadId: true } })
  if (contact?.leadId) return leadPersonContext(userId, contact.leadId)
  return personContext(userId, contact?.email)
}
