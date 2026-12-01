'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import Riffle from '@/components/ui/hairline-riffle'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import { ConnectAgentButton } from '@/components/agent/ConnectAgentButton'

export type AgentsFolderKey = 'config' | 'assistants' | 'brain'
export type AgentsFolderStatus = { label: string; on: boolean }

/** The three folders, front of the tray first. */
const FOLDERS: {
  key: AgentsFolderKey
  label: string
  hint: string
  href: string
}[] = [
  {
    key: 'config',
    label: 'Config',
    hint: 'AI engine, voice and provider keys',
    href: '/ai-agents/config',
  },
  {
    key: 'assistants',
    label: 'Assistants',
    hint: 'one assistant per service, with its prompt',
    href: '/ai-agents/assistants',
  },
  {
    key: 'brain',
    label: 'Brain',
    hint: 'what every assistant knows about your business',
    href: '/ai-agents/brain',
  },
]

/** /ai-agents: the same folder tray as /services, /lead and /social, on a page that does not scroll, with Install over it. */
export function AgentsFolders({ status }: { status: Record<AgentsFolderKey, AgentsFolderStatus> }) {
  const router = useRouter()
  const [pulled, setPulled] = useState<AgentsFolderKey | null>(null)
  const folder = FOLDERS.find((f) => f.key === pulled) ?? null

  return (
    <PageViewport bottomPad={16}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 justify-center">
          <ConnectAgentButton />
        </div>
        <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto overscroll-contain pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex w-full max-w-xl flex-col items-center">
            <Riffle
              pageKeys
              aria-label="AI Agents, as folders. Hover or use the arrow keys to pull one, then click or press Enter to open it."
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
                  <span className="text-foreground font-medium">{folder.label}</span> · {folder.hint} · {status[folder.key].label}
                </>
              ) : (
                'Pull a folder to see what it opens'
              )}
            </p>

            {/* The same folders as links, for touch and keyboard. */}
            <ul className="mt-5 flex flex-wrap justify-center gap-2" aria-label="AI Agents sections">
              {FOLDERS.map((f) => (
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
                    <span aria-hidden="true" className={cn('size-1.5 rounded-full', status[f.key].on ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
                    {f.label}
                    <span className="sr-only"> ({status[f.key].label})</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </PageViewport>
  )
}
