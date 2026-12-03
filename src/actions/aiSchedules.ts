'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { runSchedule } from '@/lib/operator/scheduleRunner'
import { ScheduleInputError, deleteSchedule, listSchedules, setScheduleEnabled, type ScheduleView } from '@/lib/operator/schedules'

/** Scheduled /ai jobs in Notifications (the STS button): Run now, Pause / Resume, Stop. */

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const GONE = 'That scheduled job is gone.'

async function currentUserId() {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

const failure = (error: unknown) => (error instanceof ScheduleInputError ? error.message : 'Something went wrong. Try again.')

export async function setScheduleEnabledAction(input: { id: string; enabled: boolean }): Promise<Result<ScheduleView>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.id !== 'string' || !UUID.test(input.id) || typeof input.enabled !== 'boolean') return { ok: false, error: GONE }
  try {
    return { ok: true, data: await setScheduleEnabled(userId, input.id, input.enabled) }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}

export async function deleteScheduleAction(input: { id: string }): Promise<Result<null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.id !== 'string' || !UUID.test(input.id)) return { ok: false, error: GONE }
  try {
    await deleteSchedule(userId, input.id)
    return { ok: true, data: null }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}

/** Runs the job once now (even while paused); its answer lands in the job's chat in Messages. */
export async function runScheduleNowAction(input: { id: string }): Promise<Result<{ threadId: string; schedule: ScheduleView | null }>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.id !== 'string' || !UUID.test(input.id)) return { ok: false, error: GONE }
  const result = await runSchedule(input.id, { userId, manual: true })
  if (!result.ok) return { ok: false, error: result.error }
  const schedule = (await listSchedules(userId)).find((row) => row.id === input.id) ?? null
  return { ok: true, data: { threadId: result.threadId, schedule } }
}
