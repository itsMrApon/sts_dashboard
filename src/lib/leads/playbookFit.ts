import 'server-only'
import { Prisma } from '@prisma/client'
import { loadBusinessPlaybook, NO_PLAYBOOK_ERROR } from '@/lib/leads/businessPlaybook'
import { resolveUserGeminiApiKey } from '@/lib/leads/resolveUserLlmKey'
import { scoreScrapeVsAgent } from '@/lib/leads/scoreSummaryVsAgent'
import { buildMeetingScoreDetail } from '@/lib/leads/scoreTypes'
import { prismaClient } from '@/lib/prismaClient'

/**
 * Playbook fit: what is known about the lead (website scan, else web research) scored against the
 * business's playbook, saved as webResearchJson.playbookScore. Used by the lead page and by the
 * daily job (Lead → Automation → Research). No Next.js imports.
 */
export async function scoreLeadFit(userId: string, leadId: string): Promise<{ ok: true; score: number | null } | { ok: false; error: string }> {
  const user = { id: userId }
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId: user.id },
    select: {
      id: true,
      webResearchJson: true,
      website: true,
    },
  })
  if (!lead) return { ok: false, error: 'Lead not found' }

  const playbook = await loadBusinessPlaybook(user.id)
  if (!playbook) return { ok: false, error: NO_PLAYBOOK_ERROR }

  const research = (lead.webResearchJson || {}) as Record<string, unknown>
  const enrichment = research.websiteEnrichment as
    | Record<string, unknown>
    | undefined
  const scrapeParts = [
    enrichment?.companySummary,
    Array.isArray(enrichment?.services)
      ? `Services: ${(enrichment.services as string[]).join(', ')}`
      : null,
    Array.isArray(enrichment?.highlights)
      ? `Highlights: ${(enrichment.highlights as string[]).join('; ')}`
      : null,
    Array.isArray(enrichment?.flags)
      ? `Flags: ${(enrichment.flags as string[]).join('; ')}`
      : null,
    lead.website ? `Website: ${lead.website}` : null,
  ]
    .filter(Boolean)
    .join('\n')
  // No website: judge the fit from what web research found instead.
  const webParts = !lead.website
    ? [
        Array.isArray(research.highlights) ? `Found on the web: ${(research.highlights as string[]).join('; ')}` : null,
        Array.isArray(research.flags) ? `Concerns: ${(research.flags as string[]).join('; ')}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    : ''

  const evidence = [scrapeParts, webParts].filter((part) => part.trim()).join('\n')
  if (!evidence.trim()) {
    return { ok: false, error: lead.website ? 'Their website has not been read yet.' : 'Nothing is known about them yet.' }
  }

  try {
    const apiKey = await resolveUserGeminiApiKey(user.id)
    if (!apiKey) {
      return {
        ok: false,
        error:
          'Gemini API key missing. Add it in Config Agent (/ai-agents/config).',
      }
    }

    const raw = await scoreScrapeVsAgent({
      scrapeText: evidence,
      systemPrompt: playbook.text,
      apiKey,
      accountUserId: user.id,
    })

    const detail = buildMeetingScoreDetail({
      id: `playbook-${lead.id}`,
      agentId: playbook.agentId,
      agentName: playbook.name,
      scoredAt: new Date(),
      covered: raw.covered,
      missed: raw.missed,
      issues: raw.issues,
      nextSteps: raw.nextSteps,
      rawJson: {
        ...raw.raw,
        source: 'scrape_vs_prompt',
      },
    })

    await prismaClient.callIntelLead.update({
      where: { id: lead.id },
      data: {
        webResearchJson: {
          ...research,
          playbookScore: detail,
        } as Prisma.InputJsonValue,
      },
    })

    return { ok: true, score: typeof detail.overallScore === 'number' ? detail.overallScore : null }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Playbook score failed',
    }
  }
}
