import { logger, schedules, task } from '@trigger.dev/sdk'
import {
  listLeadIntelCreators,
  listMapsBatchCreators,
  listNewLeadResearchCreators,
  researchNewLeadsForCreator,
  runLeadIntelForCreator,
  runMapsBatchForCreator,
  type MapsBatchCreator,
} from '@/lib/leads/leadIntelJobs'
import { runFollowUpsForAll } from '@/lib/leads/automation/followUps'
import { skippedUnlessTrigger } from './activeProvider'

/**
 * Replaces the old /api/cron/lead-intel route. Once a day the scheduler starts one run per
 * creator, so a slow or failing creator never holds up the others, and every run shows in the
 * trigger.dev dashboard with its own logs and retries.
 */

/** Calendar briefs, Fathom catch-up, scoring and research for one creator. */
export const leadIntelForCreator = task({
  id: 'lead-intel-creator',
  queue: { concurrencyLimit: 5 },
  run: async (payload: { userId: string }) => {
    const summary = await runLeadIntelForCreator(payload.userId)
    if (summary.errors.length > 0) logger.warn('Some lead jobs failed', { userId: payload.userId, errors: summary.errors })
    return summary
  },
})

/** Ten new Google Maps businesses for one creator. Serper and the scrape agent are slow, so few at once. */
export const mapsBatchForCreator = task({
  id: 'maps-batch-creator',
  queue: { concurrencyLimit: 2 },
  run: async (payload: MapsBatchCreator) => {
    const result = await runMapsBatchForCreator(payload)
    if (result.status === 'done' && !result.scrapeAgent) {
      logger.warn('Scrape agent not configured; websites were not scraped', { userId: payload.userId })
    }
    return result
  },
})

/** Lead → Automation → Research: new Maps and import leads looked up and scored, so good ones reach To review. */
export const newLeadResearchForCreator = task({
  id: 'new-lead-research-creator',
  queue: { concurrencyLimit: 2 },
  run: async (payload: { userId: string }) => {
    const summary = await researchNewLeadsForCreator(payload.userId)
    if (summary.errors.length > 0) logger.warn('Some new leads were not researched', { userId: payload.userId, errors: summary.errors })
    return summary
  },
})

/** Starts one run per creator for the lead jobs and the Maps batch. */
async function startDailyLeadJobs() {
  const [creators, mapsCreators, researchCreators] = await Promise.all([
    listLeadIntelCreators(),
    listMapsBatchCreators(),
    listNewLeadResearchCreators(),
  ])
  if (creators.length > 0) {
    await leadIntelForCreator.batchTrigger(creators.map((userId) => ({ payload: { userId } })))
  }
  if (mapsCreators.length > 0) {
    await mapsBatchForCreator.batchTrigger(mapsCreators.map((creator) => ({ payload: creator })))
  }
  if (researchCreators.length > 0) {
    // After the Maps batch has had time to land: research picks up today's new businesses too.
    await newLeadResearchForCreator.batchTrigger(researchCreators.map((userId) => ({ payload: { userId }, options: { delay: '30m' } })))
  }
  logger.info('Started daily lead jobs', { creators: creators.length, mapsBatches: mapsCreators.length, research: researchCreators.length })
  return { creators: creators.length, mapsBatches: mapsCreators.length, research: researchCreators.length }
}

/** Every day at 01:00 UTC, the same time the cron route ran. */
export const leadIntelDaily = schedules.task({
  id: 'lead-intel-daily',
  cron: '0 1 * * *',
  run: async () => (await skippedUnlessTrigger()) ?? startDailyLeadJobs(),
})

/** The same jobs on demand: "Run lead jobs now" in /integrations/cron-jobs (sent only when trigger.dev is active). */
export const leadIntelRunAll = task({
  id: 'lead-intel-run-all',
  run: startDailyLeadJobs,
})

/**
 * Lead → Automation → Follow-up, every 30 minutes: notices replies, follows up when there is none
 * (Mautic campaign or back to Ready), reads opens and clicks, and stops campaigns. Quick API calls
 * only, so one run loops every creator.
 */
export const leadFollowUps = schedules.task({
  id: 'lead-follow-ups',
  cron: '*/30 * * * *',
  run: async () => {
    const skipped = await skippedUnlessTrigger()
    if (skipped) return skipped
    const totals = await runFollowUpsForAll()
    if (totals.errors.length > 0) logger.warn('Some follow-ups failed', { errors: totals.errors })
    return totals
  },
})
