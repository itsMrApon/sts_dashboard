/** Opens the Messages panel (top right) from anywhere, optionally on one conversation. */
export const OPEN_MESSAGES_EVENT = 'sts:open-messages'

export function openMessages(threadId?: string) {
  window.dispatchEvent(new CustomEvent<string | undefined>(OPEN_MESSAGES_EVENT, { detail: threadId }))
}

/** Website visitors (chats, calls and forms from your website). `?inbox=website` in a link. */
export const WEBSITE_VISITORS = 'website'

/** Opens Messages on every website visitor: their chats, calls and forms. */
export function openWebsiteVisitors() {
  openMessages(WEBSITE_VISITORS)
}

/** Pass to openMessages (or ?inbox=) to start a new partner chat. */
export const NEW_PARTNER_CHAT = 'new-chat'

/** Pass to openMessages (or ?inbox=) to pick the next lead to call and open them, call guide ready. */
export const CALL_NEXT_LEAD = 'call-next'

/** "Call next lead": Messages opens on the lead to call now (or Lead → Import when there are no leads yet). */
export function callNextLead() {
  openMessages(CALL_NEXT_LEAD)
}

/** Pass to openMessages (or ?inbox=) to open "What your AI learned", asking about the next waiting memory. */
export const MEMORY_REVIEW = 'memory-review'

/** A lead lives in Messages now: opens it there (the conversation with its Approve, Call guide and project cards). */
export function openLead(leadId: string) {
  openMessages(`lead:${leadId}`)
}

const LEAD_HREF = /^\/lead\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i

/**
 * onClick for a link to `/lead/<id>`: opens the lead in Messages in place, instead of loading that
 * route (a redirect, which rebuilt the whole page underneath). Cmd/ctrl/middle-click still opens a tab.
 */
export function openLeadLink(event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault: () => void }, href: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const leadId = LEAD_HREF.exec(href)?.[1]
  if (!leadId) return
  event.preventDefault()
  openLead(leadId)
}
