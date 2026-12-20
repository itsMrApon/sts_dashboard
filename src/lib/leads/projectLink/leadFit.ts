/**
 * Which Sales project to send a lead: each project says which lead sources and business types it
 * is for (Sales → project → Suggest for leads), and the lead page pre-selects the best match.
 * Client-safe: no server imports.
 */

export const LEAD_SOURCE_GROUPS = [
  { key: 'maps', label: 'Google Maps', sources: ['BUSINESS'] },
  { key: 'meeting', label: 'Meetings', sources: ['MEETING'] },
  { key: 'whatsapp', label: 'WhatsApp', sources: ['WHATSAPP'] },
  { key: 'import', label: 'Imported', sources: ['IMPORT'] },
  { key: 'project', label: 'Project buyers', sources: ['PROJECT'] },
  { key: 'manual', label: 'Added by hand', sources: ['MANUAL'] },
] as const

export type LeadSourceKey = (typeof LEAD_SOURCE_GROUPS)[number]['key']

export const LEAD_CATEGORY_MAX = 12
export const LEAD_CATEGORY_CHARS = 40

const SOURCE_KEYS = new Set<string>(LEAD_SOURCE_GROUPS.map((group) => group.key))

export function leadSourceKey(source: string | null | undefined): LeadSourceKey | null {
  const upper = source?.toUpperCase() ?? ''
  return LEAD_SOURCE_GROUPS.find((group) => (group.sources as readonly string[]).includes(upper))?.key ?? null
}

export function leadSourceLabel(key: string): string {
  return LEAD_SOURCE_GROUPS.find((group) => group.key === key)?.label ?? key
}

/** Keeps known source keys only, once each. */
export function cleanLeadSources(values: readonly string[] | null | undefined): LeadSourceKey[] {
  const kept = new Set<LeadSourceKey>()
  for (const value of values ?? []) if (SOURCE_KEYS.has(value)) kept.add(value as LeadSourceKey)
  return [...kept]
}

/** "salon, Clinic , salon" → ["salon", "clinic"]. Bangla is kept as typed. */
export function cleanLeadCategories(values: readonly string[] | string | null | undefined): string[] {
  const list = typeof values === 'string' ? values.split(/[,\n]/) : (values ?? [])
  const kept: string[] = []
  for (const value of list) {
    const category = value.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, LEAD_CATEGORY_CHARS)
    if (category && !kept.includes(category)) kept.push(category)
    if (kept.length >= LEAD_CATEGORY_MAX) break
  }
  return kept
}

export type LeadFitProject = { id: string; leadSources: string[]; leadCategories: string[] }
export type LeadFitLead = { source: string; mapsCategory: string | null; company: string | null; notes?: string | null }

/**
 * How well a project fits a lead: a business type that appears in the lead's Google category or
 * company name counts most, then the source. 0 = the project says nothing that matches.
 */
export function leadFitScore(project: LeadFitProject, lead: LeadFitLead): number {
  let score = 0
  const sourceKey = leadSourceKey(lead.source)
  if (sourceKey && project.leadSources.includes(sourceKey)) score += 2
  const haystack = `${lead.mapsCategory ?? ''} ${lead.company ?? ''}`.toLowerCase()
  if (project.leadCategories.some((category) => category && haystack.includes(category))) score += 3
  return score
}

/** The best-fitting project, or null when no project's Suggest-for-leads setting matches. */
export function suggestProjectId(projects: readonly LeadFitProject[], lead: LeadFitLead): string | null {
  let best: { id: string; score: number } | null = null
  for (const project of projects) {
    const score = leadFitScore(project, lead)
    if (score > 0 && (!best || score > best.score)) best = { id: project.id, score }
  }
  return best?.id ?? null
}
