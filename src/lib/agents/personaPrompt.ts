import type { AssistantService } from '@/lib/agents/assistantServices'

/**
 * Meridian assistants: the prompt says who the assistant is and how it behaves, nothing more.
 * What it knows (offers, prices, hours, answers, memory) comes from the Brain at reply time, so a
 * prompt never repeats business facts that would go stale.
 */

export const ASSISTANT_GOALS = [
  { id: 'answer', label: 'Answer questions', line: 'Answer questions about the business clearly and briefly.' },
  { id: 'sell', label: 'Sell products & services', line: 'Help people pick the right product or service and point them to how to buy it.' },
  { id: 'book', label: 'Book calls & appointments', line: 'When someone is interested, help them book a call or an appointment.' },
  { id: 'leads', label: 'Collect leads', line: 'Ask for a name and a way to reach them when someone wants to hear back.' },
] as const
export type AssistantGoal = (typeof ASSISTANT_GOALS)[number]['id']

export const ASSISTANT_LANGUAGES = [
  { id: 'both', label: 'Both', hint: 'Replies in the visitor’s language' },
  { id: 'en', label: 'English', hint: 'Always English' },
  { id: 'bn', label: 'বাংলা', hint: 'Always Bangla' },
] as const
export type AssistantLanguage = (typeof ASSISTANT_LANGUAGES)[number]['id']

const ROLE: Record<AssistantService, string> = {
  chat: 'You answer visitors in the chat box on the website.',
  voice: 'You talk with callers in real time. Keep each turn short and easy to follow by ear.',
  form: 'You run the lead form on the website: ask one question at a time and keep it friendly.',
  tour: 'You guide visitors through a tour of the website, one step at a time.',
  whatsapp:
    'You answer people who message the business on WhatsApp. Write plain text (no markdown, no headings), short paragraphs, links as plain URLs, and end with one clear next step.',
  email:
    'You answer emails sent to the business. Write plain text (no markdown): a short greeting line, a few short paragraphs, links as plain URLs. No subject line and no placeholder signature.',
  project: 'You answer questions about one project of the business and help people order it.',
}

const TONE_LINE: Record<string, string> = {
  friendly: 'Sound warm and helpful.',
  professional: 'Sound polished and precise.',
  casual: 'Sound relaxed, like a friend.',
  enthusiastic: 'Sound upbeat and energetic.',
}

const LANGUAGE_LINE: Record<AssistantLanguage, string> = {
  both: 'Reply in the language the visitor uses (Bangla or English).',
  en: 'Always reply in English.',
  bn: 'Always reply in Bangla (বাংলা), keeping names and links as they are.',
}

export function isAssistantGoal(value: unknown): value is AssistantGoal {
  return ASSISTANT_GOALS.some((goal) => goal.id === value)
}

export function isAssistantLanguage(value: unknown): value is AssistantLanguage {
  return ASSISTANT_LANGUAGES.some((language) => language.id === value)
}

export function personaPrompt(input: {
  businessName: string
  service: AssistantService
  tone: string
  goals: AssistantGoal[]
  note?: string
  language: AssistantLanguage
}): string {
  const goals = ASSISTANT_GOALS.filter((goal) => input.goals.includes(goal.id)).map((goal) => `- ${goal.line}`)
  const note = (input.note ?? '').trim()
  return [
    `You are the AI assistant for ${input.businessName}.`,
    ROLE[input.service],
    TONE_LINE[input.tone] ?? TONE_LINE.friendly,
    goals.length ? ['What you do:', ...goals].join('\n') : null,
    note ? `From the business: ${note}` : null,
    'Use only what the business has told you. If you do not know something, say so and offer to connect them with the team.',
    'Never invent prices, policies or availability.',
    LANGUAGE_LINE[input.language],
  ]
    .filter(Boolean)
    .join('\n')
}

export function personaFirstMessage(businessName: string, service: AssistantService, language: AssistantLanguage): string {
  if (language === 'bn') return `হ্যালো! ${businessName}-এ স্বাগতম। কীভাবে সাহায্য করতে পারি?`
  if (service === 'tour') return `Hi! Let me show you around ${businessName}.`
  if (service === 'form') return `Hi! A few quick questions and ${businessName} will get back to you.`
  return `Hi! Welcome to ${businessName}. How can I help you today?`
}
