/** The parts of the business brain, each with its own editor under /ai-agents/brain. */
export type BrainPartId = 'menu' | 'docs' | 'links' | 'live' | 'contact' | 'reviews'

export const BRAIN_PARTS: { id: BrainPartId; label: string; hint: string; href: string }[] = [
  { id: 'menu', label: 'Menu', hint: 'products and services, with order links', href: '/ai-agents/brain/menu' },
  { id: 'docs', label: 'Docs', hint: 'forms and PDFs customers need', href: '/ai-agents/brain/docs' },
  { id: 'links', label: 'Links', hint: 'social accounts and link-in-bio', href: '/ai-agents/brain/links' },
  { id: 'live', label: 'Live', hint: 'upcoming webinars from Projects', href: '/ai-agents/brain/live' },
  { id: 'contact', label: 'Contact', hint: 'phone, WhatsApp, map, hours and badges', href: '/ai-agents/brain/contact' },
  { id: 'reviews', label: 'Reviews', hint: 'what customers wrote, and asking for more', href: '/ai-agents/brain/reviews' },
]

export function isBrainPart(value: unknown): value is BrainPartId {
  return typeof value === 'string' && BRAIN_PARTS.some((part) => part.id === value)
}
