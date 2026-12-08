/**
 * How the WhatsApp assistant behaves, set in AI Agents → WhatsApp → Behaviour (and in the new
 * assistant steps). Stored on the assistant as serviceSettings.whatsapp. Plain data, used on the
 * server (the reply) and in the browser (the editor, the canvas).
 *
 * What it says about the business still comes from the Brain, and custom-request questions live in
 * the assistant's prompt: these are only the choices a creator makes with a tick or a pick.
 */

export const SALES_MODES = [
  { id: 'sell', label: 'Yes, it sells', hint: 'Shares prices, helps them pick, and sends the buy or book link when they want it.' },
  { id: 'prices', label: 'Prices only', hint: 'Shares prices and what is included. You close the sale.' },
  { id: 'never', label: 'No, sales are mine', hint: 'Never talks prices or deals. It says you will share them and hands the chat to you.' },
] as const
export type SalesMode = (typeof SALES_MODES)[number]['id']

export const HAND_OFF_REASONS = [
  { id: 'asks_person', label: 'They ask for a person', line: 'they ask for a person, the owner or the team' },
  { id: 'ready', label: 'They are ready to buy or book', line: 'they say they want to buy, pay, order or book now' },
  { id: 'upset', label: 'They are upset or complaining', line: 'they are upset, angry or complaining' },
  { id: 'custom_done', label: 'A custom request is complete', line: 'you have collected everything for a custom request' },
  { id: 'unsure', label: 'The AI doesn’t know the answer', line: 'they ask something the business has not told you' },
] as const
export type HandOffReason = (typeof HAND_OFF_REASONS)[number]['id']

export type WhatsAppBehaviour = {
  /** The first reply offers these as a numbered list; empty means the AI picks 3 from the Brain. */
  openingOptions: string[]
  sales: SalesMode
  /** Ask for their company, email or website (once, after helping) so the lead can be researched. */
  askDetails: boolean
  /** When the AI passes the chat to the creator (it then stays quiet in that chat). */
  handOff: HandOffReason[]
}

export const OPENING_OPTION_MAX = 4
export const OPENING_OPTION_CHARS = 40

export const DEFAULT_WHATSAPP_BEHAVIOUR: WhatsAppBehaviour = {
  openingOptions: [],
  sales: 'sell',
  askDetails: true,
  handOff: ['asks_person', 'ready', 'upset', 'custom_done'],
}

function isSalesMode(value: unknown): value is SalesMode {
  return SALES_MODES.some((mode) => mode.id === value)
}

function isHandOffReason(value: unknown): value is HandOffReason {
  return HAND_OFF_REASONS.some((reason) => reason.id === value)
}

/** Anything (saved JSON, a form, the agent bridge) as a valid behaviour; missing parts get defaults. */
export function sanitizeWhatsAppBehaviour(raw: unknown): WhatsAppBehaviour {
  const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const options = Array.isArray(value.openingOptions)
    ? value.openingOptions
        .filter((item): item is string => typeof item === 'string')
        // Bangla stays as typed: only spaces are tidied.
        .map((item) => item.replace(/\s+/g, ' ').trim().slice(0, OPENING_OPTION_CHARS))
        .filter(Boolean)
        .slice(0, OPENING_OPTION_MAX)
    : DEFAULT_WHATSAPP_BEHAVIOUR.openingOptions
  const handOff = Array.isArray(value.handOff)
    ? HAND_OFF_REASONS.map((reason) => reason.id).filter((id) => (value.handOff as unknown[]).includes(id))
    : DEFAULT_WHATSAPP_BEHAVIOUR.handOff
  return {
    openingOptions: options,
    sales: isSalesMode(value.sales) ? value.sales : DEFAULT_WHATSAPP_BEHAVIOUR.sales,
    askDetails: typeof value.askDetails === 'boolean' ? value.askDetails : DEFAULT_WHATSAPP_BEHAVIOUR.askDetails,
    handOff: handOff.filter(isHandOffReason),
  }
}

/** Short words for the Config stack and the canvas. */
export function describeWhatsAppBehaviour(behaviour: WhatsAppBehaviour) {
  return {
    opening: behaviour.openingOptions.length ? `${behaviour.openingOptions.length} options` : 'AI picks 3',
    sales: SALES_MODES.find((mode) => mode.id === behaviour.sales)?.label ?? 'Yes, it sells',
    leads: behaviour.askDetails ? 'asks company / email' : 'saves the number',
    handOff: behaviour.handOff.length ? `${behaviour.handOff.length} rule${behaviour.handOff.length === 1 ? '' : 's'}` : 'never',
  }
}

/** The section of the prompt the custom-request questions are written under (CLI and steps). */
export const CUSTOM_REQUESTS_HEADING = '## Custom requests'

/** The prompt with its custom-request section replaced (or added, or removed when empty). */
export function withCustomRequests(prompt: string, questions: string): string {
  const pattern = new RegExp(`\\n*${CUSTOM_REQUESTS_HEADING}\\n[\\s\\S]*?(?=\\n## |$)`)
  const base = prompt.replace(pattern, '\n').trimEnd()
  const clean = questions.trim()
  if (!clean) return base
  const section = [
    CUSTOM_REQUESTS_HEADING,
    'When someone wants something made or done just for them, collect these one or two at a time, in a natural chat (not a form):',
    clean,
    'Then repeat it back in a short summary so they can correct it.',
  ].join('\n')
  return base ? `${base}\n\n${section}` : section
}
