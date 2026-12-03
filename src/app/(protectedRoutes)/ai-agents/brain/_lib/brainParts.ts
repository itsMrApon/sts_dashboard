import type { MemoryArea } from '@/lib/brain/memory/memoryTypes'

/**
 * The Brain is split by department, the same five areas Memory files every note under. Each
 * department holds the website content it owns (Menu, Docs, Links…) plus its own notes, so every
 * assistant finds sales facts with sales, support facts with support, and so on.
 */
export type DepartmentId = MemoryArea

/** The website content a department edits. All of it is one site, saved and published together. */
export type DepartmentPart = 'menu' | 'live' | 'docs' | 'contact' | 'links' | 'reviews' | 'keyDates'

export type Department = {
  id: DepartmentId
  name: string
  color: string
  /** One line: what this department knows. */
  hint: string
  /** The same, short enough for its card on the map. */
  short: string
  /** What its assistants do with it, said in the popup. */
  uses: string
  parts: DepartmentPart[]
}

export const DEPARTMENTS: Department[] = [
  {
    id: 'sales',
    name: 'Sales',
    short: 'Offers, prices, live',
    color: '#6366F1',
    hint: 'What you sell, prices and live sessions',
    uses: 'Quotes your prices, recommends the right offer and sends order and join links.',
    parts: ['menu', 'live'],
  },
  {
    id: 'support',
    name: 'Support',
    short: 'Forms and contact',
    color: '#0EA5E9',
    hint: 'Forms customers need and how to reach you',
    uses: 'Answers how-to questions, shares the right form and tells people how to reach you.',
    parts: ['docs', 'contact'],
  },
  {
    id: 'marketing',
    name: 'Marketing',
    short: 'Socials and reviews',
    color: '#F43F5E',
    hint: 'Social accounts, media and reviews',
    uses: 'Points people to your socials and quotes what happy customers said.',
    parts: ['links', 'reviews'],
  },
  {
    id: 'finance',
    name: 'Finance',
    short: 'Fees, deadlines, promos',
    color: '#10B981',
    hint: 'Fees, deadlines, promos and payment rules',
    uses: 'Explains fees, payment rules and deadlines, and mentions promos that are running.',
    parts: ['keyDates'],
  },
  {
    id: 'ops',
    name: 'Operations',
    short: 'Hours, how you work',
    color: '#F59E0B',
    hint: 'How the business runs day to day',
    uses: 'Knows your hours, turnaround times and how work gets done, so it never over-promises.',
    parts: [],
  },
]

/** Chip labels on the map cards. */
export const PART_SHORT: Record<DepartmentPart, string> = {
  menu: 'Menu',
  live: 'Live',
  docs: 'Docs',
  contact: 'Contact',
  links: 'Links',
  reviews: 'Reviews',
  keyDates: 'Dates',
}

export const PART_LABEL: Record<DepartmentPart, string> = {
  menu: 'Menu',
  live: 'Live',
  docs: 'Docs',
  contact: 'Contact',
  links: 'Links',
  reviews: 'Reviews',
  keyDates: 'Deadlines & promos',
}

/** What can open over the Brain map: a department, or Memory (every department's inbox). */
export type BrainPopup = DepartmentId | 'memory'

export function isBrainPopup(value: unknown): value is BrainPopup {
  return value === 'memory' || DEPARTMENTS.some((department) => department.id === value)
}
