import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { isDeliverableEmail } from '@/lib/email/sendEmail'
import { askMeetingChatQuestion } from '@/lib/leads/meetingChat'
import { resolveUserGeminiApiKey } from '@/lib/leads/resolveUserLlmKey'
import { GEMINI_KEY_MISSING_MESSAGE, runToolLoop, type ToolDeclaration } from '@/lib/messages/geminiText'
import { clipOutput, type ToolPart } from '@/lib/messages/toolParts'
import { leadChatContext } from './leadChatContext'

/**
 * A lead's own AI chat in Messages (one assistant per job: this one only knows this lead). The
 * creator asks about them (About, Good signs, Watch out, history, fit, their calls) and, during or
 * after a call, types what they said; the details are saved on the lead at once and shown as a
 * card. Nothing here reaches the lead.
 */

export type BackgroundKind = 'research' | 'website' | 'fit'

export type LeadChatResult = { ok: true; text: string; tools: ToolPart[] } | { ok: false; error: string }

type HistoryMessage = { role: 'user' | 'assistant'; content: string }

const HISTORY_TURNS = 12
const MAX_STEPS = 6
const NOTE_MAX = 1000
const NOTES_MAX = 20_000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const TOOLS: ToolDeclaration[] = [
  {
    name: 'save_lead_details',
    description:
      'Save what the owner learned about this lead (usually typed during or after a call). Applied at once. Only pass fields the owner actually gave. Anything that is not one of the fields (a callback time, a need, a budget, who decides) goes in `note`, in the owner’s words and language.',
    parameters: {
      type: 'object',
      properties: {
        email: { type: 'string', description: 'Their email address.' },
        phone: { type: 'string', description: 'Their phone or WhatsApp number, as given.' },
        address: { type: 'string', description: 'Their address or area.' },
        contact_name: { type: 'string', description: 'The name of the person the owner spoke to.' },
        position: { type: 'string', description: 'That person’s role, e.g. owner, manager.' },
        website: { type: 'string', description: 'Their website.' },
        note: { type: 'string', description: 'Anything else worth keeping, short. Bangla stays Bangla.' },
      },
    },
  },
  {
    name: 'refresh_background',
    description:
      'Look this lead up again: research = search the web about them, website = read their website again (the scan), fit = score how well they fit the business. Takes up to a minute. Use only when the owner asks, or asks something the background cannot answer and it is missing.',
    parameters: { type: 'object', properties: { what: { type: 'string', enum: ['research', 'website', 'fit'] } }, required: ['what'] },
  },
  {
    name: 'ask_about_call',
    description: 'Ask about one of their recorded calls (Fathom): what was said, objections, next steps. Pass the call id from the background and the question.',
    parameters: { type: 'object', properties: { call_id: { type: 'string' }, question: { type: 'string' } }, required: ['call_id', 'question'] },
  },
]

const TITLES: Record<string, string> = {
  save_lead_details: 'Saved on the lead',
  refresh_background: 'Looked them up again',
  ask_about_call: 'Read their call',
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().slice(0, max)
  return trimmed || undefined
}

/** save_lead_details: writes only what was given, returns what changed (before → after). */
async function saveDetails(userId: string, leadId: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId },
    select: { name: true, company: true, position: true, email: true, phone: true, address: true, website: true, notes: true },
  })
  if (!lead) return { error: 'That lead is gone.' }

  const data: Record<string, string> = {}
  const changed: string[] = []
  const set = (field: keyof typeof lead, label: string, value: string | undefined) => {
    if (!value || value === lead[field]) return
    data[field] = value
    changed.push(`${label}: ${lead[field] && field !== 'notes' ? `${lead[field]} → ` : ''}${value}`)
  }

  const email = text(args.email, 200)?.toLowerCase()
  if (email) {
    if (!EMAIL_RE.test(email)) return { error: `“${email}” is not an email address. Ask the owner to check it.` }
    const taken = await prismaClient.callIntelLead.findFirst({ where: { userId, email, id: { not: leadId } }, select: { name: true, company: true } })
    if (taken) return { error: `${email} is already on another lead (${taken.company || taken.name}). Nothing saved; tell the owner.` }
    if (email !== lead.email) {
      data.email = email
      changed.push(`Email: ${isDeliverableEmail(lead.email) ? `${lead.email} → ` : ''}${email}`)
    }
  }
  set('phone', 'Phone', text(args.phone, 40))
  set('address', 'Address', text(args.address, 300))
  set('position', 'Role', text(args.position, 120))
  const website = text(args.website, 300)
  set('website', 'Website', website && !/^https?:\/\//i.test(website) ? `https://${website}` : website)
  // A business lead's name is the business: the person they spoke to becomes the contact and the
  // business name moves to company, so lists keep showing the business.
  const contact = text(args.contact_name, 120)
  if (contact && contact !== lead.name) {
    if (!lead.company) data.company = lead.name
    data.name = contact
    changed.push(`Contact: ${contact}`)
  }
  const note = text(args.note, NOTE_MAX)
  if (note) {
    const stamp = new Date().toISOString().slice(0, 10)
    data.notes = `${lead.notes?.trim() ? `${lead.notes.trim()}\n\n` : ''}${stamp}: ${note}`.slice(-NOTES_MAX)
    changed.push(`Note: ${note}`)
  }
  if (!changed.length) return { result: 'Nothing new to save: the lead already has all of that.' }
  await prismaClient.callIntelLead.update({ where: { id: leadId }, data })
  return { result: changed.join('\n') }
}

