import { PARTNER_SLASH_COMMANDS, extractPartnerPrefixes, resolvePartnerServices } from '@/lib/partners/slashCommands'
import { normalizePartnerKind } from '@/lib/tenants/tenantServices'

/**
 * @sts: the creator's one bot in Messages. It replaces /ai, /lead and the partner commands
 * (/n8n, /medusa…): the creator just asks, and the bot picks who answers. Client-safe (the composer
 * routes with it); each backend still runs and saves its own turn on the server.
 *
 *  - About one customer (a lead's chat, or someone's conversation): the lead's AI for a lead, else
 *    the business operator told which conversation it is about.
 *  - A connected app named in the question ("n8n", "Medusa", a custom MCP's name), or named earlier
 *    in the same chat for a follow-up: that app's assistant.
 *  - Anything else: the business operator (chats, leads, drafts, follow-ups, scheduled jobs).
 */

export type StsBackend = { kind: 'lead' } | { kind: 'operator' } | { kind: 'apps'; services: string[] }

/** Product names that call an app by name. Generic words ("workflow", "seo") stay with the operator. */
const APP_WORDS = new Map<string, string>([
  ['medusa', 'medusa'],
  ['madusa', 'medusa'],
  ['n8n', 'n8n'],
  ['erpnext', 'erpnext'],
  ['openseo', 'openseo'],
  ['openreply', 'openreply'],
])

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

type Connected = Array<{ id: string; kind: string; label?: string | null }>

/** The apps a question names: an old /command, a product name, or a custom connector's own name. */
export function appsNamedIn(text: string, connected: Connected): string[] {
  const prefixes = new Set(extractPartnerPrefixes(text))
  const lower = text.toLowerCase()
  for (const [word, kind] of APP_WORDS) {
    if (!new RegExp(`(?:^|[^\\p{L}\\p{N}_])${word}(?:$|[^\\p{L}\\p{N}_])`, 'u').test(lower)) continue
    const command = PARTNER_SLASH_COMMANDS.find((c) => c.serviceKind === kind)
    if (command) prefixes.add(command.prefix)
  }
  const services = resolvePartnerServices({ prefixes: [...prefixes], connectedPartners: connected })
  for (const partner of connected) {
    const label = partner.label?.trim()
    if (!label || label.length < 3 || !normalizePartnerKind(partner.kind).startsWith('custom')) continue
    if (new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRegExp(label.toLowerCase())}(?:$|[^\\p{L}\\p{N}_])`, 'u').test(lower)) {
      services.push(partner.id.startsWith('custom:') ? partner.id : `custom:${partner.id}`)
    }
  }
  return [...new Set(services)]
}

/** Who answers this question. `earlierAsks`: the creator's earlier questions in the chat, newest first. */
export function pickStsBackend(input: { message: string; earlierAsks: string[]; connected: Connected; aboutLead: boolean }): StsBackend {
  const named = appsNamedIn(input.message, input.connected)
  if (named.length) return { kind: 'apps', services: named }
  if (input.aboutLead) return { kind: 'lead' }
  // A follow-up ("and last week?") stays with the app the last question named; an old "/ai" or a
  // question that named no app hands the chat back to the operator.
  for (const ask of input.earlierAsks) {
    if (isLegacyAiAsk(ask)) break
    const before = appsNamedIn(ask, input.connected)
    if (before.length) return { kind: 'apps', services: before }
    break
  }
  return { kind: 'operator' }
}

/** Starts with @sts as a word: "@sts who is waiting?" yes, "@stsx" no. */
export function isStsAsk(text: string): boolean {
  return /^\s*@sts(?:\s|$)/i.test(text)
}

/** Chats from before @sts start with /ai. */
export function isLegacyAiAsk(text: string): boolean {
  return /^\s*\/ai(?:\s|$)/i.test(text)
}

/** What the bot reads: the question without "@sts" or an old "/ai". */
export function withoutSts(text: string): string {
  return text.replace(/^\s*@sts\b\s*/i, '').replace(/^\s*\/ai\b\s*/i, '').trim()
}

/** Ideas shown under the new-chat box. */
export const STS_SUGGESTIONS = [
  'Who is waiting for a reply?',
  'Follow up with everyone who asked about the price this week',
  'Which leads should I email today?',
  'Every weekday at 8am, tell me who is waiting for a reply',
]
