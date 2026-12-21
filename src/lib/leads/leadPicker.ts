import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { isDeliverableEmail } from '@/lib/email/sendEmail'

/** One row in the `@name` lead picker: picked by id, so names with spaces (or two leads with one name) are fine. */
export type LeadPick = { id: string; name: string; status: string; phone: string | null; email: string | null }

const PICK_LIMIT = 8

/**
 * The creator's leads whose name, company, email or phone contains what they typed, most recently
 * worked on first; the latest ones when nothing is typed. Matching ignores case and keeps Bangla as
 * written. Phones also match on digits alone ("01712" finds "+880 1712-…").
 */
export async function searchLeadsForPicker(userId: string, rawQuery: string): Promise<LeadPick[]> {
  const query = rawQuery.trim().slice(0, 80)
  const digits = query.replace(/\D/g, '')
  const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const })
  const leads = await prismaClient.callIntelLead.findMany({
    where: {
      userId,
      ...(query
        ? {
            OR: [
              { name: contains(query) },
              { company: contains(query) },
              { email: contains(query) },
              { phone: contains(query) },
              ...(digits.length >= 4 && digits !== query ? [{ phone: contains(digits) }] : []),
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: 'desc' },
    take: PICK_LIMIT,
    select: { id: true, name: true, company: true, outboundStatus: true, phone: true, email: true },
  })
  return leads.map((lead) => ({
    id: lead.id,
    name: lead.company || lead.name,
    status: lead.outboundStatus,
    phone: lead.phone?.trim() || null,
    email: isDeliverableEmail(lead.email) ? lead.email : null,
  }))
}
