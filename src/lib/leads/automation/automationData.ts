import 'server-only'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { prismaClient } from '@/lib/prismaClient'

/**
 * Lead → Automation: where leads come from (sources), the segments worth acting on (presets) and
 * the creator's own apps they sync to (destinations). Every list is scoped to the signed-in creator.
 */

export type AutomationSourceId = 'maps' | 'meetings' | 'imports' | 'forms' | 'buyers'
export type AutomationDestinationId = 'twenty' | 'listmonk' | 'mautic' | 'n8n'
export type AutomationPresetId = 'high-fit' | 'follow-ups' | 'new-leads' | 'unpaid'

export type AutomationSource = { id: AutomationSourceId; name: string; category: string; count: number }
export type AutomationDestination = {
  id: AutomationDestinationId
  name: string
  category: string
  /** What syncing a segment to it will do, in plain words. */
  syncs: string
  /** Connected in Integrations. */
  connected: boolean
  /** Sending a segment to this app from Automation is built yet (n8n only, so far). */
  available: boolean
  href: string
}
/** One person in a segment, and where clicking them goes. */
export type AutomationPerson = { id: string; name: string; detail: string; href: string }
export type AutomationPreset = {
  id: AutomationPresetId
  label: string
  /** Natural-language query, with the important words bold. */
  segments: { text: string; bold?: boolean }[]
  people: AutomationPerson[]
  total: number
  sourceIds: AutomationSourceId[]
  destinationIds: AutomationDestinationId[]
}
export type AutomationData = {
  sources: AutomationSource[]
  destinations: AutomationDestination[]
  presets: AutomationPreset[]
}

const HIGH_FIT = 80
const NEW_LEAD_DAYS = 14
const UNPAID_DAYS = 14
const MATCH_WINDOW_DAYS = 30
const PEOPLE = 5

/** Lead matches keep their score in the request's reason: "Fit 86/100: …". */
function fitOf(reason: string | null): number {
  const match = reason?.match(/^Fit (\d{1,3})\/100/)
  return match ? Number(match[1]) : 0
}

