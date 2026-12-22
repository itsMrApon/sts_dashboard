import { inngest, JOB_EVENTS } from './client'
import { jobsAppUrl, recordInngestPing } from '@/lib/jobs/inngestStatus'
import { listLeadIntelCreators, listNewLeadResearchCreators, researchNewLeadsForCreator, runLeadIntelForCreator } from '@/lib/leads/leadIntelJobs'
import { listDefaultSearchCreators, runDefaultSearchForCreator, type DefaultSearchCreator } from '@/lib/leads/defaultSearch'
import { runFollowUpsForAll } from '@/lib/leads/automation/followUps'
import { listQuestionCreators, runQuestionsForCreator } from '@/lib/questions/collectQuestions'
import { listMemoryCreators, runMemoryForCreator } from '@/lib/brain/memory/learnMemories'
import { cleanupOldRows, expirePaymentRequests, sendMorningSummaries, sendWebinarReminders } from '@/lib/jobs/maintenance'
import { sendDueEmailReplies } from '@/lib/email/inboundEmail'
import { runReviewRequests } from '@/lib/reviews/reviewRequests'
import { claimDueSchedules } from '@/lib/operator/schedules'
import { runSchedule } from '@/lib/operator/scheduleRunner'
import { HOME_REGION } from '@/lib/db/regionClients'
import { runInRegion } from '@/lib/db/regionContext'
import { inEveryRegion, inRegionOfUser, listFromEveryRegion } from '@/lib/db/regionJobs'
import { readRegion } from '@/lib/region/regions'

/**
 * Every scheduled background job (times in UTC), run by the sts-jobs-worker container.
 * Jobs without steps count as one Inngest execution per run (the free plan allows 50,000 a
 * month); only the daily fan-outs use steps.
 *
 * Each region has its own database: a per-creator job runs in the creator's (inRegionOfUser), the
 * rest run once in each (inEveryRegion). A job that queries outside these would only see the US.
 */

// Per-creator work, started by the daily schedules (one run per creator, so one slow creator
// never holds up the others). The free plan runs 5 steps at once in total.

const leadIntelForCreator = inngest.createFunction(
  { id: 'lead-intel-creator', concurrency: 3, retries: 1, triggers: [{ event: JOB_EVENTS.leadIntelCreator }] },
  async ({ event, logger }) => {
    const { userId } = event.data as { userId: string }
    const summary = await inRegionOfUser(userId, () => runLeadIntelForCreator(userId))
    if (summary.errors.length > 0) logger.warn('Some lead jobs failed', { userId, errors: summary.errors })
    return summary
  },
)

