'use client'

import Link from 'next/link'
import { useSyncExternalStore, type ReactNode } from 'react'
import { SetupLinks } from '@/components/integrations/SetupLinks'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import {
  Component as DevToolLandingPage,
  type DemoLine,
  type FeatureCard,
  type PromptTab,
  type PromptTabId,
} from '@/components/ui/dev-tool-landing-page'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'

/**
 * The look every integration page shares (partner apps and lead sources): a header, a hero with a
 * three-step walkthrough beside a copyable prompt, three cards that hold the form, and a borderless
 * "Where to get it" box. Pages pass content; this file owns the styling so they can't drift apart.
 * The page is always dark, so it carries the `dark` theme: app controls inside a card (switches,
 * selects) use the dark tokens in light mode too, and plain controls instead of the comic ones.
 */

/** Dark, borderless text field used inside the cards. */
export const landingFieldClass =
  'h-9 w-full max-w-md rounded-md bg-[#0d0d0f] px-3 font-mono text-xs text-zinc-300 outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-zinc-700'

export const landingButton = {
  /** The main action in a card (Connect). */
  primary: 'rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 disabled:opacity-40',
  /** Small light action beside others (Open assistant, Import contacts). */
  light: 'rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40',
  secondary: 'rounded-lg bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40',
  danger: 'rounded-lg bg-zinc-900 px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 disabled:opacity-40',
}

/** The header's right-hand link or button. */
export const landingHeaderAction = 'inline-flex items-center gap-2 text-sm text-zinc-400 transition-colors hover:text-zinc-100'

/** A small label above a field in a card. */
export function LandingField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-[11px] font-medium tracking-wide text-zinc-500 uppercase">
        {label}
      </label>
      {children}
    </div>
  )
}

const FALLBACK_ORIGIN = 'http://localhost:3000'
const subscribeNoop = () => () => {}

/** This app's origin for prompts and redirect addresses; a fixed one until hydration so the HTML matches. */
export function useAppOrigin(): string {
  return useSyncExternalStore(subscribeNoop, () => window.location.origin, () => FALLBACK_ORIGIN)
}

export function textToDemoLines(source: string): DemoLine[] {
  return source.split('\n').slice(0, 28).map((text, index) => {
    const num = index + 1
    if (!text.trim()) return { num, type: 'empty' as const }
    if (text.startsWith('#') || text.startsWith('//')) {
      return { num, type: 'comment' as const, text }
    }
    return {
      num,
      type: 'code' as const,
      tokens: [{ text, className: 'text-zinc-300' }],
    }
  })
}

export type StepPrompt = { id: PromptTabId; label: string; fileName: string; text: string }

/** Prompt text per walkthrough step (1, 2, 3) → the tabs the code window shows. */
export function toPromptTabs(byStep: Record<number, StepPrompt[]>): Record<number, PromptTab[]> {
  return Object.fromEntries(
    Object.entries(byStep).map(([step, prompts]) => [
      step,
      prompts.map((prompt) => ({
        id: prompt.id,
        label: prompt.label,
        fileName: prompt.fileName,
        copyValue: prompt.text,
        lines: textToDemoLines(prompt.text),
      })),
    ]),
  )
}

type Props = {
  /** Shown in the middle of the header. */
  label: string
  backLabel: string
  backHref?: string
  /** The header's right side: "Assistant", "Lead → Import", … */
  headerAction?: ReactNode
  badge: string
  heroTitle?: string
  heroDescription: string
  /** What each walkthrough step says, by step number 1–3. */
  explanations: Record<number, string>
  promptTabsByStep: Record<number, PromptTab[]>
  defaultPromptTab?: PromptTabId
  defaultStep?: number
  featuresTitle?: string
  featuresDescription: string
  features: FeatureCard[]
  setup?: { links: IntegrationSetupLink[]; note?: string } | null
}

export function IntegrationLanding({
  label,
  backLabel,
  backHref = '/integrations',
  headerAction,
  badge,
  heroTitle = 'Zero-config previews.',
  heroDescription,
  explanations,
  promptTabsByStep,
  defaultPromptTab = 'cursor',
  defaultStep = 1,
  featuresTitle = 'Engineered for constraints.',
  featuresDescription,
  features,
  setup,
}: Props) {
  return (
    <PageViewport scrollable>
      <div className="dark">
        <PlainControls>
          <DevToolLandingPage
            header={
              <div className="flex items-center justify-between gap-3 border-b border-zinc-800/50 px-6 py-4 md:px-12">
                <Link href={backHref} className={landingHeaderAction}>
                  {backLabel}
                </Link>
                <p className="text-sm font-medium text-zinc-200">{label}</p>
                {headerAction ?? <span aria-hidden className="w-16" />}
              </div>
            }
            badge={badge}
            heroTitle={heroTitle}
            heroDescription={heroDescription}
            walkthroughLabel="Walkthrough"
            explanations={explanations}
            walkthroughLines={[1, 2, 3]}
            promptTabsByStep={promptTabsByStep}
            defaultPromptTab={defaultPromptTab}
            defaultWalkthroughLine={defaultStep}
            featuresTitle={featuresTitle}
            featuresDescription={featuresDescription}
            features={features}
          />
          {setup && setup.links.length > 0 ? (
            <div className="bg-[#09090b] px-6 pb-12 md:px-12 lg:px-24">
              <SetupLinks
                links={setup.links}
                note={setup.note}
                className="mx-auto max-w-5xl rounded-2xl bg-[#111115] p-6 text-sm text-zinc-300"
              />
            </div>
          ) : null}
        </PlainControls>
      </div>
    </PageViewport>
  )
}
