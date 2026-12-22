import 'server-only'
import { loadProjectLeadRows } from '@/lib/leads/projectLink/leadProjectLink'
import { cleanLeadSources } from '@/lib/leads/projectLink/leadFit'
import {
  CtaTypeEnum,
  OfferPriceKind,
  OrderModeKind,
  WebinarKind,
  type OfferPrice,
  type Prisma,
} from '@prisma/client'
import { stripe } from '@/lib/stripe'
import { prismaClient } from '@/lib/prismaClient'
import { formatMinor, isCurrencyCode, maxCharge, minCharge } from '@/lib/money/currency'
import { userCanGoLive } from '@/lib/billing/paidAccess'
import type { WebinarLinkVariant } from '@/lib/webinarLinkVariants'
import { primaryOfferLink } from './offerLinks'
import { publicBaseUrl } from './publicBaseUrl'
import { pickDefaultPrice } from './offerSummary'
import {
  AI_SERVICES,
  ORDER_MODE_KINDS,
  MAX_BALANCE_DAYS,
  readAiAssistantConfig,
  type OfferKindInput,
  type OfferPricingInput,
  type OfferSettingsView,
  type OrderModesInput,
} from './offerTypes'
import { agentVisibleTo } from '@/lib/agents/agentVisibility'

// ---------------------------------------------------------------------------
// Kind + legacy link fields
// ---------------------------------------------------------------------------

export function toWebinarKind(kind: OfferKindInput): WebinarKind {
  return kind === 'PRODUCT' ? WebinarKind.PRODUCT : WebinarKind.PROJECT
}

export function toOfferKind(kind: WebinarKind): OfferKindInput {
  return kind === WebinarKind.PRODUCT ? 'PRODUCT' : 'WEBINAR'
}

/**
 * The public pages still read `linkVariants` / `ctaType` until they move to /o/[slug] (step 3).
 * Reverse of the backfill mapping. DIRECT_PAY has no legacy page.
 */
export function legacyLinkFields(
  kind: WebinarKind,
  modes: OrderModesInput,
): { linkVariants: WebinarLinkVariant[]; ctaType: CtaTypeEnum } {
  const variants: WebinarLinkVariant[] = []
  if (modes.AI_ASSISTANT) variants.push(kind === WebinarKind.PRODUCT ? 'PRODUCT_BOOK_A_CALL' : 'PROJECT_BOOK_A_CALL')
  if (modes.INSTANT_CHECKOUT) variants.push('PRODUCT_BUY_NOW')
  if (modes.LIVE_HOST) variants.push('PROJECT_BUY_NOW')
  // The live session always sells with Buy now; Book a call only remains for AI-only offers.
  return {
    linkVariants: variants,
    ctaType: modes.AI_ASSISTANT && !modes.LIVE_HOST ? CtaTypeEnum.BOOK_A_CALL : CtaTypeEnum.BUY_NOW,
  }
}

