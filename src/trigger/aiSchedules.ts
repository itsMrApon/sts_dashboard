import { logger, schedules, task } from '@trigger.dev/sdk'
import { claimDueSchedules } from '@/lib/operator/schedules'
import { runSchedule } from '@/lib/operator/scheduleRunner'
import { skippedUnlessTrigger } from './activeProvider'

/** One scheduled /ai job, on the creator's own Gemini key. No retry: a second run would post twice. */
export const aiScheduleRun = task({
  id: 'ai-schedule-run',
  queue: { concurrencyLimit: 3 },
  retry: { maxAttempts: 1 },
  maxDuration: 180,
  run: async (payload: { scheduleId: string }) => {
    const result = await runSchedule(payload.scheduleId)
    if (!result.ok) logger.warn('Scheduled /ai job did not finish', { scheduleId: payload.scheduleId, error: result.error })
    return result
  },
})

/** Every 15 minutes: start the /ai jobs that are due (each is moved to its next time as it is claimed). */
export const aiSchedulesDue = schedules.task({
  id: 'ai-schedules-due',
  cron: '*/15 * * * *',
  run: async () => {
    const skipped = await skippedUnlessTrigger()
    if (skipped) return skipped
    const ids = await claimDueSchedules()
    if (ids.length > 0) await aiScheduleRun.batchTrigger(ids.map((scheduleId) => ({ payload: { scheduleId } })))
    return { started: ids.length }
  },
})
