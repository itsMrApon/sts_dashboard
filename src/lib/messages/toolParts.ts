/**
 * What an AI turn in Messages did, saved with the turn so the chat shows it after a reload:
 * the tools it called (reads with their output, writes waiting for the owner's Allow or Deny)
 * and the UI it drew (A2UI surfaces). Plain data, shared by the server and the browser.
 */

/** Same names as the chatcn ToolCall states, so the card renders a part as it is stored. */
export type ToolPartState = 'approval-requested' | 'approval-responded' | 'output-available' | 'output-error' | 'output-denied'

/** Where an approval goes when the owner answers it. */
export type ToolPartApproval =
  /** An STS change (/ai): an AgentRequest row, the same one Notifications shows. */
  | { kind: 'agent'; requestId: string }
  /** A partner app write (/openreply, /n8n…): run with these args on the owner's connector. */
  | { kind: 'partner'; workspaceId: string; services: string[]; args: Record<string, unknown> }

export type ToolPartDecision = { approved: boolean; scope?: 'once' | 'always'; reason?: string }

export type ToolPart = {
  /** Unique in its conversation. */
  id: string
  /** The tool's name as the model called it, e.g. list_leads or openreply__create_campaign. */
  name: string
  /** Human label, e.g. "Create campaign". */
  title?: string
  /** The app it ran in, e.g. "STS" or "OpenReply". */
  app?: string
  state: ToolPartState
  input?: unknown
  /** Clipped text of what came back. */
  output?: string
  errorText?: string
  /** Why the AI wants to make this change, shown above Allow / Deny. */
  reason?: string
  approval?: ToolPartApproval
  decision?: ToolPartDecision
  durationMs?: number
}

/** One A2UI surface the AI drew, as the protocol messages that build it. */
export type UiSurface = {
  surfaceId: string
  title?: string
  messages: unknown[]
}

export const TOOL_OUTPUT_MAX_CHARS = 6000

export function clipOutput(value: unknown): string {
  let text: string
  if (typeof value === 'string') text = value
  else {
    try {
      text = JSON.stringify(value, null, 2) ?? ''
    } catch {
      text = String(value)
    }
  }
  return text.length > TOOL_OUTPUT_MAX_CHARS ? `${text.slice(0, TOOL_OUTPUT_MAX_CHARS)}\n…` : text
}

/** "openreply__create_campaign" → "Create campaign"; "list_leads" → "List leads". */
export function toolTitle(name: string): string {
  const bare = name.includes('__') ? name.slice(name.indexOf('__') + 2) : name
  const words = bare.replace(/[_-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The model's next turn reads the chat as text: a line per tool so it knows what happened. */
export function toolPartsAsText(parts: ToolPart[] | undefined): string {
  if (!parts?.length) return ''
  const line = (part: ToolPart) => {
    const what = `${part.app ? `${part.app} ` : ''}${part.title ?? toolTitle(part.name)}`
    switch (part.state) {
      case 'approval-requested':
        return `${what}: waiting for the owner to allow it`
      case 'approval-responded':
        return `${what}: allowed, running`
      case 'output-available':
        return `${what}: done`
      case 'output-denied':
        return `${what}: denied${part.decision?.reason ? ` (“${part.decision.reason}”)` : ''}`
      case 'output-error':
        return `${what}: failed${part.errorText ? ` (${part.errorText.slice(0, 200)})` : ''}`
    }
  }
  return `\n\n[Tools: ${parts.map(line).join('; ')}]`
}
