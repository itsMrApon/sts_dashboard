'use client'

import { useMemo, type ReactNode } from 'react'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import { openMessages } from '@/components/messages/openMessages'
import { CHANNEL_GUIDES, channelPrompts, type ChannelKind } from '@/lib/integrations/channelGuides'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'
import { IntegrationLanding, landingHeaderAction, toPromptTabs } from './IntegrationLanding'

/**
 * Integrations → Channels (Telegram, Phone, WhatsApp, Instagram, Email) on the shared integration
 * page, like partner apps and lead sources: the walkthrough up top, then three cards that hold the
 * channel's forms. Each channel passes its cards; the words live in lib/integrations/channelGuides.
 */

/** The cards' hover glow, by accent. */
export const CARD_GLOW = {
  emerald: 'group-hover:shadow-[0_0_30px_-5px_rgba(52,211,153,0.15)]',
  amber: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,191,36,0.15)]',
  rose: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,113,133,0.15)]',
}

/** Content under a card's description: forms, status and actions. */
export function CardBody({ children }: { children: ReactNode }) {
  return <div className="mt-5 space-y-3 text-sm text-zinc-300">{children}</div>
}

/** A short warning inside a card (missing server keys, a failed send…). */
export function CardWarning({ children, tone = 'amber' }: { children: ReactNode; tone?: 'amber' | 'rose' | 'emerald' }) {
  const toneClass = {
    amber: 'bg-amber-500/10 text-amber-200',
    rose: 'bg-rose-500/10 text-rose-300',
    emerald: 'bg-emerald-500/10 text-emerald-300',
  }[tone]
  return <p className={`max-w-md rounded-lg px-3 py-2 text-xs leading-relaxed ${toneClass}`}>{children}</p>
}

/** Muted helper text under a field or action. */
export function CardHint({ children }: { children: ReactNode }) {
  return <p className="max-w-md text-xs leading-relaxed text-zinc-500">{children}</p>
}

export function ChannelLanding({
  kind,
  connected,
  features,
  setup,
}: {
  kind: ChannelKind
  /** Connected channels open on step 3 (try it); new ones on step 1. */
  connected: boolean
  features: FeatureCard[]
  setup?: { links: IntegrationSetupLink[]; note?: string } | null
}) {
  const guide = CHANNEL_GUIDES[kind]
  const promptTabsByStep = useMemo(() => toPromptTabs(channelPrompts(kind)), [kind])

  return (
    <IntegrationLanding
      label={guide.label}
      backLabel="All channels"
      headerAction={
        <button type="button" onClick={() => openMessages()} className={landingHeaderAction}>
          Messages
        </button>
      }
      badge={`${guide.label} channel`}
      heroDescription={guide.heroDescription}
      explanations={{ 1: guide.steps[0].walkthrough, 2: guide.steps[1].walkthrough, 3: guide.steps[2].walkthrough }}
      promptTabsByStep={promptTabsByStep}
      defaultPromptTab="universal"
      defaultStep={connected ? 3 : 1}
      featuresDescription={guide.featuresDescription}
      features={features}
      setup={setup}
    />
  )
}
