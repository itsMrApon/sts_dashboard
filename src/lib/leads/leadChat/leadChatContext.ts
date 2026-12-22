import 'server-only'
import { formatMinor } from '@/lib/money/currency'
import { prismaClient } from '@/lib/prismaClient'
import { isDeliverableEmail } from '@/lib/email/sendEmail'
import { askedContextLines, isAskedPeriod } from '@/lib/leads/asked'
import { readAskedCalcs } from '@/lib/leads/callGuide/guide'
import { loadLeadHistory } from '@/lib/leads/leadHistory'
import { isScanErrorFlag } from './scanFlags'
import type { WebResearchDossier, WebsiteEnrichmentSnapshot } from '@/lib/leads/webResearch'

/**
 * Everything the lead page used to show about one lead, as text for the lead's AI chat in
 * Messages: who they are, About / Good signs / Watch out (website scan + web research), fit with
 * the business, their number from the call guide, notes, their history (chats, projects, kept
 * notes) and their recorded calls. Read live each turn, so the chat always answers from the latest.
 */

const LINE_MAX = 300
const LIST_MAX = 8
const SUMMARY_MAX = 700

type Fit = { overallScore?: number; grade?: string; covered?: string[]; missed?: string[] }

const clean = (lines: Array<string | null | undefined>) => {
  const seen = new Set<string>()
  return lines
    .map((line) => line?.replace(/\s+/g, ' ').trim().slice(0, LINE_MAX))
    .filter((line): line is string => {
      if (!line || seen.has(line.toLowerCase())) return false
      seen.add(line.toLowerCase())
      return true
    })
    .slice(0, LIST_MAX)
}
const list = (title: string, lines: string[]) => (lines.length ? `${title}:\n${lines.map((line) => `- ${line}`).join('\n')}` : null)
const day = (value: Date | string | null | undefined) =>
  value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null

export type LeadChatContext = { name: string; text: string }

