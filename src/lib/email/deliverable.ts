/**
 * Addresses we made up for WhatsApp-only buyers and imports (…@business.local, …@x.invalid) are never
 * real inboxes. Plain, so the browser can use it too (sendEmail.ts re-exports it for the server).
 */
export function isDeliverableEmail(email: string | null | undefined): email is string {
  return Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/\.(invalid|local)$/i.test(email))
}
