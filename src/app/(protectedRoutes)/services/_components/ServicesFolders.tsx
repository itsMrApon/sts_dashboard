'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import Riffle from '@/components/ui/hairline-riffle'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import { ConnectAgentButton } from '@/components/agent/ConnectAgentButton'
import { STS_CLI_VERSION } from '@/lib/social/library/buildPrompt'

export type HubStatus = { label: string; on: boolean }

/** The command that asks: connect the AI agent, set up the website, or both. */
const SETUP_COMMAND = `npx --yes @sts-ai/cli@${STS_CLI_VERSION} init`

export type ServiceKey = 'chat' | 'speak' | 'form' | 'wizard'

/** The folders, front of the tray first: one per AI website service. */
const FOLDERS: { key: ServiceKey; label: string; hint: string; href: string }[] = [
  { key: 'chat', label: 'Chat AI', hint: 'text chat in your own chat box', href: '/services/chat' },
  { key: 'speak', label: 'Voice AI', hint: 'real-time voice calls with your AI', href: '/services/speak' },
  { key: 'form', label: 'Form', hint: 'callback and lead form, your design', href: '/services/form' },
  { key: 'wizard', label: 'Tour', hint: 'voice-guided tour of your website', href: '/services/wizard' },
]

/**
 * /services: the same folder tray as /lead and /social, one folder per AI website service,
 * on a page that does not scroll, with Install over it.
 */
export function ServicesFolders({ status }: { status: Record<ServiceKey, HubStatus> }) {
  const router = useRouter()
  const [pulled, setPulled] = useState<ServiceKey | null>(null)
  const folder = FOLDERS.find((f) => f.key === pulled) ?? null
  const statusOf = (key: ServiceKey): HubStatus | null => status[key]

  return (
    <PageViewport bottomPad={16}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 justify-center">
          <ConnectAgentButton command={SETUP_COMMAND} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto overscroll-contain pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex w-full max-w-xl flex-col items-center">
            <Riffle
              pageKeys
              aria-label="Your website services, as folders. Hover or use the arrow keys to pull one, then click or press Enter to open it."
              labels={FOLDERS.map((f) => f.label)}
              className="text-foreground w-full max-w-[min(28rem,50dvh)]"
              onRead={(text) => {
                const n = Number(text)
                setPulled(Number.isInteger(n) && n >= 1 ? (FOLDERS[n - 1]?.key ?? null) : null)
              }}
              onPick={(card) => {
                const picked = FOLDERS[card - 1]
                if (picked) router.push(picked.href)
              }}
            />

            <p className="text-muted-foreground -mt-2 min-h-5 text-center text-sm" aria-hidden="true">
              {folder ? (
                <>
                  <span className="text-foreground font-medium">{folder.label}</span> · {folder.hint}
                  {statusOf(folder.key) ? ` · ${statusOf(folder.key)!.label}` : ''}
                </>
              ) : (
                'Pull a folder to see what it opens'
              )}
            </p>

            {/* The same folders as links, for touch and keyboard. */}
            <ul className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Website services">
              {FOLDERS.map((f) => {
                const s = statusOf(f.key)
                return (
                  <li key={f.key}>
                    <Link
                      href={f.href}
                      onMouseEnter={() => setPulled(f.key)}
                      className={cn(
                        'border-border bg-background hover:bg-muted inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors',
                        'focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
                        pulled === f.key && 'border-foreground/40',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn('size-1.5 rounded-full', !s || s.on ? 'bg-emerald-500' : 'bg-muted-foreground/40')}
                      />
                      {f.label}
                      {s ? <span className="sr-only"> ({s.label})</span> : null}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </div>
    </PageViewport>
  )
}
