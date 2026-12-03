'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { loadThread, type ThreadDetail } from '@/lib/messages/inbox'
import { runSchedule } from '@/lib/operator/scheduleRunner'
import {
  ScheduleInputError,
  deleteSchedule,
  scheduleForThread,
  setScheduleEnabled,
  type ScheduleView,
} from '@/lib/operator/schedules'

/** The strip on a scheduled /ai job's chat in Messages: when it runs, Run now, Pause, Stop. */

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function currentUserId() {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

const failure = (error: unknown) => (error instanceof ScheduleInputError ? error.message : 'Something went wrong. Try again.')

export async function scheduleForThreadAction(input: { threadId: string }): Promise<Result<ScheduleView | null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.threadId !== 'string' || !UUID.test(input.threadId)) return { ok: true, data: null }
  return { ok: true, data: await scheduleForThread(userId, input.threadId) }
}

export async function setScheduleEnabledAction(input: { id: string; enabled: boolean }): Promise<Result<ScheduleView>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.id !== 'string' || !UUID.test(input.id) || typeof input.enabled !== 'boolean') return { ok: false, error: 'That scheduled job is gone.' }
  try {
    return { ok: true, data: await setScheduleEnabled(userId, input.id, input.enabled) }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}

export async function deleteScheduleAction(input: { id: string }): Promise<Result<null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.id !== 'string' || !UUID.test(input.id)) return { ok: false, error: 'That scheduled job is gone.' }
  try {
    await deleteSchedule(userId, input.id)
    return { ok: true, data: null }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}

/** Runs the job once now (even while paused) and returns its chat with the new answer. */
export async function runScheduleNowAction(input: { id: string }): Promise<Result<{ thread: ThreadDetail; schedule: ScheduleView | null }>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.id !== 'string' || !UUID.test(input.id)) return { ok: false, error: 'That scheduled job is gone.' }
  const result = await runSchedule(input.id, { userId, manual: true })
  if (!result.ok && result.error === 'That scheduled job is gone.') return { ok: false, error: result.error }
  const threadId = result.ok ? result.threadId : (await scheduleForThreadByJob(userId, input.id))
  const thread = threadId ? await loadThread(userId, threadId) : null
  if (!thread) return { ok: false, error: result.ok ? 'It ran, but the chat could not be reloaded.' : result.error }
  return { ok: true, data: { thread, schedule: await scheduleForThread(userId, thread.id) } }
}

async function scheduleForThreadByJob(userId: string, id: string): Promise<string | null> {
  const { prismaClient } = await import('@/lib/prismaClient')
  const row = await prismaClient.aiSchedule.findFirst({ where: { id, userId }, select: { threadId: true } })
  return row?.threadId ?? null
}
