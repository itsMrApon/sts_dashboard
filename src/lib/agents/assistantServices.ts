import type { ChatServiceConfig, FormServiceConfig, SpeakServiceConfig } from '@/lib/services/types'

/**
 * One assistant, one job: each /ai-agents assistant is a single prompt made for one place it
 * answers. Website services (Chat AI, Voice AI, Form, Tour) and message channels (WhatsApp, Email)
 * each link one assistant; every project gets its own assistant, made for it automatically. What
 * the business knows (offers, prices, answers) comes from the Brain at reply time, never from a
 * copy in each prompt. /services keeps only the looks, the on/off switch and website code.
 */
export const WEBSITE_SERVICES = ['chat', 'voice', 'form', 'tour'] as const
export const CHANNEL_SERVICES = ['whatsapp', 'email'] as const
/** The ones with one assistant slot per business (stored on ServiceConfig). */
export const SLOT_SERVICES = [...WEBSITE_SERVICES, ...CHANNEL_SERVICES] as const
export const ASSISTANT_SERVICES = [...SLOT_SERVICES, 'project'] as const
export type AssistantService = (typeof ASSISTANT_SERVICES)[number]
export type WebsiteService = (typeof WEBSITE_SERVICES)[number]
export type SlotService = (typeof SLOT_SERVICES)[number]
/** The assistants a creator makes by hand (project assistants are made with their project). */
export const CREATABLE_SERVICES = SLOT_SERVICES

export const ASSISTANT_SERVICE_META: Record<
  AssistantService,
  { label: string; noun: string; description: string; servicePath: string; kind: 'CHAT' | 'SPEAK' | 'FORM' | 'TOUR' | 'WHATSAPP' | 'EMAIL' | null }
> = {
  chat: {
    label: 'Chat AI',
    noun: 'chat assistant',
    description: 'Answers visitors in the chat box, in its own words and style.',
    servicePath: '/services/chat',
    kind: 'CHAT',
  },
  voice: {
    label: 'Voice AI',
    noun: 'voice assistant',
    description: 'Talks to callers in real time: greeting, pace and call length.',
    servicePath: '/services/speak',
    kind: 'SPEAK',
  },
  form: {
    label: 'Form',
    noun: 'form assistant',
    description: 'Builds and runs your lead form, one question at a time.',
    servicePath: '/services/form',
    kind: 'FORM',
  },
  tour: {
    label: 'Tour',
    noun: 'tour guide',
    description: 'Narrates the guided tour of your business, step by step.',
    servicePath: '/services/wizard',
    kind: 'TOUR',
  },
  whatsapp: {
    label: 'WhatsApp',
    noun: 'WhatsApp assistant',
    description: 'Answers people who message your WhatsApp number, short and plain.',
    servicePath: '/integrations/whatsapp',
    kind: 'WHATSAPP',
  },
  email: {
    label: 'Email',
    noun: 'email assistant',
    description: 'Drafts a reply to every email you receive; you check it and send it in Messages.',
    servicePath: '/social?inbox=1',
    kind: 'EMAIL',
  },
  project: {
    label: 'Project',
    noun: 'project assistant',
    description: 'Answers about one project only, on its page, calls, WhatsApp and email.',
    servicePath: '/projects',
    kind: null,
  },
}

export function isAssistantService(value: unknown): value is AssistantService {
  return typeof value === 'string' && (ASSISTANT_SERVICES as readonly string[]).includes(value)
}

export function isSlotService(value: unknown): value is SlotService {
  return typeof value === 'string' && (SLOT_SERVICES as readonly string[]).includes(value)
}

/**
 * An assistant runs only the one service it was made for. Classic assistants (no service, i.e. the
 * business room) run none: one shared assistant across services blurs every persona into one.
 */
export function canRunService(agentService: string | null | undefined, service: AssistantService): boolean {
  return agentService === service
}

/** Settings that stay on the service in /services (how it looks). Everything else is behaviour. */
export const LOOK_KEYS = {
  chat: ['accent'] satisfies (keyof ChatServiceConfig)[],
  voice: ['orbTheme', 'orbShape', 'callButtonLabel'] satisfies (keyof SpeakServiceConfig)[],
  form: ['accent', 'theme'] satisfies (keyof FormServiceConfig)[],
} as const

/** Splits a full service config into its look part and its behaviour part. */
export function splitServiceConfig<T extends object>(config: T, lookKeys: readonly string[]) {
  const look: Record<string, unknown> = {}
  const behaviour: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(config)) {
    if (lookKeys.includes(key)) look[key] = value
    else behaviour[key] = value
  }
  return { look: look as Partial<T>, behaviour: behaviour as Partial<T> }
}
