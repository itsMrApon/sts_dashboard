import { DEFAULT_SORT_SETTINGS, sanitizeSortSettings, type SortSettings } from '@/lib/leads/approach'

/**
 * Lead → Automation rules: what runs by itself between finding a lead and hearing back. Stored on
 * CallIntelSettings.automationRules; plain data, read by the page, the calendar and the jobs.
 * The Maps area and business type stay in businessLocation / businessNiche (set in Lead → Import).
 */

export type AutomationRules = {
  /**
   * The Default search (Lead → Import), every morning: Google Maps, and an n8n workflow when one
   * is picked. A batch fills up `perDay` at a time to `batchSize` leads, then waits until every
   * lead in it has been checked before the next batch starts.
   */
  find: { on: boolean; perDay: number; batchSize: number; n8nScriptId: string | null }
  /** Research new Maps and import leads, then score them against the business (fit %). */
  research: { on: boolean; perDay: number }
  /** Leads with at least this fit go to To review. */
  shortlist: { minFit: number }
  /** Sort on Lead → Calendar. */
  sort: SortSettings
  /**
   * No reply some days after an approach: add them to a Mautic campaign (when connected, they
   * have an email and the campaign is picked), otherwise send them back to Ready to approach.
   */
  followUp: { on: boolean; afterDays: number; maxRounds: number; mauticCampaignId: number | null }
}

export const FIND_PER_DAY = { min: 5, max: 20 }
export const FIND_BATCH_SIZE = { min: 20, max: 500 }
export const N8N_SCRIPT_ID = /^(wf|tool):.{1,200}$/
export const RESEARCH_PER_DAY = { min: 0, max: 40 }

export const DEFAULT_AUTOMATION_RULES: AutomationRules = {
  find: { on: true, perDay: 10, batchSize: 100, n8nScriptId: null },
  research: { on: true, perDay: 15 },
  shortlist: { minFit: 70 },
  sort: DEFAULT_SORT_SETTINGS,
  followUp: { on: true, afterDays: 3, maxRounds: 2, mauticCampaignId: null },
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function int(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Anything (saved JSON, a form) as valid rules; missing parts get the defaults. */
export function sanitizeAutomationRules(raw: unknown): AutomationRules {
  const value = obj(raw)
  const find = obj(value.find)
  const research = obj(value.research)
  const shortlist = obj(value.shortlist)
  const followUp = obj(value.followUp)
  const defaults = DEFAULT_AUTOMATION_RULES
  const campaign = followUp.mauticCampaignId
  return {
    find: {
      on: bool(find.on, defaults.find.on),
      perDay: int(find.perDay, FIND_PER_DAY.min, FIND_PER_DAY.max, defaults.find.perDay),
      batchSize: int(find.batchSize, FIND_BATCH_SIZE.min, FIND_BATCH_SIZE.max, defaults.find.batchSize),
      n8nScriptId: typeof find.n8nScriptId === 'string' && N8N_SCRIPT_ID.test(find.n8nScriptId) ? find.n8nScriptId : null,
    },
    research: {
      on: bool(research.on, defaults.research.on),
      perDay: int(research.perDay, RESEARCH_PER_DAY.min, RESEARCH_PER_DAY.max, defaults.research.perDay),
    },
    shortlist: { minFit: int(shortlist.minFit, 0, 100, defaults.shortlist.minFit) },
    sort: value.sort === undefined ? defaults.sort : sanitizeSortSettings(value.sort),
    followUp: {
      on: bool(followUp.on, defaults.followUp.on),
      afterDays: int(followUp.afterDays, 1, 30, defaults.followUp.afterDays),
      maxRounds: int(followUp.maxRounds, 0, 5, defaults.followUp.maxRounds),
      mauticCampaignId: typeof campaign === 'number' && Number.isInteger(campaign) && campaign > 0 ? campaign : null,
    },
  }
}