export async function leadChatContext(userId: string, leadId: string): Promise<LeadChatContext | null> {
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId },
    select: {
      name: true,
      company: true,
      position: true,
      email: true,
      phone: true,
      website: true,
      address: true,
      source: true,
      mapsCategory: true,
      mapsRating: true,
      mapsReviewCount: true,
      outboundStatus: true,
      outcome: true,
      notes: true,
      webResearchJson: true,
      approvedAt: true,
      approachAt: true,
      approachedAt: true,
      approachChannel: true,
      askedProblem: true,
      askedCost: true,
      askedCurrency: true,
      askedPeriod: true,
      askedCalc: true,
    },
  })
  if (!lead) return null

  const [meetings, history] = await Promise.all([
    prismaClient.callIntelMeeting.findMany({
      where: { leadId, userId },
      orderBy: { recordedAt: 'desc' },
      take: 6,
      select: { id: true, recordedAt: true, summary: true, duration: true },
    }),
    loadLeadHistory(userId, leadId).catch(() => null),
  ])

  const research = (lead.webResearchJson ?? null) as (WebResearchDossier & { playbookScore?: Fit }) | null
  const scan = (research?.websiteEnrichment ?? null) as WebsiteEnrichmentSnapshot | null
  const fit = research?.playbookScore ?? null
  const about = scan?.companySummary?.trim() || research?.highlights?.find((line) => line.trim().length > 40)?.trim() || null
  const name = lead.company || lead.name

  const text = [
    `Lead: ${name}${lead.company && lead.name !== lead.company ? ` (contact: ${lead.name})` : ''}${lead.position ? `, ${lead.position}` : ''}`,
    lead.mapsCategory ? `Business type: ${lead.mapsCategory}` : null,
    lead.phone ? `Phone: ${lead.phone}` : 'Phone: not known yet',
    isDeliverableEmail(lead.email) ? `Email: ${lead.email}` : 'Email: not known yet',
    lead.website ? `Website: ${lead.website}` : null,
    lead.address ? `Address: ${lead.address}` : null,
    lead.mapsRating != null ? `Google rating: ${lead.mapsRating}${lead.mapsReviewCount != null ? ` from ${lead.mapsReviewCount} reviews` : ''}` : null,
    `Where the lead came from: ${lead.source}`,
    `Status: ${lead.outboundStatus}${lead.outcome ? ` (${lead.outcome})` : ''}${lead.approvedAt ? `, approved ${day(lead.approvedAt)}` : ', not approved yet'}`,
    lead.approachAt ? `Booked to approach: ${new Date(lead.approachAt).toISOString()}${lead.approachChannel ? ` by ${lead.approachChannel}` : ''}` : null,
    lead.approachedAt ? `Approached: ${day(lead.approachedAt)}` : null,
    '',
    about ? `About: ${about.slice(0, 800)}` : 'About: nothing found yet (no research or website scan).',
    list('Services', clean(scan?.services ?? [])),
    list('Good signs', clean([...(scan?.highlights ?? []), ...(research?.highlights ?? [])].filter((line) => line !== about))),
    list('Watch out', clean([...(scan?.flags ?? []), ...(research?.flags ?? [])].filter((line) => !isScanErrorFlag(line)))),
    list('Other contacts found on their website', clean([...(scan?.contactPhones ?? []), ...(scan?.contactEmails ?? []), ...(scan?.socialLinks ?? [])])),
    scan?.scrapedAt ? `Website scanned: ${day(scan.scrapedAt)}` : lead.website ? 'Website: not scanned yet' : null,
    research?.generatedAt ? `Web research: ${day(research.generatedAt)}` : 'Web research: not done yet',
    '',
    fit?.overallScore != null
      ? [
          `Fit with the business: ${fit.overallScore}/100${fit.grade ? ` (${fit.grade})` : ''}`,
          list('Fits because', clean(fit.covered ?? [])),
          list('Does not fit yet', clean(fit.missed ?? [])),
        ]
          .filter(Boolean)
          .join('\n')
      : 'Fit with the business: not scored yet',
    '',
    ...askedContextLines({
      problem: lead.askedProblem,
      cost: lead.askedCost,
      currency: lead.askedCurrency,
      period: isAskedPeriod(lead.askedPeriod) ? lead.askedPeriod : null,
      from: null,
      at: null,
      calcs: readAskedCalcs(lead.askedCalc),
    }),
    lead.notes ? `Your notes on them:\n${lead.notes.slice(-2500)}` : 'Your notes on them: none yet',
    '',
    history
      ? [
          list(
            'Their chats',
            history.chats.map((chat) => `${chat.label}: ${chat.count} messages, last ${day(chat.at) ?? 'unknown'} from ${chat.lastFrom}: “${chat.preview}”`),
          ),
          list(
            'Projects they joined',
            history.projects.map(
              (project) =>
                `${project.title}${project.stage ? ` (${project.stage})` : ''}${project.order ? `, order ${project.order.status} ${formatMinor(project.order.paidCents, project.order.currency)} of ${formatMinor(project.order.totalCents, project.order.currency)}` : ''}`,
            ),
          ),
          list('What the business remembers about them', history.memories.map((memory) => `${memory.title}: ${memory.text}`)),
        ]
          .filter(Boolean)
          .join('\n') || 'Their history: no chats, projects or notes yet.'
      : null,
    '',
    meetings.length
      ? `Recorded calls (Fathom), newest first. Use ask_about_call with the id for details:\n${meetings
          .map(
            (meeting) =>
              `- id ${meeting.id}, ${day(meeting.recordedAt)}${meeting.duration ? `, ${Math.round(meeting.duration / 60)} min` : ''}: ${meeting.summary ? meeting.summary.replace(/\s+/g, ' ').slice(0, SUMMARY_MAX) : 'no summary'}`,
          )
          .join('\n')}`
      : 'Recorded calls (Fathom): none.',
  ]
    .filter((line) => line !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')

  return { name, text }
}
