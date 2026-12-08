import { inngest, JOB_EVENTS } from './client'
import { isActiveJobProvider, jobsAppUrl, recordInngestPing } from '@/lib/jobs/jobProvider'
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
import { listQuestionCreators, runQuestionsForCreator } from '@/lib/questions/collectQuestions'
import { listMemoryCreators, runMemoryForCreator } from '@/lib/brain/memory/learnMemories'
import { cleanupOldRows, expirePaymentRequests, sendMorningSummaries, sendWebinarReminders } from '@/lib/jobs/maintenance'
import { sendDueEmailReplies } from '@/lib/email/inboundEmail'
import { runReviewRequests } from '@/lib/reviews/reviewRequests'
import { claimDueSchedules } from '@/lib/operator/schedules'
import { runSchedule } from '@/lib/operator/scheduleRunner'

/**
 * The same jobs as src/trigger, for Inngest. Schedules are identical (UTC). Each scheduled job
 * first checks that Inngest is the active runner, so trigger.dev and Inngest never both do it.
 * Jobs without steps count as one Inngest execution per run (the free plan allows 50,000 a
 * month); only the daily fan-outs use steps.
 */

const SKIPPED = { skipped: 'trigger.dev is the active job runner' } as const

async function skippedUnlessInngest() {
  return (await isActiveJobProvider('inngest')) ? null : SKIPPED
}

// Per-creator work, started by the daily schedules (one run per creator, so one slow creator
// never holds up the others). The free plan runs 5 steps at once in total.

const leadIntelForCreator = inngest.createFunction(
  { id: 'lead-intel-creator', concurrency: 3, retries: 1, triggers: [{ event: JOB_EVENTS.leadIntelCreator }] },
  async ({ event, logger }) => {
    const { userId } = event.data as { userId: string }
    const summary = await runLeadIntelForCreator(userId)
    if (summary.errors.length > 0) logger.warn('Some lead jobs failed', { userId, errors: summary.errors })
    return summary
  },
)

