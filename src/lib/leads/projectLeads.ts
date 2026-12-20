import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { attendeeEmailFor, phoneFromAttendeeEmail } from '@/lib/offers/offerAttendance'

/**
 * Project and product buyers as leads (Lead → List, type Project). Everyone who leaves their email
 * or WhatsApp on a project or product link, or registers for a webinar, becomes a lead, so they can
 * be followed up like any other: status, research, and a chat in Messages.
 *
 * A WhatsApp-only buyer is keyed by the reserved `whatsapp-<digits>@lead.invalid` address (the same
 * one their attendance uses), with the real number in `phone`. A lead that already has the same
 * address (from Fathom, an import…) is left as it is, apart from a phone number it lacked.
 */

export const PROJECT_LEAD_SOURCE = 'PROJECT'

/** The never-deliverable address a WhatsApp-only buyer is stored under. */
export function isSyntheticProjectEmail(email: string | null | undefined): boolean {
  return Boolean(email && /@lead\.invalid$/i.test(email))
}

type Buyer = { email: string | null; phone: string | null; name: string | null }

function leadFields(userId: string, buyer: Buyer) {
  const email = attendeeEmailFor(buyer).toLowerCase()
  return {
    userId,
    email,
    // The name they gave, else how they reached out; never a name made up from the address.
    name: (buyer.name?.trim() || buyer.email || buyer.phone || 'Buyer').slice(0, 255),
    phone: buyer.phone ?? phoneFromAttendeeEmail(email),
    source: PROJECT_LEAD_SOURCE,
  }
}

/** One buyer who just left their details on a project or product link. */
/** Returns the lead's id (new or existing), or null when the buyer gave nothing usable. */
export async function upsertProjectLead(userId: string, buyer: Buyer): Promise<string | null> {
  const data = leadFields(userId, buyer)
  if (!data.email || data.email === 'whatsapp-@lead.invalid') return null
  const existing = await prismaClient.callIntelLead.findUnique({
    where: { userId_email: { userId, email: data.email } },
    select: { id: true, phone: true },
  })
  if (existing) {
    if (!existing.phone && data.phone) await prismaClient.callIntelLead.update({ where: { id: existing.id }, data: { phone: data.phone } })
    return existing.id
  }
  await prismaClient.callIntelLead.createMany({ data: [data], skipDuplicates: true })
  const created = await prismaClient.callIntelLead.findUnique({ where: { userId_email: { userId, email: data.email } }, select: { id: true } })
  return created?.id ?? null
}

/**
 * Buyers and webinar registrants who are not leads yet (they came before this, or by a path that
 * missed it) become leads. Run when the lead list loads; a no-op once everyone is in.
 */
export async function syncProjectLeads(userId: string) {
  const [contacts, attendances] = await Promise.all([
    // Buyers already tied to a lead (e.g. through the lead's personal project link) are that lead.
    prismaClient.contact.findMany({
      where: { userId, leadId: null },
      orderBy: { createdAt: 'desc' },
      take: 2000,
      select: { email: true, phone: true, name: true },
    }),
    prismaClient.attendance.findMany({
      where: { webinar: { presenterId: userId } },
      orderBy: { createdAt: 'desc' },
      take: 2000,
      // `user` is the attendee (the relation's name in the schema).
      select: { user: { select: { email: true, name: true } } },
    }),
  ])
  const buyers = new Map<string, ReturnType<typeof leadFields>>()
  for (const contact of contacts) {
    const fields = leadFields(userId, contact)
    if (fields.email !== 'whatsapp-@lead.invalid') buyers.set(fields.email, fields)
  }
  for (const { user: attendee } of attendances) {
    const fields = leadFields(userId, { email: attendee.email, phone: null, name: attendee.name === 'Guest' ? null : attendee.name })
    if (!buyers.has(fields.email)) buyers.set(fields.email, fields)
  }
  if (!buyers.size) return
  const existing = await prismaClient.callIntelLead.findMany({
    where: { userId, email: { in: [...buyers.keys()] } },
    select: { email: true },
  })
  for (const lead of existing) buyers.delete(lead.email.toLowerCase())
  if (buyers.size) await prismaClient.callIntelLead.createMany({ data: [...buyers.values()], skipDuplicates: true })
  if (contacts.length) await tieContactsToLeads(userId)
}

/** Buyers not tied to a lead yet get the lead with their address (or their WhatsApp-only address). */
async function tieContactsToLeads(userId: string) {
  await prismaClient.$executeRaw`
    UPDATE "Contact" c
    SET "leadId" = l."id"
    FROM "CallIntelLead" l
    WHERE c."userId" = ${userId}::uuid
      AND c."leadId" IS NULL
      AND l."userId" = c."userId"
      AND (
        (c."email" IS NOT NULL AND lower(l."email") = lower(c."email"))
        OR (c."email" IS NULL AND c."phone" IS NOT NULL AND lower(l."email") = 'whatsapp-' || regexp_replace(c."phone", '\D', '', 'g') || '@lead.invalid')
      )
  `
}
