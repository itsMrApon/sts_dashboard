/**
 * Client-safe types and constants for offer settings (no Prisma runtime import, so client
 * components can use them).
 */

import type { ProjectLeadRow } from '@/lib/leads/projectLink/linkTypes'
import type { OfferShareLink } from './offerLinks'

export const ORDER_MODE_KINDS = ['INSTANT_CHECKOUT', 'AI_ASSISTANT', 'LIVE_HOST', 'DIRECT_PAY'] as const
export type OrderModeKey = (typeof ORDER_MODE_KINDS)[number]
export type OrderModesInput = Record<OrderModeKey, boolean>

export const AI_SERVICES = ['CHAT', 'SPEAK', 'WIZARD'] as const
export type AiService = (typeof AI_SERVICES)[number]

/** How the three AI panels are laid out on the share page (and listed in settings). */
export const AI_SERVICE_ORDER: readonly AiService[] = ['CHAT', 'WIZARD', 'SPEAK']
export const AI_SERVICE_LABEL: Record<AiService, string> = { CHAT: 'Chat', WIZARD: 'Guided tour', SPEAK: 'Voice' }

/**
 * AI sales assistant settings, stored on the AI_ASSISTANT order mode's `config`. One agent
 * (the offer's `livekitAgentId`) answers on Chat and Voice; the Guided tour is the offer's own.
 */
export type AiAssistantConfig = { services: AiService[] }

/** Reads the stored config. Offers saved before services were picked get all three. */
export function readAiAssistantConfig(config: unknown): AiAssistantConfig {
  const raw = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>
  const services = Array.isArray(raw.services)
    ? AI_SERVICES.filter((service) => (raw.services as unknown[]).includes(service))
    : [...AI_SERVICES]
  return { services }
}

export type OfferKindInput = 'PRODUCT' | 'WEBINAR'

export const MAX_BALANCE_DAYS = 90

/** A price in the creator's Stripe catalog (their connected account). */
export type StripePriceRef = { priceId: string; productId: string }

export type OfferPricingInput = {
  /** Lowercase ISO code, from the picked Stripe price. Amounts are in its smallest unit. */
  currency: string
  billing: 'ONE_TIME' | 'MONTHLY'
  amountCents: number
  /** The Stripe price this amount comes from (picked in Price). Null = an amount typed in the app. */
  stripe?: StripePriceRef | null
  deposit: { enabled: boolean; depositCents: number; balanceDueDays: number }
  monthlyOption: { enabled: boolean; amountCents: number; stripe?: StripePriceRef | null }
}

export type OfferSettingsView = {
  id: string
  title: string
  description: string
  kind: OfferKindInput
  /** ISO string */
  startTime: string
  slug: string | null
  /** Card and share-page image (a link). */
  thumbnail: string | null
  pricing: OfferPricingInput & { legacyPriceUnsynced: boolean }
  modes: OrderModesInput
  aiServices: AiService[]
  /** The agent that answers on Chat and Voice. */
  livekitAgentId: string | null
  /** This offer's own guided tour: buyers only see it once it's published. */
  tour: { status: 'published' | 'draft' | 'none'; steps: number }
  agents: { id: string; name: string }[]
  hasBusiness: boolean
  onBusiness: boolean
  stripeConnected: boolean
  hasPaidAccess: boolean
  shareLinks: OfferShareLink[]
  orders: OfferOrderRow[]
  /** Totals per currency: a project whose price changed currency has sales in both. */
  orderSummary: { paidCount: number; totals: { currency: string; collectedCents: number; balanceDueCents: number }[] }
  /** Suggest for leads: lead source keys (maps, meeting…) and business types. */
  leadFit: { sources: string[]; categories: string[] }
  /** Leads sent this project's link from their lead page (newest first). */
  leadLinks: ProjectLeadRow[]
}

export type OfferOrderRow = {
  id: string
  status: 'PENDING' | 'DEPOSIT_PAID' | 'PAID' | 'REFUNDED' | 'FAILED' | 'CANCELED'
  way: OrderModeKey | null
  priceKind: 'ONE_TIME' | 'MONTHLY' | 'DEPOSIT' | null
  source: string | null
  currency: string
  amountTotalCents: number
  amountPaidCents: number
  /** ISO string */
  createdAt: string
  buyer: string | null
}

export const ORDER_MODE_COPY: Record<OrderModeKey, { title: string; description: string }> = {
  INSTANT_CHECKOUT: {
    title: 'Instant checkout',
    description: 'Buyer leaves their email or WhatsApp, picks a price, then pays on Stripe.',
  },
  AI_ASSISTANT: {
    title: 'AI sales assistant',
    description: 'On your share link: chat, guided tour and voice side by side, then Continue to payment.',
  },
  LIVE_HOST: {
    title: 'Live with you',
    description: 'Its own link: a waiting room counts down to your start time, then you go live and drop a Buy now button.',
  },
  DIRECT_PAY: {
    title: 'Direct pay link',
    description: 'Straight to Stripe with no form. For your website or a quick payment link.',
  },
}
