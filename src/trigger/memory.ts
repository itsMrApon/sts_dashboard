import { logger, schedules, task } from '@trigger.dev/sdk'
import { listMemoryCreators, runMemoryForCreator } from '@/lib/brain/memory/learnMemories'
import { skippedUnlessTrigger } from './activeProvider'

/** Reads one creator's new chats, calls and meetings and suggests Brain → Memory notes. Their own Gemini key. */
export const memoryForCreator = task({
  id: 'memory-creator',
  queue: { concurrencyLimit: 3 },
  retry: { maxAttempts: 2 },
  run: async (payload: { userId: string }) => {
    const summary = await runMemoryForCreator(payload.userId, { website: true })
    logger.info('Memory run', { userId: payload.userId, summary })
    return summary
  },
})

/** Every day at 02:30 UTC: one run per creator with anything to read. */
export const memoryDaily = schedules.task({
  id: 'memory-daily',
  cron: '30 2 * * *',
  run: async () => {
    const skipped = await skippedUnlessTrigger()
    if (skipped) return skipped
    const creators = await listMemoryCreators()
    if (creators.length > 0) {
      await memoryForCreator.batchTrigger(creators.map((userId) => ({ payload: { userId } })))
    }
    logger.info('Started daily memory runs', { creators: creators.length })
    return { creators: creators.length }
  },
})
