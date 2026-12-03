/**
 * /ai in Messages: the owner gives their business a job in plain words ("follow up with everyone
 * who asked about the price this week"). Client-safe: the composer uses it to show the command and
 * to route a turn to /api/ai/operator instead of the partner apps (/n8n, /medusa…).
 */
export const AI_COMMAND = {
  id: 'ai',
  label: 'AI',
  description: 'Your business: chats, leads, drafts and follow-ups',
  prefix: '/ai',
  serviceKind: 'ai',
  showInBar: true,
} as const

/** Starts with /ai (as a word): "/ai who is waiting?" yes, "/air" no. */
export function isAiAsk(text: string): boolean {
  return /^\s*\/ai(?:\s|$)/i.test(text)
}

/** Ideas shown under the new-chat box. */
export const AI_SUGGESTIONS = [
  '/ai who is waiting for a reply?',
  '/ai follow up with everyone who asked about the price this week',
  '/ai which leads should I email today?',
  '/ai every weekday at 8am, tell me who is waiting for a reply',
]