export function defaultOrderModes(kind: OfferKindInput, hasAgent: boolean): OrderModesInput {
  return {
    INSTANT_CHECKOUT: true,
    AI_ASSISTANT: kind === 'PRODUCT' && hasAgent,
    LIVE_HOST: kind === 'WEBINAR',
    DIRECT_PAY: false,
  }
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

/** Same visibility as getLiveKitAgents: see agentVisibility. Re-exported for existing callers. */
export { agentVisibleTo }

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

function isValidAmount(cents: number, currency: string): boolean {
  return Number.isInteger(cents) && cents >= minCharge(currency) && cents <= maxCharge(currency)
}

export function validatePricing(input: OfferPricingInput): string | null {
  const { currency } = input
  if (!isCurrencyCode(currency)) return 'That price has no currency'
  const min = formatMinor(minCharge(currency), currency)
  const range = `between ${min} and ${formatMinor(maxCharge(currency), currency)}`
  if (!isValidAmount(input.amountCents, currency)) return `Price must be ${range}`
  if (input.billing === 'MONTHLY' && (input.deposit.enabled || input.monthlyOption.enabled)) {
    return 'Deposit and a monthly option only apply to one-time prices'
  }
  if (input.deposit.enabled) {
    if (!isValidAmount(input.deposit.depositCents, currency) || input.deposit.depositCents >= input.amountCents) {
      return `Deposit must be at least ${min} and less than the full price`
    }
    const days = input.deposit.balanceDueDays
    if (!Number.isInteger(days) || days < 1 || days > MAX_BALANCE_DAYS) {
      return `Balance due must be 1 to ${MAX_BALANCE_DAYS} days`
    }
  }
  if (input.monthlyOption.enabled && !isValidAmount(input.monthlyOption.amountCents, currency)) {
    return `Monthly option must be ${range}`
  }
  return null
}

type PriceRow = Pick<
  OfferPrice,
  'id' | 'kind' | 'amountCents' | 'currency' | 'depositCents' | 'balanceDueDays' | 'stripePriceId' | 'stripeProductId' | 'isDefault' | 'active'
>

/** The buyer-facing default (what "Buy now" charges today). Shared with the client-safe summary. */
export { pickDefaultPrice }

function pricingFromRows(prices: PriceRow[]): OfferPricingInput & { legacyPriceUnsynced: boolean } {
  const main = pickDefaultPrice(prices)
  const deposit = prices.find((price) => price.active && price.kind === OfferPriceKind.DEPOSIT)
  const monthlyOption = prices.find(
    (price) => price.active && price.kind === OfferPriceKind.MONTHLY && price.id !== main?.id,
  )
  const amountCents = main?.amountCents ?? 0
  return {
    currency: main?.currency ?? 'usd',
    billing: main?.kind === OfferPriceKind.MONTHLY ? 'MONTHLY' : 'ONE_TIME',
    amountCents,
    deposit: {
      enabled: !!deposit,
      depositCents: deposit?.depositCents ?? Math.round(amountCents / 4),
      balanceDueDays: deposit?.balanceDueDays ?? 14,
    },
    stripe: main?.stripePriceId && main.stripeProductId ? { priceId: main.stripePriceId, productId: main.stripeProductId } : null,
    monthlyOption: {
      enabled: !!monthlyOption,
      amountCents: monthlyOption?.amountCents ?? 0,
      stripe:
        monthlyOption?.stripePriceId && monthlyOption.stripeProductId
          ? { priceId: monthlyOption.stripePriceId, productId: monthlyOption.stripeProductId }
          : null,
    },
    legacyPriceUnsynced: !!main && main.amountCents == null,
  }
}

/**
 * Prices migrated from the old single Stripe price have no amount yet. Read it once from the
 * creator's connected account and store it, so the settings page and checkout use our own amount.
 */
async function syncLegacyPriceAmount(price: PriceRow, stripeAccount: string | null): Promise<void> {
  if (price.amountCents != null || !price.stripePriceId || !stripeAccount) return
  try {
    const stripePrice = await stripe.prices.retrieve(price.stripePriceId, {}, { stripeAccount })
    if (stripePrice.unit_amount == null) return
    const monthly = stripePrice.recurring?.interval === 'month'
    await prismaClient.offerPrice.update({
      where: { id: price.id },
      data: {
        amountCents: stripePrice.unit_amount,
        currency: stripePrice.currency,
        kind: monthly ? OfferPriceKind.MONTHLY : OfferPriceKind.ONE_TIME,
      },
    })
  } catch (error) {
    console.warn('[offerSettings] legacy price sync failed', error instanceof Error ? error.message : error)
  }
}

/**
 * One row per kind; rows that are switched off are deactivated (not deleted) so past orders
 * keep their price reference.
 */
export async function writePricing(webinarId: string, input: OfferPricingInput): Promise<void> {
  const existing = await prismaClient.offerPrice.findMany({ where: { webinarId }, orderBy: { createdAt: 'asc' } })
  const byKind = (kind: OfferPriceKind) => existing.find((price) => price.kind === kind)

  const mainKind = input.billing === 'MONTHLY' ? OfferPriceKind.MONTHLY : OfferPriceKind.ONE_TIME
  const wanted: Array<{ kind: OfferPriceKind; data: Prisma.OfferPriceUncheckedCreateInput }> = [
    {
      kind: mainKind,
      data: {
        webinarId,
        kind: mainKind,
        amountCents: input.amountCents,
        currency: input.currency,
        isDefault: true,
        sortOrder: 0,
        stripePriceId: input.stripe?.priceId ?? null,
        stripeProductId: input.stripe?.productId ?? null,
      },
    },
  ]
  if (input.deposit.enabled) {
    wanted.push({
      kind: OfferPriceKind.DEPOSIT,
      data: {
        webinarId,
        kind: OfferPriceKind.DEPOSIT,
        amountCents: input.amountCents,
        depositCents: input.deposit.depositCents,
        balanceDueDays: input.deposit.balanceDueDays,
        currency: input.currency,
        sortOrder: 1,
      },
    })
  }
  if (input.monthlyOption.enabled) {
    wanted.push({
      kind: OfferPriceKind.MONTHLY,
      data: {
        webinarId,
        kind: OfferPriceKind.MONTHLY,
        amountCents: input.monthlyOption.amountCents,
        currency: input.currency,
        sortOrder: 2,
        stripePriceId: input.monthlyOption.stripe?.priceId ?? null,
        stripeProductId: input.monthlyOption.stripe?.productId ?? null,
      },
    })
  }

  const wantedKinds = new Set(wanted.map((item) => item.kind))
  const ops: Prisma.PrismaPromise<unknown>[] = []
  for (const item of wanted) {
    const current = byKind(item.kind)
    // The row keeps the Stripe price it was picked from (null for an amount typed in the app).
    const data = {
      ...item.data,
      active: true,
      isDefault: item.data.isDefault ?? false,
      stripePriceId: item.data.stripePriceId ?? null,
      stripeProductId: item.data.stripeProductId ?? null,
    }
    ops.push(
      current
        ? prismaClient.offerPrice.update({ where: { id: current.id }, data })
        : prismaClient.offerPrice.create({ data }),
    )
  }
  for (const price of existing) {
    if (!wantedKinds.has(price.kind) && (price.active || price.isDefault)) {
      ops.push(prismaClient.offerPrice.update({ where: { id: price.id }, data: { active: false, isDefault: false } }))
    }
  }
  await prismaClient.$transaction(ops)
}

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

export async function getOfferSettingsForOwner(webinarId: string, userId: string): Promise<OfferSettingsView | null> {
  const load = () =>
    prismaClient.webinar.findFirst({
      where: { id: webinarId, presenterId: userId, deletedAt: null },
      include: {
        prices: { orderBy: { sortOrder: 'asc' } },
        orderModes: true,
        presenter: { select: { stripeConnectId: true, subscription: true } },
        publishProducts: { select: { publishProfileId: true } },
      },
    })

  let webinar = await load()
  if (!webinar) return null

  const legacy = webinar.prices.find((price) => price.amountCents == null && price.stripePriceId)
  if (legacy) {
    await syncLegacyPriceAmount(legacy, webinar.presenter.stripeConnectId)
    webinar = (await load()) ?? webinar
  }

  const [agents, business, orders, paidTotals, tour, leadLinks] = await Promise.all([
    prismaClient.liveKitAgent.findMany({
      where: agentVisibleTo(userId),
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' },
    }),
    prismaClient.workspace.findUnique({ where: { userId }, select: { publishProfileId: true } }),
    // Abandoned checkouts (PENDING) are listed too: they are warm leads.
    prismaClient.order.findMany({
      where: { webinarId, userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        status: true,
        orderMode: true,
        source: true,
        currency: true,
        amountTotalCents: true,
        amountPaidCents: true,
        createdAt: true,
        offerPrice: { select: { kind: true } },
        contact: { select: { name: true, email: true, phone: true } },
      },
    }),
    // Totals cover every paid order, not just the ones listed.
    prismaClient.order.groupBy({
      by: ['currency', 'status'],
      where: { webinarId, userId, status: { in: ['PAID', 'DEPOSIT_PAID'] } },
      _count: { _all: true },
      _sum: { amountPaidCents: true, amountTotalCents: true },
    }),
    prismaClient.voiceWizard.findUnique({ where: { webinarId }, select: { isPublished: true, steps: true } }),
    loadProjectLeadRows(userId, webinarId).catch(() => []),
  ])
  const totals = new Map<string, { currency: string; collectedCents: number; balanceDueCents: number }>()
  for (const row of paidTotals) {
    const total = totals.get(row.currency) ?? { currency: row.currency, collectedCents: 0, balanceDueCents: 0 }
    const paid = row._sum.amountPaidCents ?? 0
    total.collectedCents += paid
    if (row.status === 'DEPOSIT_PAID') total.balanceDueCents += Math.max(0, (row._sum.amountTotalCents ?? 0) - paid)
    totals.set(row.currency, total)
  }

  const modes = Object.fromEntries(
    ORDER_MODE_KINDS.map((kind) => [kind, webinar.orderModes.find((mode) => mode.kind === kind)?.enabled ?? false]),
  ) as OrderModesInput
  const aiMode = webinar.orderModes.find((mode) => mode.kind === OrderModeKind.AI_ASSISTANT)
  const aiConfig = readAiAssistantConfig(aiMode?.config)
  const baseUrl = publicBaseUrl()

  return {
    id: webinar.id,
    title: webinar.title,
    description: webinar.description ?? '',
    kind: toOfferKind(webinar.kind),
    startTime: webinar.startTime.toISOString(),
    thumbnail: webinar.thumbnail ?? null,
    slug: webinar.slug,
    pricing: pricingFromRows(webinar.prices),
    modes,
    aiServices: aiConfig.services.length ? aiConfig.services : [...AI_SERVICES],
    livekitAgentId: webinar.livekitAgentId,
    tour: {
      status: tour ? (tour.isPublished ? 'published' : 'draft') : 'none',
      steps: Array.isArray(tour?.steps) ? tour.steps.length : 0,
    },
    agents,
    leadFit: { sources: cleanLeadSources(webinar.leadSources), categories: webinar.leadCategories },
    leadLinks,
    hasBusiness: !!business?.publishProfileId,
    onBusiness:
      !!business?.publishProfileId &&
      webinar.publishProducts.some((link) => link.publishProfileId === business.publishProfileId),
    stripeConnected: !!webinar.presenter.stripeConnectId,
    hasPaidAccess: webinar.presenter.subscription || (await userCanGoLive(userId)),
    // One link to hand out: a webinar's Live link, a product's Share (or pay) link. Never both.
    shareLinks: [primaryOfferLink({ kind: webinar.kind === 'PRODUCT' ? 'PRODUCT' : 'PROJECT', slug: webinar.slug }, modes, baseUrl)].filter(
      (link): link is NonNullable<typeof link> => link !== null,
    ),
    orders: orders.map((order) => ({
      id: order.id,
      status: order.status,
      way: order.orderMode,
      priceKind: order.offerPrice?.kind ?? null,
      source: order.source,
      currency: order.currency,
      amountTotalCents: order.amountTotalCents,
      amountPaidCents: order.amountPaidCents,
      createdAt: order.createdAt.toISOString(),
      buyer: order.contact ? (order.contact.name ?? order.contact.email ?? order.contact.phone) : null,
    })),
    orderSummary: {
      paidCount: paidTotals.reduce((sum, row) => sum + row._count._all, 0),
      totals: [...totals.values()],
    },
  }
}
