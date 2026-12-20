/** Lead page → Their history. Client-safe (dates are ISO strings). */

export type LeadHistoryChat = {
  conversationId: string
  kind: 'email' | 'whatsapp' | 'project'
  /** "Email", "WhatsApp" or the project's title. */
  label: string
  preview: string
  lastFrom: 'them' | 'ai' | 'you'
  count: number
  at: string | null
}

export type LeadHistoryProject = {
  webinarId: string
  title: string
  slug: string | null
  joined: string | null
  /** Where they got in the project's own pipeline ("Registered", "Attended"…), if they joined it. */
  stage: string | null
  order: { status: string; paidCents: number; totalCents: number; currency: string } | null
}

export type LeadHistoryMemory = { id: string; title: string; text: string; source: string | null }

export type LeadHistory = {
  chats: LeadHistoryChat[]
  projects: LeadHistoryProject[]
  memories: LeadHistoryMemory[]
  /** Notes about them waiting in Brain → Memory. */
  suggestedMemories: number
}