export async function runLeadChat(input: {
  userId: string
  leadId: string
  message: string
  history: HistoryMessage[]
  /** Runs research / website scan / fit for this lead (the lead actions, which check the owner). */
  refreshBackground: (what: BackgroundKind) => Promise<{ ok: boolean; error?: string }>
}): Promise<LeadChatResult> {
  const apiKey = await resolveUserGeminiApiKey(input.userId)
  if (!apiKey) return { ok: false, error: GEMINI_KEY_MISSING_MESSAGE }
  const [business, context] = await Promise.all([getCreatorBusiness(input.userId), leadChatContext(input.userId, input.leadId)])
  if (!context) return { ok: false, error: 'That lead is gone.' }
  const businessName = business?.name ?? 'the business'

  const tools: ToolPart[] = []
  const execute = async (call: { name: string; args: Record<string, unknown> }) => {
    const started = Date.now()
    const output = await run(call).catch((error: unknown) => {
      console.error('[lead-chat] tool failed', call.name, error)
      return { error: 'That did not work. Tell the owner.' } as Record<string, unknown>
    })
    tools.push({
      id: crypto.randomUUID(),
      name: call.name,
      title: TITLES[call.name] ?? call.name,
      app: 'STS',
      state: 'error' in output ? 'output-error' : 'output-available',
      input: call.args,
      ...('error' in output ? { errorText: String(output.error) } : { output: clipOutput(output.result) }),
      durationMs: Date.now() - started,
    })
    return output
  }
  const run = async (call: { name: string; args: Record<string, unknown> }): Promise<Record<string, unknown>> => {
    if (call.name === 'save_lead_details') return saveDetails(input.userId, input.leadId, call.args)
    if (call.name === 'refresh_background') {
      const what = call.args.what
      if (what !== 'research' && what !== 'website' && what !== 'fit') return { error: 'what is research, website or fit.' }
      const result = await input.refreshBackground(what)
      if (!result.ok) return { error: result.error || 'It did not work.' }
      const fresh = await leadChatContext(input.userId, input.leadId)
      return { result: `Done. Their background now:\n${fresh?.text ?? ''}`.slice(0, 8000) }
    }
    if (call.name === 'ask_about_call') {
      const callId = text(call.args.call_id, 64)
      const question = text(call.args.question, 1000)
      if (!callId || !question) return { error: 'Give the call id and the question.' }
      const meeting = await prismaClient.callIntelMeeting.findFirst({ where: { id: callId, leadId: input.leadId, userId: input.userId }, select: { id: true } })
      if (!meeting) return { error: 'No call with that id for this lead.' }
      const answer = await askMeetingChatQuestion({ userId: input.userId, meetingId: callId, message: question, history: [] })
      return answer.ok ? { result: answer.reply } : { error: answer.error }
    }
    return { error: `There is no tool called ${call.name}.` }
  }

  const systemPrompt = [
    `You help the owner of ${businessName} with one lead: ${context.name}. You are their private notebook and memory for this lead inside sts-ai Messages. The lead never sees this chat.`,
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
    '',
    'How you work:',
    '- Questions about the lead (about them, good signs, watch out, history, fit, their calls, how to open the call): answer from the background below, short and concrete. Never invent facts; if it is not there, say so and offer to look them up (refresh_background).',
    '- When the owner tells you something they learned (an email, a number, an address, the person’s name or role, a need, a callback time), save it with save_lead_details right away, then confirm in one line. Do not ask first.',
    '- If they paste a lot from a call, pull out the details and save them; put the rest in one short note.',
    // Decided here from the script they typed in, not left to the model (earlier answers pulled it the other way).
    /[\u0980-\u09FF]/.test(input.message)
      ? '- The owner wrote in Bangla: answer in Bangla, kept exactly as Bangla. One to four short lines. No headings.'
      : '- The owner wrote in English: answer in English, even if earlier answers or their notes are in Bangla. One to four short lines. No headings.',
    '- You cannot message the lead. For that, the owner uses the "Their messages" tab.',
    '',
    '## The lead',
    context.text,
  ].join('\n')

  const history = input.history.slice(-HISTORY_TURNS).map((turn) => ({ role: turn.role, content: turn.content.slice(0, 4000) }))
  while (history.length && history[0].role !== 'user') history.shift()

  const result = await runToolLoop({
    userMessage: input.message,
    history,
    systemPrompt,
    tools: TOOLS,
    execute,
    maxSteps: MAX_STEPS,
    apiKey,
    accountUserId: input.userId,
    usageSurface: 'lead-chat',
  })
  if (!result.ok) return tools.length ? { ok: true, text: result.error, tools } : { ok: false, error: result.error }
  return { ok: true, text: result.text || (tools.length ? 'Done.' : 'I could not answer that. Try asking another way.'), tools }
}