const mapsBatchForCreator = inngest.createFunction(
  { id: 'maps-batch-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.mapsBatchCreator }] },
  async ({ event, logger }) => {
    const creator = event.data as MapsBatchCreator
    const result = await runMapsBatchForCreator(creator)
    if (result.status === 'done' && !result.scrapeAgent) {
      logger.warn('Scrape agent not configured; websites were not scraped', { userId: creator.userId })
    }
    return result
  },
)

const newLeadResearchForCreator = inngest.createFunction(
  { id: 'new-lead-research-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.newLeadResearchCreator }] },
  async ({ event, step, logger }) => {
    const { userId } = event.data as { userId: string }
    // After the Maps batch has had time to land: research picks up today's new businesses too.
    await step.sleep('after-maps-batch', '30m')
    const summary = await step.run('research', () => researchNewLeadsForCreator(userId))
    if (summary.errors.length > 0) logger.warn('Some new leads were not researched', { userId, errors: summary.errors })
    return summary
  },
)

const questionsForCreator = inngest.createFunction(
  { id: 'questions-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.questionsCreator }] },
  async ({ event, logger }) => {
    const { userId } = event.data as { userId: string }
    const summary = await runQuestionsForCreator(userId)
    if (summary.status === 'done' && summary.errors.length > 0) {
      logger.warn('Some question groups failed', { userId, errors: summary.errors })
    }
    return summary
  },
)

type StepTools = { run: <T>(id: string, fn: () => Promise<T>) => Promise<unknown>; sendEvent: (id: string, events: { name: string; data: object }[]) => Promise<unknown> }

/** One event per creator for the lead jobs and the Maps batch. */
async function startDailyLeadJobs(step: StepTools) {
  const [creators, mapsCreators, researchCreators] = (await step.run('list-creators', () =>
    Promise.all([listLeadIntelCreators(), listMapsBatchCreators(), listNewLeadResearchCreators()]),
  )) as [string[], MapsBatchCreator[], string[]]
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
    const active = await step.run('check-runner', () => isActiveJobProvider('inngest'))
    if (!active) return SKIPPED
    return startDailyLeadJobs(step as unknown as StepTools)
  },
)

/** "Run now" in Integrations → Cron jobs, when Inngest is the active runner. */
const leadIntelRunAll = inngest.createFunction(
  { id: 'lead-intel-run-all', triggers: [{ event: JOB_EVENTS.leadIntelRunAll }] },
  async ({ step }) => startDailyLeadJobs(step as unknown as StepTools),
)

const questionsWeekly = inngest.createFunction(
  { id: 'questions-weekly', triggers: [{ cron: '0 2 * * 1' }] },
  async ({ step }) => {
    const active = await step.run('check-runner', () => isActiveJobProvider('inngest'))
    if (!active) return SKIPPED
    const creators = await step.run('list-creators', () => listQuestionCreators())
    if (creators.length > 0) {
      await step.sendEvent('start-questions', creators.map((userId) => ({ name: JOB_EVENTS.questionsCreator, data: { userId } })))
    }
    return { creators: creators.length }
  },
)

const memoryForCreator = inngest.createFunction(
  { id: 'memory-creator', concurrency: 2, retries: 1, triggers: [{ event: JOB_EVENTS.memoryCreator }] },
  async ({ event }) => runMemoryForCreator((event.data as { userId: string }).userId, { website: true }),
)

const memoryDaily = inngest.createFunction(
  { id: 'memory-daily', triggers: [{ cron: '30 2 * * *' }] },
  async ({ step }) => {
    const active = await step.run('check-runner', () => isActiveJobProvider('inngest'))
    if (!active) return SKIPPED
    const creators = await step.run('list-creators', () => listMemoryCreators())
    if (creators.length > 0) {
      await step.sendEvent('start-memory', creators.map((userId) => ({ name: JOB_EVENTS.memoryCreator, data: { userId } })))
    }
    return { creators: creators.length }
  },
)

/** One scheduled /ai job: the creator's own Gemini key, so a slow one never holds up the rest. */
const aiScheduleRun = inngest.createFunction(
  { id: 'ai-schedule-run', concurrency: 3, retries: 0, triggers: [{ event: JOB_EVENTS.aiScheduleRun }] },
  async ({ event }) => runSchedule((event.data as { scheduleId: string }).scheduleId),
)

/** Every 15 minutes: start the /ai jobs that are due (each is moved to its next time as it is claimed). */
const aiSchedulesDue = inngest.createFunction(
  { id: 'ai-schedules-due', triggers: [{ cron: '*/15 * * * *' }] },
  async ({ step }) => {
    const active = await step.run('check-runner', () => isActiveJobProvider('inngest'))
    if (!active) return SKIPPED
    const ids = await step.run('claim-due', () => claimDueSchedules())
    if (ids.length > 0) {
      await step.sendEvent('start-jobs', ids.map((scheduleId) => ({ name: JOB_EVENTS.aiScheduleRun, data: { scheduleId } })))
    }
    return { started: ids.length }
  },
)

// Maintenance: no steps, one execution per run.

const webinarReminders = inngest.createFunction(
  { id: 'webinar-reminders', retries: 1, triggers: [{ cron: '*/15 * * * *' }] },
  async () => (await skippedUnlessInngest()) ?? { ...(await sendWebinarReminders(jobsAppUrl())), ...(await sendDueEmailReplies()) },
)

/** Lead → Automation → Follow-up, every 30 minutes, all creators in one run (no steps). */
const leadFollowUps = inngest.createFunction(
  { id: 'lead-follow-ups', retries: 1, triggers: [{ cron: '*/30 * * * *' }] },
  async ({ logger }) => {
    const skipped = await skippedUnlessInngest()
    if (skipped) return skipped
    const totals = await runFollowUpsForAll()
    if (totals.errors.length > 0) logger.warn('Some follow-ups failed', { errors: totals.errors })
    return totals
  },
)

const morningSummary = inngest.createFunction(
  { id: 'morning-summary', retries: 1, triggers: [{ cron: '30 1 * * *' }] },
  async () => (await skippedUnlessInngest()) ?? sendMorningSummaries(jobsAppUrl()),
)

const reviewRequestsDaily = inngest.createFunction(
  { id: 'review-requests-daily', retries: 1, triggers: [{ cron: '0 15 * * *' }] },
  async ({ logger }) => {
    const skipped = await skippedUnlessInngest()
    if (skipped) return skipped
    const summary = await runReviewRequests(jobsAppUrl())
    if (summary.errors.length > 0) logger.warn('Some review requests failed', { errors: summary.errors })
    return summary
  },
)

const dailyCleanup = inngest.createFunction(
  { id: 'daily-cleanup', retries: 1, triggers: [{ cron: '0 3 * * *' }] },
  async () => (await skippedUnlessInngest()) ?? { ...(await expirePaymentRequests()), ...(await cleanupOldRows()) },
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
