import 'server-only'
import { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { attendeeEmailFor } from '@/lib/offers/offerAttendance'

/**
 * Who a chat, buyer or note belongs to, as a lead id. Email alone misses leads with no real address
 * (Google Maps, WhatsApp) and breaks when an email is edited, so everything that can be tied to a
 * lead by id is.
 */

const MIN_PHONE_DIGITS = 8
/** "(929) 994-9816" and "+1 929 994 9816" are the same number: the shorter must be the tail of the longer. */
const MIN_TAIL_DIGITS = 9

export function phoneDigits(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/\D/g, '') ?? ''
  return digits.length >= MIN_PHONE_DIGITS ? digits : null
}

function samePhone(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return short.length >= MIN_TAIL_DIGITS && long.endsWith(short)
}

/** Leads by email (case ignored): email → lead id. */
export async function leadIdsByEmail(userId: string, emails: readonly string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))]
  const found = new Map<string, string>()
  if (!wanted.length) return found
  const rows = await prismaClient.callIntelLead.findMany({
    where: { userId, OR: wanted.map((email) => ({ email: { equals: email, mode: 'insensitive' as const } })) },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true },
  })
  for (const row of rows) {
    const key = row.email.toLowerCase()
    if (!found.has(key)) found.set(key, row.id)
  }
  return found
}

/** Leads by phone number however it was typed: digits → lead id (the oldest lead wins). */
export async function leadIdsByPhone(userId: string, phones: readonly string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(phones.map(phoneDigits).filter((digits): digits is string => Boolean(digits)))]
  const found = new Map<string, string>()
  if (!wanted.length) return found
  // Phones are stored as typed, so compare digits in SQL; the tail rule then picks exact matches.
  const tails = wanted.map((digits) => `%${digits.slice(-MIN_TAIL_DIGITS)}`)
  const rows = await prismaClient.$queryRaw<{ id: string; digits: string }[]>(Prisma.sql`
    SELECT "id", regexp_replace("phone", '\\D', '', 'g') AS "digits"
    FROM "CallIntelLead"
    WHERE "userId" = ${userId}::uuid
      AND "phone" IS NOT NULL
      AND regexp_replace("phone", '\\D', '', 'g') LIKE ANY (${tails})
    ORDER BY "createdAt" ASC
  `)
  for (const digits of wanted) {
    const match = rows.find((row) => samePhone(row.digits, digits))
    if (match) found.set(digits, match.id)
  }
  return found
}

/** Project buyers (Contacts) → lead id: the lead they were tied to, else by email, else by phone. */
export async function leadIdsForContacts(userId: string, contactIds: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  if (!contactIds.length) return found
  const contacts = await prismaClient.contact.findMany({
    where: { userId, id: { in: [...new Set(contactIds)] } },
    select: { id: true, leadId: true, email: true, phone: true },
  })
  const untied = contacts.filter((contact) => !contact.leadId)
  const [byEmail, byPhone] = await Promise.all([
    leadIdsByEmail(userId, untied.map((contact) => attendeeEmailFor(contact))),
    leadIdsByPhone(userId, untied.flatMap((contact) => (contact.phone ? [contact.phone] : []))),
  ])
  for (const contact of contacts) {
    const digits = phoneDigits(contact.phone)
    const leadId = contact.leadId ?? byEmail.get(attendeeEmailFor(contact).toLowerCase()) ?? (digits ? byPhone.get(digits) : undefined)
    if (leadId) found.set(contact.id, leadId)
  }
  return found
}

/** The project buyers who are this lead: tied to it, or with its email or phone. */
export async function contactIdsForLead(
  userId: string,
  lead: { id: string; email: string; phone: string | null },
): Promise<string[]> {
  const digits = phoneDigits(lead.phone)
  const contacts = await prismaClient.contact.findMany({
    where: {
      userId,
      OR: [
        { leadId: lead.id },
        { email: { equals: lead.email, mode: 'insensitive' } },
        ...(digits ? [{ phone: { endsWith: digits.slice(-MIN_TAIL_DIGITS) } }] : []),
      ],
    },
    select: { id: true, leadId: true, email: true, phone: true },
  })
  const email = lead.email.toLowerCase()
  return contacts
    .filter((contact) => {
      if (contact.leadId) return contact.leadId === lead.id
      // Not tied yet: the same address, or the same number (not just the same last digits).
      if (contact.email?.toLowerCase() === email) return true
      const theirs = phoneDigits(contact.phone)
      return Boolean(digits && theirs && samePhone(theirs, digits))
    })
    .map((contact) => contact.id)
}