export async function loadAutomationData(userId: string): Promise<AutomationData> {
  const business = await getCreatorBusiness(userId)
  const now = Date.now()
  const endOfToday = new Date(now)
  endOfToday.setHours(23, 59, 59, 999)

  const [mapsCount, meetingsCount, importsCount, formsCount, buyerCount, matchRequests, dueLeads, dueCount, newLeads, newCount, unpaidOrders, connectors] =
    await Promise.all([
      prismaClient.callIntelLead.count({ where: { userId, source: 'BUSINESS' } }),
      prismaClient.callIntelLead.count({ where: { userId, source: 'MEETING' } }),
      prismaClient.callIntelLead.count({ where: { userId, importApp: { not: null } } }),
      business ? prismaClient.formSubmission.count({ where: { workspaceId: business.workspaceId } }) : 0,
      prismaClient.contact.count({ where: { userId, orders: { some: { status: { in: ['PAID', 'DEPOSIT_PAID'] } } } } }),
      prismaClient.agentRequest.findMany({
        where: { userId, tool: 'propose_lead_match', createdAt: { gte: new Date(now - MATCH_WINDOW_DAYS * 86_400_000) } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, reason: true, detail: true, status: true, input: true },
        take: 200,
      }),
      // Follow-ups due: a follow-up date that is today or already past, on a lead not finished yet.
      prismaClient.callIntelLead.findMany({
        where: { userId, outboundStatus: { not: 'DONE' }, nextFollowUpAt: { lte: endOfToday } },
        orderBy: { nextFollowUpAt: 'asc' },
        select: { id: true, name: true, company: true, nextFollowUpAt: true },
        take: PEOPLE,
      }),
      prismaClient.callIntelLead.count({ where: { userId, outboundStatus: { not: 'DONE' }, nextFollowUpAt: { lte: endOfToday } } }),
      // New leads to contact: came in lately and still untouched.
      prismaClient.callIntelLead.findMany({
        where: { userId, outboundStatus: 'NEW', createdAt: { gte: new Date(now - NEW_LEAD_DAYS * 86_400_000) } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, company: true, mapsCategory: true },
        take: PEOPLE,
      }),
      prismaClient.callIntelLead.count({ where: { userId, outboundStatus: 'NEW', createdAt: { gte: new Date(now - NEW_LEAD_DAYS * 86_400_000) } } }),
      // Unpaid: started 1–14 days ago by someone who left an email or phone (an opened pay link with
      // no details is nobody to follow up).
      prismaClient.order.findMany({
        where: {
          userId,
          status: 'PENDING',
          createdAt: { lt: new Date(now - 86_400_000), gte: new Date(now - UNPAID_DAYS * 86_400_000) },
          contact: { OR: [{ email: { not: null } }, { phone: { not: null } }] },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, webinarId: true, webinar: { select: { title: true } }, contact: { select: { id: true, name: true, email: true, phone: true } } },
        take: 200,
      }),
      business
        ? prismaClient.workspacePartnerConnector.findMany({ where: { workspaceId: business.workspaceId, userId, enabled: true }, select: { kind: true } })
        : [],
    ])

  const highFit = matchRequests
    .map((r) => {
      // The lead a match is about, for opening it: the request's payload keeps its id.
      const payload = (r.input as { payload?: { leadId?: unknown } } | null)?.payload
      return { ...r, fit: fitOf(r.reason), leadId: typeof payload?.leadId === 'string' ? payload.leadId : null }
    })
    .filter((r) => r.fit >= HIGH_FIT)
  const connected = new Set(connectors.map((c) => c.kind.toLowerCase()))

  // One chip per person (newest order first), named by what they gave: name, else email or phone.
  const unpaidPeople: AutomationPerson[] = []
  const seenContacts = new Set<string>()
  for (const order of unpaidOrders) {
    const contact = order.contact
    if (!contact || seenContacts.has(contact.id)) continue
    seenContacts.add(contact.id)
    unpaidPeople.push({
      id: contact.id,
      name: contact.name?.trim() || contact.email || contact.phone || 'Customer',
      detail: order.webinar?.title ?? 'an order',
      href: order.webinarId ? `/projects?edit=${order.webinarId}` : '/projects',
    })
  }

  const sources: AutomationSource[] = [
    { id: 'maps', name: 'Google Maps crawl', category: 'Businesses found near you', count: mapsCount },
    { id: 'meetings', name: 'Meetings', category: 'Fathom and calendar', count: meetingsCount },
    { id: 'imports', name: 'Imports', category: 'n8n, files, Twenty, listmonk, Mautic', count: importsCount },
    { id: 'forms', name: 'Website forms', category: 'Callback and lead forms', count: formsCount },
    { id: 'buyers', name: 'Buyers', category: 'Paid orders', count: buyerCount },
  ]

  const destinations: AutomationDestination[] = [
    {
      id: 'twenty',
      name: 'Twenty',
      category: 'Your CRM',
      syncs: 'Each lead becomes a person (and company) in Twenty, each match a deal with its stage. When you move a deal there, the lead here follows.',
      connected: connected.has('twenty'),
      available: false,
      href: '/integrations/twenty',
    },
    {
      id: 'listmonk',
      name: 'listmonk',
      category: 'Your newsletter',
      syncs: 'Buyers and people who asked you to keep in touch join a listmonk list for your newsletters. Cold leads never do: they did not sign up.',
      connected: connected.has('listmonk'),
      available: false,
      href: '/integrations/listmonk',
    },
    {
      id: 'mautic',
      name: 'Mautic',
      category: 'Your email sequences',
      syncs: 'A segment goes into a Mautic campaign that sends follow-ups over days. Opens and clicks come back here and raise the lead’s score.',
      connected: connected.has('mautic'),
      available: false,
      href: '/integrations/mautic',
    },
    {
      id: 'n8n',
      name: 'n8n',
      category: 'Your workflows',
      syncs: 'The people in a segment are sent to one of your n8n workflows, for anything the other apps don’t do.',
      connected: connected.has('n8n'),
      available: true,
      href: '/integrations/partners?kind=n8n',
    },
  ]

  const presets: AutomationPreset[] = [
    {
      id: 'high-fit',
      label: 'High-fit leads',
      segments: [
        { text: 'Show leads with an ' },
        { text: `offer fit of ${HIGH_FIT}% or more`, bold: true },
        { text: ' and a ' },
        { text: 'first email ready', bold: true },
      ],
      people: highFit.slice(0, PEOPLE).map((r) => ({
        id: r.id,
        name: (r.detail ?? 'Lead').split(' · ')[0] || 'Lead',
        detail: `${r.fit}% fit`,
        // A pending match opens in Notifications (to approve its email); a handled one opens the lead.
        href: r.status === 'PENDING' || !r.leadId ? '/lead/automation?notifications=1' : `/lead/${r.leadId}`,
      })),
      total: highFit.length,
      sourceIds: ['maps', 'meetings', 'imports'],
      destinationIds: ['twenty', 'mautic', 'n8n'],
    },
    {
      id: 'follow-ups',
      label: 'Follow-ups due',
      segments: [
        { text: 'Show leads whose ' },
        { text: 'follow-up is today', bold: true },
        { text: ' or ' },
        { text: 'already overdue', bold: true },
      ],
      people: dueLeads.map((lead) => ({
        id: lead.id,
        name: lead.name,
        detail: lead.nextFollowUpAt && lead.nextFollowUpAt.getTime() < now - 86_400_000 ? 'overdue' : 'due today',
        href: `/lead/${lead.id}`,
      })),
      total: dueCount,
      sourceIds: ['maps', 'meetings', 'imports'],
      destinationIds: ['twenty', 'n8n'],
    },
    {
      id: 'new-leads',
      label: 'New leads to contact',
      segments: [
        { text: 'List leads from the ' },
        { text: `last ${NEW_LEAD_DAYS} days`, bold: true },
        { text: ' that ' },
        { text: 'nobody has contacted yet', bold: true },
      ],
      people: newLeads.map((lead) => ({ id: lead.id, name: lead.name, detail: lead.company ?? lead.mapsCategory ?? 'new', href: `/lead/${lead.id}` })),
      total: newCount,
      sourceIds: ['maps', 'meetings', 'imports'],
      destinationIds: ['twenty', 'mautic', 'n8n'],
    },
    {
      id: 'unpaid',
      label: 'Unpaid orders',
      segments: [
        { text: 'List people who ' },
        { text: 'started an order', bold: true },
        { text: ' in the last two weeks but ' },
        { text: 'never paid', bold: true },
      ],
      people: unpaidPeople.slice(0, PEOPLE),
      total: unpaidPeople.length,
      sourceIds: ['buyers', 'forms'],
      destinationIds: ['mautic', 'n8n'],
    },
  ]

  return {
    sources,
    destinations,
    presets,
  }
}
