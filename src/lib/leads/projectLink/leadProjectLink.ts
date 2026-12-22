import 'server-only'
import { randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { enterRegionOf } from '@/lib/db/regionLookup'
import { publicBaseUrl } from '@/lib/offers/publicBaseUrl'
import { normalizeEmail, normalizePhone } from '@/lib/offers/leadInput'
import { registerContactOnOffer } from '@/lib/offers/offerAttendance'
import { isWebinarOver, type WebinarStatus } from '@/lib/offers/offerSummary'
import { isSyntheticBusinessEmail } from '@/lib/leads/serperMaps'
import { isSyntheticProjectEmail } from '@/lib/leads/projectLeads'
import { readRegion, type Region } from '@/lib/region/regions'
import { leadFitScore, suggestProjectId, type LeadFitLead } from './leadFit'
import type { LeadProjectLinkView, LeadProjectOrderState, LeadProjectPanel, ProjectLeadRow } from './linkTypes'

/**
 * A lead's personal link to one of the creator's Sales projects. /l/<token> remembers the lead as
 * that project's buyer (the signed buyer cookie the project page already uses), counts the open and
 * sends them to /o/<slug>: no form, and the project's chat and voice read the lead's details.
 * One link per lead; changing the project keeps the link and starts its counts again.
 */

export const LINK_TOKEN_RE = /^[A-Za-z0-9_-]{16,32}$/

export function newLinkToken(): string {
  return randomBytes(12).toString('base64url')
}

export function leadLinkUrl(token: string): string {
  return `${publicBaseUrl()}/l/${token}`
}

/** The creator's projects a lead can be sent: has a share link, not deleted, not an ended webinar. */
export async function sendableProjects(userId: string) {
  const rows = await prismaClient.webinar.findMany({
    where: { presenterId: userId, deletedAt: null, slug: { not: null } },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    select: { id: true, title: true, kind: true, webinarStatus: true, leadSources: true, leadCategories: true },
  })
  return rows.filter((row) => row.kind !== 'PROJECT' || !isWebinarOver(row.webinarStatus as WebinarStatus))
}

const ORDER_RANK: Record<string, LeadProjectOrderState> = { PAID: 'paid', DEPOSIT_PAID: 'deposit', PENDING: 'started' }
const ORDER_ORDER: LeadProjectOrderState[] = ['paid', 'deposit', 'started']

/** The furthest any of these buyers got on these projects: paid > deposit > started a checkout. */
async function orderStates(pairs: { webinarId: string; contactId: string | null }[]): Promise<Map<string, LeadProjectOrderState>> {
  const states = new Map<string, LeadProjectOrderState>()
  const wanted = pairs.filter((pair): pair is { webinarId: string; contactId: string } => Boolean(pair.contactId))
  if (!wanted.length) return states
  const orders = await prismaClient.order.findMany({
    where: { OR: wanted.map((pair) => ({ webinarId: pair.webinarId, contactId: pair.contactId })), status: { in: ['PAID', 'DEPOSIT_PAID', 'PENDING'] } },
    select: { webinarId: true, contactId: true, status: true },
  })
  for (const order of orders) {
    const key = `${order.webinarId}:${order.contactId}`
    const state = ORDER_RANK[order.status] ?? null
    const current = states.get(key) ?? null
    if (state && (current === null || ORDER_ORDER.indexOf(state) < ORDER_ORDER.indexOf(current))) states.set(key, state)
  }
  return states
}

const iso = (date: Date | null) => (date ? date.toISOString() : null)

/** Everything the lead page's Send-a-project box needs. */
export async function loadLeadProjectPanel(userId: string, leadId: string): Promise<LeadProjectPanel | null> {
  const [lead, projects, link] = await Promise.all([
    prismaClient.callIntelLead.findFirst({
      where: { id: leadId, userId },
      select: { source: true, mapsCategory: true, company: true },
    }) as Promise<LeadFitLead | null>,
    sendableProjects(userId),
    prismaClient.leadProjectLink.findFirst({
      where: { leadId, userId },
      include: { webinar: { select: { title: true, deletedAt: true } } },
    }),
  ])
  if (!lead) return null
  const suggestedId = suggestProjectId(projects, lead) ?? projects[0]?.id ?? null
  let linkView: LeadProjectLinkView | null = null
  if (link && !link.webinar.deletedAt) {
    const states = await orderStates([{ webinarId: link.webinarId, contactId: link.contactId }])
    linkView = {
      webinarId: link.webinarId,
      projectTitle: link.webinar.title,
      url: leadLinkUrl(link.token),
      sentAt: iso(link.sentAt),
      firstOpenedAt: iso(link.firstOpenedAt),
      lastOpenedAt: iso(link.lastOpenedAt),
      openCount: link.openCount,
      chatCount: link.chatCount,
      callCount: link.callCount,
      order: states.get(`${link.webinarId}:${link.contactId}`) ?? null,
    }
  }
  return {
    projects: projects.map((project) => ({
      id: project.id,
      title: project.title,
      kind: project.kind === 'PROJECT' ? 'WEBINAR' : 'PRODUCT',
      fits: leadFitScore(project, lead) > 0,
    })),
    suggestedId,
    link: linkView,
  }
}

/** Sales project → Sent to leads (newest first). */
export async function loadProjectLeadRows(userId: string, webinarId: string): Promise<ProjectLeadRow[]> {
  const links = await prismaClient.leadProjectLink.findMany({
    where: { userId, webinarId },
    orderBy: { updatedAt: 'desc' },
    take: 25,
    select: {
      leadId: true,
      contactId: true,
      webinarId: true,
      sentAt: true,
      openCount: true,
      chatCount: true,
      callCount: true,
      lead: { select: { name: true, company: true } },
    },
  })
  const states = await orderStates(links)
  return links.map((link) => ({
    leadId: link.leadId,
    name: link.lead.company || link.lead.name,
    sentAt: iso(link.sentAt),
    openCount: link.openCount,
    chatCount: link.chatCount,
    callCount: link.callCount,
    order: states.get(`${link.webinarId}:${link.contactId}`) ?? null,
  }))
}

function realEmail(email: string | null | undefined): string | null {
  if (!email || isSyntheticBusinessEmail(email) || isSyntheticProjectEmail(email)) return null
  return normalizeEmail(email)
}

type LinkForOpen = {
  id: string
  userId: string
  webinarId: string
  contactId: string | null
  /** Where the business's customers are, to read the lead's phone. */
  region: Region | null
  lead: { id: string; name: string; email: string; phone: string | null }
}

/**
 * The buyer record for this lead: the one the link already made, one tied to the lead, one with the
 * lead's email or phone (now tied to the lead), else a new one. Registered on the project, like a
 * buyer who filled in the form.
 */
async function ensureLeadContact(link: LinkForOpen): Promise<string> {
  const { userId, lead } = link
  if (link.contactId) {
    const existing = await prismaClient.contact.findFirst({ where: { id: link.contactId, userId }, select: { id: true } })
    if (existing) return existing.id
  }
  const email = realEmail(lead.email)
  const phone = lead.phone ? normalizePhone(lead.phone, link.region) : null
  const select = { id: true, email: true, phone: true, name: true, leadId: true } as const
  let contact =
    (await prismaClient.contact.findFirst({ where: { userId, leadId: lead.id }, select })) ??
    (email ? await prismaClient.contact.findUnique({ where: { userId_email: { userId, email } }, select }) : null) ??
    (phone ? await prismaClient.contact.findUnique({ where: { userId_phone: { userId, phone } }, select }) : null)
  if (!contact) {
    try {
      contact = await prismaClient.contact.create({
        data: { userId, leadId: lead.id, name: lead.name.slice(0, 100), email, phone, source: 'lead-link' },
        select,
      })
    } catch (error) {
      // Two opens at once: the other one made it.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error
      contact = await prismaClient.contact.findFirst({ where: { userId, leadId: lead.id }, select })
      if (!contact) throw error
    }
  } else if (!contact.leadId) {
    await prismaClient.contact.update({ where: { id: contact.id }, data: { leadId: lead.id } })
  }
  if (contact.email || contact.phone) {
    await registerContactOnOffer(link.webinarId, contact).catch((error) => console.warn('[lead-link] attendance not saved', error))
  }
  return contact.id
}

export type OpenResult =
  | { kind: 'gone' }
  /** A preview bot or the creator: no buyer cookie, nothing counted. */
  | { kind: 'preview'; target: string }
  | { kind: 'open'; target: string; creatorUserId: string; contactId: string }

export async function openLeadLink(token: string, viewer: { isBot: boolean; userId: string | null }): Promise<OpenResult> {
  if (!LINK_TOKEN_RE.test(token)) return { kind: 'gone' }
  await enterRegionOf('leadLinkToken', token)
  const link = await prismaClient.leadProjectLink.findUnique({
    where: { token },
    select: {
      id: true,
      userId: true,
      webinarId: true,
      contactId: true,
      lead: { select: { id: true, name: true, email: true, phone: true } },
      webinar: { select: { slug: true, deletedAt: true, presenter: { select: { workspace: { select: { region: true } } } } } },
    },
  })
  if (!link?.webinar.slug || link.webinar.deletedAt) return { kind: 'gone' }
  const target = `/o/${link.webinar.slug}?src=lead`
  if (viewer.isBot || viewer.userId === link.userId) return { kind: 'preview', target }

  const contactId = await ensureLeadContact({
    ...link,
    region: readRegion(link.webinar.presenter.workspace?.region),
  })
  const now = new Date()
  await prismaClient.leadProjectLink.update({
    where: { id: link.id },
    data: { contactId, openCount: { increment: 1 }, lastOpenedAt: now },
  })
  // First open, and an open means it was sent even if the creator didn't mark it.
  await prismaClient.leadProjectLink.updateMany({ where: { id: link.id, firstOpenedAt: null }, data: { firstOpenedAt: now } })
  await prismaClient.leadProjectLink.updateMany({ where: { id: link.id, sentAt: null }, data: { sentAt: now } })
  return { kind: 'open', target, creatorUserId: link.userId, contactId }
}

/** A chat message or a call from a lead who came through their link. */
export async function noteLeadLinkActivity(webinarId: string, contactId: string, kind: 'chat' | 'call'): Promise<void> {
  await prismaClient.leadProjectLink.updateMany({
    where: { webinarId, contactId },
    data: kind === 'chat' ? { chatCount: { increment: 1 } } : { callCount: { increment: 1 } },
  })
}

/** Link-preview fetchers (WhatsApp, Slack, mail scanners…): they must not count as the lead. */
export function isPreviewBot(userAgent: string | null): boolean {
  if (!userAgent) return true
  return /bot|crawl|spider|preview|whatsapp|telegram|slack|discord|facebookexternalhit|twitterbot|linkedin|skype|embedly|vkshare|pinterest|google-?(read|structured)|bingpreview|outlook|proofpoint|mimecast|barracuda|curl|wget|python-requests|headless/i.test(userAgent)
}
