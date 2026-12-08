import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { attendeeEmailFor } from '@/lib/offers/offerAttendance'
import { isSyntheticProjectEmail } from '@/lib/leads/projectLeads'

/**
 * Everyone who messages the business on WhatsApp is a lead (Lead → List, type WhatsApp), keyed by
 * the reserved `whatsapp-<digits>@lead.invalid` address until they give a real email. The AI asks
 * for their company, email or website and saves what they say here; researching them waits for the
 * creator's approval on Lead → Automation (researchReview WAITING → APPROVED).
 */

export const WHATSAPP_LEAD_SOURCE = 'WHATSAPP'

const LEAD_SELECT = {
  id: true,
  email: true,
  name: true,
  company: true,
  website: true,
  phone: true,
  source: true,
  researchReview: true,
  webResearchJson: true,
} as const

export type WhatsAppLead = {
  id: string
  email: string
  name: string
  company: string | null
  website: string | null
  phone: string | null
  source: string
  researchReview: string | null
  webResearchJson: unknown
}

function phoneVariants(phone: string): string[] {
  const digits = phone.replace(/\D/g, '')
  return digits.length >= 8 ? [`+${digits}`, digits] : []
}

/** A WhatsApp profile name worth using ("Rafi", not "+880…" or "~"). */
function realName(name: string | null | undefined): string | null {
  const clean = name?.replace(/\s+/g, ' ').trim() ?? ''
  return clean && /\p{L}/u.test(clean) ? clean.slice(0, 255) : null
}

/**
 * The lead behind this WhatsApp number: an existing lead with the number (any source), else a new
 * WhatsApp lead. Its name follows the WhatsApp profile until something better is known.
 */
export async function ensureWhatsAppLead(userId: string, phone: string, profileName?: string | null): Promise<WhatsAppLead | null> {
  const variants = phoneVariants(phone)
  if (!variants.length) return null
  const syntheticEmail = attendeeEmailFor({ email: null, phone: variants[0]! }).toLowerCase()
  const name = realName(profileName)

  const existing = await prismaClient.callIntelLead.findFirst({
    where: { userId, OR: [{ email: syntheticEmail }, { phone: { in: variants } }] },
    // The first lead with this number (one found or imported before they wrote keeps its history).
    orderBy: { createdAt: 'asc' },
    select: LEAD_SELECT,
  })
  if (existing) {
    // A lead first named after its number gets the profile name once there is one.
    if (name && variants.some((variant) => existing.name === variant)) {
      return prismaClient.callIntelLead.update({ where: { id: existing.id }, data: { name }, select: LEAD_SELECT })
    }
    return existing
  }
  await prismaClient.callIntelLead.createMany({
    data: [{ userId, email: syntheticEmail, name: name ?? variants[0]!, phone: variants[0]!, source: WHATSAPP_LEAD_SOURCE }],
    skipDuplicates: true,
  })
  return prismaClient.callIntelLead.findFirst({ where: { userId, email: syntheticEmail }, select: LEAD_SELECT })
}

export type CollectedDetails = { name?: string; company?: string; email?: string; website?: string }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function cleanWebsite(value: string | undefined): string | null {
  const text = value?.trim()
  if (!text || !/\.[a-z]{2,}/i.test(text) || /\s/.test(text)) return null
  return (/^https?:\/\//i.test(text) ? text : `https://${text}`).slice(0, 500)
}

/**
 * Saves what the person told the AI (company, email, website, name) on their lead. A real email
 * that already belongs to another lead joins the two: that lead gets the number and the details,
 * and the stand-in WhatsApp lead goes. Anything worth researching puts the lead on the creator's
 * "From WhatsApp" list (nothing is researched until they approve).
 */
export async function saveCollectedDetails(userId: string, lead: WhatsAppLead, details: CollectedDetails): Promise<WhatsAppLead> {
  const company = details.company?.trim().slice(0, 255) || null
  const website = cleanWebsite(details.website)
  const name = realName(details.name)
  const email = details.email?.trim().toLowerCase()
  const realEmail = email && EMAIL_RE.test(email) && !isSyntheticProjectEmail(email) ? email.slice(0, 255) : null

  let target = lead
  if (realEmail && realEmail !== lead.email) {
    const other = await prismaClient.callIntelLead.findFirst({ where: { userId, email: realEmail }, select: LEAD_SELECT })
    if (other) {
      // The stand-in lead only ever held the chat's number and what the AI saved: fold it in.
      await prismaClient.callIntelLead.update({
        where: { id: other.id },
        data: {
          phone: other.phone ?? lead.phone,
          company: other.company ?? lead.company,
          website: other.website ?? lead.website,
        },
      })
      if (lead.source === WHATSAPP_LEAD_SOURCE && isSyntheticProjectEmail(lead.email)) {
        await prismaClient.callIntelLead.delete({ where: { id: lead.id } }).catch(() => null)
      }
      target = (await prismaClient.callIntelLead.findUnique({ where: { id: other.id }, select: LEAD_SELECT })) ?? other
    } else if (isSyntheticProjectEmail(lead.email)) {
      target = await prismaClient.callIntelLead.update({ where: { id: lead.id }, data: { email: realEmail }, select: LEAD_SELECT })
    }
  }

  const data: { company?: string; website?: string; name?: string; researchReview?: string } = {}
  if (company && company !== target.company) data.company = company
  if (website && website !== target.website) data.website = website
  // A name they typed beats the WhatsApp profile name, but not a name the creator set.
  if (name && (target.name === target.phone || target.source === WHATSAPP_LEAD_SOURCE)) data.name = name
  const researchable = Boolean(data.company || data.website || realEmail)
  if (researchable && !target.webResearchJson && !target.researchReview) data.researchReview = 'WAITING'
  if (!Object.keys(data).length) return target
  return prismaClient.callIntelLead.update({ where: { id: target.id }, data, select: LEAD_SELECT })
}

/** What is still missing, so the AI asks only for that (and never twice). */
export function missingDetails(lead: WhatsAppLead | null) {
  return {
    company: !lead?.company,
    email: !lead || isSyntheticProjectEmail(lead.email),
    website: !lead?.website,
  }
}
