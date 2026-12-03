'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { TodaysFileInputError, getTodaysFile, setMoveDone, writeOwnMove, type TodaysFileView } from '@/lib/home/todaysFile'

/** Today's File on /home: open it, tick a move done, or swap a move for your own. */

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const MOVE_ID = /^[a-z]{2,12}$/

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

export async function setMoveDoneAction(input: { day: string; moveId: string; done: boolean }): Promise<Result<TodaysFileView>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.day !== 'string' || !DAY.test(input.day) || typeof input.moveId !== 'string' || !MOVE_ID.test(input.moveId) || typeof input.done !== 'boolean') {
    return { ok: false, error: 'That move is gone. Reload the page.' }
  }
  try {
    return { ok: true, data: await setMoveDone(userId, input.day, input.moveId, input.done) }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}

export async function writeOwnMoveAction(input: { day: string; moveId: string; text: string }): Promise<Result<TodaysFileView>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.day !== 'string' || !DAY.test(input.day) || typeof input.moveId !== 'string' || !MOVE_ID.test(input.moveId) || typeof input.text !== 'string') {
    return { ok: false, error: 'That move is gone. Reload the page.' }
  }
  try {
    return { ok: true, data: await writeOwnMove(userId, input.day, input.moveId, input.text) }
  } catch (error) {
    return { ok: false, error: failure(error) }
  }
}
