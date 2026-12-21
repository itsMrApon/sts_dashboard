import type { ThreadDetail } from '@/lib/messages/inbox'
import type { InboxData } from '@/lib/messages/inboxData'
import type { LeadPick } from '@/lib/leads/leadPicker'

/**
 * Messages' reads go through GET routes, not server actions. A page runs its server actions one at
 * a time, so reads made as actions (opening a chat, the 5-second refresh, the list) queued behind
 * each other and behind slow work such as preparing a lead: a click could wait a minute.
 */

export type FetchResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number }

async function getJson<T>(url: string, signal?: AbortSignal): Promise<FetchResult<T>> {
  const res = await fetch(url, { cache: 'no-store', signal, headers: { Accept: 'application/json' } })
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || !body) {
    return { ok: false, status: res.status, error: body?.error || (res.status >= 500 ? 'Could not load it. Try again.' : 'Could not load it.') }
  }
  return { ok: true, data: body }
}

export async function fetchThread(id: string, signal?: AbortSignal): Promise<FetchResult<ThreadDetail>> {
  const res = await getJson<{ thread: ThreadDetail }>(`/api/messages/threads/${encodeURIComponent(id)}`, signal)
  return res.ok ? { ok: true, data: res.data.thread } : res
}

export function fetchInbox(signal?: AbortSignal): Promise<FetchResult<InboxData>> {
  return getJson<InboxData>('/api/messages/threads', signal)
}

/** `@name` in a new chat: the creator's leads matching what they typed. */
export async function searchLeads(query: string, signal?: AbortSignal): Promise<FetchResult<LeadPick[]>> {
  const res = await getJson<{ leads: LeadPick[] }>(`/api/leads/search?q=${encodeURIComponent(query)}`, signal)
  return res.ok ? { ok: true, data: res.data.leads } : res
}

/** Fills in what a lead is missing (research, website scan, fit). Can take a minute. */
export async function prepareLead(leadId: string, signal?: AbortSignal): Promise<{ ran: string[] } | null> {
  const res = await fetch(`/api/leads/${encodeURIComponent(leadId)}/prepare`, { method: 'POST', signal })
  if (!res.ok) return null
  const body = (await res.json().catch(() => null)) as { ran?: unknown } | null
  return { ran: Array.isArray(body?.ran) ? body.ran.filter((step): step is string => typeof step === 'string') : [] }
}

/** True for a fetch that was cut off on purpose (another chat was opened, the panel closed). */
export const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'
