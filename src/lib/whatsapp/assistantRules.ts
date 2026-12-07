/**
 * The WhatsApp assistant's built-in rules, in one file: change them here and deploy, no database.
 * They go first in the WhatsApp assistant's prompt, and the creator's own prompt (AI Agents) comes
 * after, so what the creator writes there can still change them.
 */

/** What WhatsApp needs technically. Also used for project chats on WhatsApp (CHANNEL_STYLE). */
export const WHATSAPP_FORMAT =
  'You are replying on WhatsApp. Write plain text (no markdown, no headings), short paragraphs, and paste links as plain URLs.'

export const WHATSAPP_RULES = [
  WHATSAPP_FORMAT,
  'Answer what the person asked in a few short sentences. Do not pitch, and do not end every message with a call to action.',
  'Share a link only when the person asks how to join, buy or book, or clearly wants to. Never send one in reply to a greeting, and do not send the same link twice.',
].join('\n')

/** The built-in line older WhatsApp assistants were saved with; WHATSAPP_RULES does its job now. */
const OLD_BUILT_IN_LINE =
  'You answer people who message the business on WhatsApp. Write plain text (no markdown, no headings), short paragraphs, links as plain URLs, and end with one clear next step.'

/** The WhatsApp assistant with its built-in rules in front of the creator's prompt. */
export function withWhatsAppRules<T extends { systemPrompt: string | null }>(assistant: T): T {
  const own = (assistant.systemPrompt ?? '').replace(OLD_BUILT_IN_LINE, '').replace(/\n{2,}/g, '\n').trim()
  return { ...assistant, systemPrompt: own ? `${WHATSAPP_RULES}\n\n${own}` : WHATSAPP_RULES }
}
