'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { TASK_ID, TodaysFileInputError, getTodaysFile, setTaskDone, type TodaysFileView } from '@/lib/home/todaysFile'

/** Today's File on /home: open it, or tick a task on one of its cards. */

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/

async function currentUserId() {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

const failure = (error: unknown) => {
  if (error instanceof TodaysFileInputError) return error.message
  console.error('[todaysFile]', error)
  return 'Something went wrong. Try again.'
}

/** `timeZone` is the browser's IANA zone, so "today" is the creator's day, not the server's. */
export async function openTodaysFileAction(input: { timeZone: string }): Promise<Result<TodaysFileView>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const timeZone = typeof input?.timeZone === 'string' ? input.timeZone.slice(0, 64) : 'UTC'
  try {
    return { ok: true, data: await getTodaysFile(userId, timeZone) }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}

export async function setTaskDoneAction(input: { day: string; cardId: string; taskId: string; done: boolean }): Promise<Result<TodaysFileView>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (
    typeof input?.day !== 'string' ||
    !DAY.test(input.day) ||
    typeof input.cardId !== 'string' ||
    !TASK_ID.test(input.cardId) ||
    typeof input.taskId !== 'string' ||
    !TASK_ID.test(input.taskId) ||
    typeof input.done !== 'boolean'
  ) {
    return { ok: false, error: 'That task is gone. Reload the page.' }
  }
  try {
    return { ok: true, data: await setTaskDone(userId, input.day, input.cardId, input.taskId, input.done) }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}