const mapsBatchForCreator = inngest.createFunction(
  { id: 'maps-batch-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.mapsBatchCreator }] },
  async ({ event, logger }) => {
    const creator = event.data as DefaultSearchCreator
    const result = await inRegionOfUser(creator.userId, () => runDefaultSearchForCreator(creator))
    if (result.status === 'done' && !result.scrapeAgent) {
      logger.warn('Scrape agent not configured; websites were not scraped', { userId: creator.userId })
    }
    if (result.status === 'done' && result.errors.length > 0) logger.warn('Default search had errors', { userId: creator.userId, errors: result.errors })
    return result
  },
)

const newLeadResearchForCreator = inngest.createFunction(
  { id: 'new-lead-research-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.newLeadResearchCreator }] },
  async ({ event, step, logger }) => {
    const { userId } = event.data as { userId: string }
    // After the Maps batch has had time to land: research picks up today's new businesses too.
    await step.sleep('after-maps-batch', '30m')
    const summary = await step.run('research', () => inRegionOfUser(userId, () => researchNewLeadsForCreator(userId)))
    if (summary.errors.length > 0) logger.warn('Some new leads were not researched', { userId, errors: summary.errors })
    return summary
  },
)

const questionsForCreator = inngest.createFunction(
  { id: 'questions-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.questionsCreator }] },
  async ({ event, logger }) => {
    const { userId } = event.data as { userId: string }
    const summary = await inRegionOfUser(userId, () => runQuestionsForCreator(userId))
    if (summary.status === 'done' && summary.errors.length > 0) {
      logger.warn('Some question groups failed', { userId, errors: summary.errors })
    }
    return summary
  },
)

type StepTools = { run: <T>(id: string, fn: () => Promise<T>) => Promise<unknown>; sendEvent: (id: string, events: { name: string; data: object }[]) => Promise<unknown> }

/** The creators a job is for, from every region's database. */
const listCreators = async <T,>(list: () => Promise<T[]>): Promise<T[]> => (await listFromEveryRegion(list)).map(({ item }) => item)

/** One event per creator for the lead jobs and the Default search (Maps and n8n). */
async function startDailyLeadJobs(step: StepTools) {
  const [creators, mapsCreators, researchCreators] = (await step.run('list-creators', () =>
    Promise.all([listCreators(listLeadIntelCreators), listCreators(listDefaultSearchCreators), listCreators(listNewLeadResearchCreators)]),
  )) as [string[], DefaultSearchCreator[], string[]]
  if (creators.length > 0) {
    await step.sendEvent('start-lead-intel', creators.map((userId) => ({ name: JOB_EVENTS.leadIntelCreator, data: { userId } })))
  }
  if (mapsCreators.length > 0) {
    await step.sendEvent('start-maps-batches', mapsCreators.map((creator) => ({ name: JOB_EVENTS.mapsBatchCreator, data: creator })))
  }
  if (researchCreators.length > 0) {
    await step.sendEvent('start-new-lead-research', researchCreators.map((userId) => ({ name: JOB_EVENTS.newLeadResearchCreator, data: { userId } })))
  }
  return { creators: creators.length, mapsBatches: mapsCreators.length, research: researchCreators.length }
}

const leadIntelDaily = inngest.createFunction(
  { id: 'lead-intel-daily', triggers: [{ cron: '0 1 * * *' }] },
  async ({ step }) => {
    return startDailyLeadJobs(step as unknown as StepTools)
  },
)

/** "Run lead jobs now" in Integrations → Cron jobs. */
const leadIntelRunAll = inngest.createFunction(
  { id: 'lead-intel-run-all', triggers: [{ event: JOB_EVENTS.leadIntelRunAll }] },
  async ({ step }) => startDailyLeadJobs(step as unknown as StepTools),
)

const questionsWeekly = inngest.createFunction(
  { id: 'questions-weekly', triggers: [{ cron: '0 2 * * 1' }] },
  async ({ step }) => {
    const creators = await step.run('list-creators', () => listCreators(listQuestionCreators))
    if (creators.length > 0) {
      await step.sendEvent('start-questions', creators.map((userId) => ({ name: JOB_EVENTS.questionsCreator, data: { userId } })))
    }
    return { creators: creators.length }
  },
)

const memoryForCreator = inngest.createFunction(
  { id: 'memory-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.memoryCreator }] },
  async ({ event }) => {
    const { userId } = event.data as { userId: string }
    return inRegionOfUser(userId, () => runMemoryForCreator(userId, { website: true }))
  },
)

const memoryDaily = inngest.createFunction(
  { id: 'memory-daily', triggers: [{ cron: '30 2 * * *' }] },
  async ({ step }) => {
    const creators = await step.run('list-creators', () => listCreators(listMemoryCreators))
    if (creators.length > 0) {
      await step.sendEvent('start-memory', creators.map((userId) => ({ name: JOB_EVENTS.memoryCreator, data: { userId } })))
    }
    return { creators: creators.length }
  },
)

/** One scheduled /ai job: the creator's own Gemini key, so a slow one never holds up the rest. */
const aiScheduleRun = inngest.createFunction(
  { id: 'ai-schedule-run', concurrency: 3, retries: 0, triggers: [{ event: JOB_EVENTS.aiScheduleRun }] },
  async ({ event }) => {
    const { scheduleId, region } = event.data as { scheduleId: string; region?: string }
    return runInRegion(readRegion(region) ?? HOME_REGION, () => runSchedule(scheduleId))
  },
)

/** Every 15 minutes: start the /ai jobs that are due (each is moved to its next time as it is claimed). */
const aiSchedulesDue = inngest.createFunction(
  { id: 'ai-schedules-due', triggers: [{ cron: '*/15 * * * *' }] },
  async ({ step }) => {
    const due = await step.run('claim-due', () => listFromEveryRegion(() => claimDueSchedules()))
    if (due.length > 0) {
      await step.sendEvent('start-jobs', due.map(({ item: scheduleId, region }) => ({ name: JOB_EVENTS.aiScheduleRun, data: { scheduleId, region } })))
    }
    return { started: due.length }
  },
)

// Maintenance: no steps, one execution per run.

const webinarReminders = inngest.createFunction(
  { id: 'webinar-reminders', retries: 1, triggers: [{ cron: '*/15 * * * *' }] },
  async () => inEveryRegion(async () => ({ ...(await sendWebinarReminders(jobsAppUrl())), ...(await sendDueEmailReplies()) })),
)

/** Lead → Automation → Follow-up, every 30 minutes, all creators in one run (no steps). */
const leadFollowUps = inngest.createFunction(
  { id: 'lead-follow-ups', retries: 1, triggers: [{ cron: '*/30 * * * *' }] },
  async ({ logger }) => {
    const totals = await inEveryRegion(() => runFollowUpsForAll())
    for (const [region, { errors }] of Object.entries(totals)) if (errors.length > 0) logger.warn('Some follow-ups failed', { region, errors })
    return totals
  },
)

const morningSummary = inngest.createFunction(
  { id: 'morning-summary', retries: 1, triggers: [{ cron: '30 1 * * *' }] },
  async () => inEveryRegion(() => sendMorningSummaries(jobsAppUrl())),
)

const reviewRequestsDaily = inngest.createFunction(
  { id: 'review-requests-daily', retries: 1, triggers: [{ cron: '0 15 * * *' }] },
  async ({ logger }) => {
    const summary = await inEveryRegion(() => runReviewRequests(jobsAppUrl()))
    for (const [region, { errors }] of Object.entries(summary)) if (errors.length > 0) logger.warn('Some review requests failed', { region, errors })
    return summary
  },
)

const dailyCleanup = inngest.createFunction(
  { id: 'daily-cleanup', retries: 1, triggers: [{ cron: '0 3 * * *' }] },
  async () => inEveryRegion(async () => ({ ...(await expirePaymentRequests()), ...(await cleanupOldRows()) })),
)

/** "Test worker" in Integrations: proves the worker is connected and can reach the database. */
const jobsPing = inngest.createFunction(
  { id: 'jobs-ping', retries: 0, triggers: [{ event: JOB_EVENTS.ping }] },
  async () => ({ answeredAt: await recordInngestPing() }),
)

export const jobFunctions = [
  leadIntelForCreator,
  mapsBatchForCreator,
  newLeadResearchForCreator,
  questionsForCreator,
  leadIntelDaily,
  leadIntelRunAll,
  questionsWeekly,
  memoryForCreator,
  memoryDaily,
  aiScheduleRun,
  aiSchedulesDue,
  webinarReminders,
  leadFollowUps,
  morningSummary,
  reviewRequestsDaily,
  dailyCleanup,
  jobsPing,
]
