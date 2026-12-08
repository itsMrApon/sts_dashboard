import {
  HAND_OFF_REASONS,
  type WhatsAppBehaviour,
} from '@/lib/whatsapp/behaviour'
import type { CollectedDetails } from '@/lib/whatsapp/whatsappLeads'

/**
 * The per-message part of a WhatsApp reply: how to open, whether to talk sales, what to collect and
 * when to hand over, from the assistant's Behaviour and what is known about this person. Written as
 * an extra instruction after the assistant's prompt. The AI reports what it collected and a
 * hand-over with a hidden last line ([[save …]], [[handoff …]]) that is removed before sending.
 */

export type ReplyMoment = {
  behaviour: WhatsAppBehaviour
  businessName: string
  /** Their first name when WhatsApp or the lead gives a real one. */
  firstName: string | null
  /** Nothing in this chat yet. */
  firstContact: boolean
  /** When they last wrote, if that was a while ago (a returning customer). */
  returningSince: Date | null
  missing: { company: boolean; email: boolean; website: boolean }
}

const HUMAN =
  'Write like a real person from the team texting on WhatsApp: short, warm and specific. No "As an AI", no "Dear customer", no filler. One question at a time. Use their first name now and then, not in every message.'

function openingLines(moment: ReplyMoment): string[] {
  const { behaviour, firstName, businessName } = moment
  const options = behaviour.openingOptions.length
    ? behaviour.openingOptions.map((option, index) => `${index + 1}. ${option}`).join('\n')
    : null
  return [
    'This is their first message to the business.',
    `Greet them like a person at ${businessName} would${firstName ? `, by first name (${firstName})` : ''}, say in a few words what you can help with, then give a short numbered list so they can just reply with a number:`,
    options ??
      'Make it 3 options from what the business really offers (from the business details), most asked first, each under 6 words, plus "Something else".',
    'Never reply with only a greeting and "how can I help?". If their first message already asks something specific, answer that first in a line or two and add the list only if it helps.',
  ]
}

function salesLines(behaviour: WhatsAppBehaviour): string[] {
  if (behaviour.sales === 'sell') {
    return ['Sales: you may share prices, help them pick, and send the buy or book link when they ask for it or are clearly ready.']
  }
  if (behaviour.sales === 'prices') {
    return ['Sales: share prices and what is included, but do not send payment links or close the deal; when they want to go ahead, hand the chat to the team.']
  }
  return [
    'Sales: never mention prices, discounts or deals. If they ask about price or buying, say the team will share the details personally, and hand the chat over.',
  ]
}

function handOffLines(behaviour: WhatsAppBehaviour): string[] {
  const reasons = HAND_OFF_REASONS.filter((reason) => behaviour.handOff.includes(reason.id)).map((reason) => `- ${reason.line}`)
  if (behaviour.sales === 'never') reasons.push('- they ask about price or buying')
  if (behaviour.sales === 'prices' && !behaviour.handOff.includes('ready')) reasons.push('- they want to go ahead and buy or book')
  if (!reasons.length) return []
  return [
    'Hand the chat to the team when:',
    ...reasons,
    'When you hand over, say in one line that someone from the team will reply here soon (never promise a time) and add a last line exactly like: [[handoff reason="a few words for the team"]]',
  ]
}

function detailLines(moment: ReplyMoment): string[] {
  const wanted = [moment.missing.company ? 'their company name' : null, moment.missing.email ? 'their email' : null].filter(Boolean)
  const lines: string[] = []
  if (moment.behaviour.askDetails && wanted.length) {
    lines.push(
      `Once you have helped with what they asked (never in your first reply), ask once, naturally, for ${wanted.join(' or ')}${moment.missing.website ? ' (or their website)' : ''} so the team can follow up properly. If you asked before in this chat, or they skip it, do not ask again.`,
    )
  }
  lines.push(
    'Whenever they tell you their name, company, email or website, add a last line exactly like: [[save name="…" company="…" email="…" website="…"]] with only what they gave. Lines in [[ ]] are removed before they see your message.',
  )
  return lines
}

export function replyInstruction(moment: ReplyMoment): string {
  return [
    '## This WhatsApp chat',
    HUMAN,
    ...(moment.firstContact ? openingLines(moment) : []),
    moment.returningSince
      ? `They messaged before (last on ${moment.returningSince.toISOString().slice(0, 10)}). Welcome them back by name in a few words; do not introduce yourself again or send the options list. If the earlier chat left something open, pick it up.`
      : null,
    'If they reply with just a number, they mean that option from your earlier list.',
    ...salesLines(moment.behaviour),
    ...detailLines(moment),
    ...handOffLines(moment.behaviour),
  ]
    .filter(Boolean)
    .join('\n')
}

export type ReplyActions = { text: string; save: CollectedDetails | null; handOff: string | null }

const ACTION_RE = /\[\[\s*(save|handoff)\b([^\]]*)\]\]/gi
const ATTR_RE = /(\w+)\s*=\s*"([^"]*)"/g

function attributes(raw: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const match of raw.matchAll(ATTR_RE)) {
    const value = match[2]!.trim()
    if (value && value !== '…' && value !== '...') values[match[1]!.toLowerCase()] = value
  }
  return values
}

/** The reply without its hidden lines, and what they asked for. */
export function readReplyActions(reply: string): ReplyActions {
  let save: CollectedDetails | null = null
  let handOff: string | null = null
  for (const match of reply.matchAll(ACTION_RE)) {
    const values = attributes(match[2] ?? '')
    if (match[1]!.toLowerCase() === 'save') {
      const details: CollectedDetails = { name: values.name, company: values.company, email: values.email, website: values.website }
      if (Object.values(details).some(Boolean)) save = { ...(save ?? {}), ...details }
    } else {
      handOff = (values.reason || 'needs a person').slice(0, 160)
    }
  }
  const text = reply
    .replace(ACTION_RE, '')
    // A half-written hidden line must never reach the customer.
    .replace(/\[\[[^\]\n]*$/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, save, handOff }
}
