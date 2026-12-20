import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * The `state` sent through Stripe Connect's sign-in and back to /api/stripe-connect.
 *
 * It names the creator who started the connection, signed so it can't be made up or changed, and
 * it expires. The callback also checks that the signed-in creator is that same creator, so a Stripe
 * account can only be attached to the account of whoever is signed in and started it.
 */

const STATE_TTL_SECONDS = 30 * 60

let cachedSecret: Buffer | null = null

function secret(): Buffer {
  if (cachedSecret) return cachedSecret
  const explicit = process.env.STRIPE_CONNECT_STATE_SECRET?.trim()
  const clerk = process.env.CLERK_SECRET_KEY?.trim()
  if (explicit) cachedSecret = Buffer.from(explicit, 'utf8')
  else if (clerk) cachedSecret = createHmac('sha256', clerk).update('sts-stripe-connect-state-v1').digest()
  else throw new Error('Set STRIPE_CONNECT_STATE_SECRET (or CLERK_SECRET_KEY) to sign Stripe Connect state')
  return cachedSecret
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
}

/** `userId.expiresAt.nonce.signature`; user ids are UUIDs, so they hold no dots. */
export function createConnectState(userId: string, now = Date.now()): string {
  const expiresAt = Math.floor(now / 1000) + STATE_TTL_SECONDS
  const nonce = randomBytes(12).toString('base64url')
  const payload = `${userId}.${expiresAt}.${nonce}`
  return `${payload}.${sign(payload)}`
}

/** The creator the state was made for, or null if it is forged, changed or expired. */
export function readConnectState(state: string, now = Date.now()): string | null {
  const parts = state.split('.')
  if (parts.length !== 4) return null
  const [userId, expiresAtRaw, nonce, signature] = parts
  if (!userId || !nonce || !signature) return null
  const expected = Buffer.from(sign(`${userId}.${expiresAtRaw}.${nonce}`))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  const expiresAt = Number(expiresAtRaw)
  if (!Number.isInteger(expiresAt) || expiresAt * 1000 < now) return null
  return userId
}
