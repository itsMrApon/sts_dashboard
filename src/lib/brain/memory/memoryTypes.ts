/**
 * Brain → Memory: shared names for areas, kinds, sources and statuses. Safe to import on the
 * client (no server code here).
 */

export const MEMORY_AREAS = ['sales', 'support', 'marketing', 'finance', 'ops'] as const
export type MemoryArea = (typeof MEMORY_AREAS)[number]

export const MEMORY_KINDS = ['fact', 'policy', 'decision', 'insight', 'person'] as const
export type MemoryKind = (typeof MEMORY_KINDS)[number]

export const MEMORY_SOURCES = ['conversation', 'call', 'meeting', 'website', 'manual'] as const
export type MemorySource = (typeof MEMORY_SOURCES)[number]

export type MemoryStatus = 'SUGGESTED' | 'APPROVED' | 'ARCHIVED'

export const MEMORY_AREA_LABEL: Record<MemoryArea, string> = {
  sales: 'Sales',
  support: 'Support',
  marketing: 'Marketing',
  finance: 'Finance',
  ops: 'Operations',
}

export const MEMORY_SOURCE_LABEL: Record<MemorySource, string> = {
  conversation: 'Chats and email',
  call: 'Calls',
  meeting: 'Meetings',
  website: 'Website',
  manual: 'You',
}

export const MEMORY_TITLE_MAX = 120
export const MEMORY_TEXT_MAX = 600

export function isMemoryArea(value: unknown): value is MemoryArea {
  return typeof value === 'string' && (MEMORY_AREAS as readonly string[]).includes(value)
}

export function isMemoryKind(value: unknown): value is MemoryKind {
  return typeof value === 'string' && (MEMORY_KINDS as readonly string[]).includes(value)
}

/** One memory as the Memory page shows it. */
export type MemoryView = {
  id: string
  area: MemoryArea
  kind: MemoryKind
  title: string
  text: string
  source: MemorySource
  sourceLabel: string | null
  personEmail: string | null
  status: MemoryStatus
  /** The title of the kept memory this one would replace. */
  replacesTitle: string | null
  at: string
}
