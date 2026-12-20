'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import Riffle from '@/components/ui/hairline-riffle'

/** The folders, front of the tray first. Each one opens a Lead section. */
const FOLDERS = [
  { key: 'LIST', label: 'List', hint: 'every lead, scored, with its case file', href: '/lead/list' },
  { key: 'AUTOMATION', label: 'Automation', hint: 'find the best leads and act on them', href: '/lead/automation' },
  { key: 'CALENDAR', label: 'Calendar', hint: 'outreach, meetings and follow-ups', href: '/lead/calendar' },
  { key: 'APPS', label: 'Import', hint: 'bring leads in from Google Maps, n8n, Fathom, files and your own apps', href: '/lead/import' },
] as const
type Folder = (typeof FOLDERS)[number]

/**
 * /lead: a tray of folders, one per Lead section. Hover pulls a folder up, a click opens its page.
 * Where leads come in from (n8n, Fathom, Maps, files, Twenty, listmonk, Mautic) is Lead → Import.
 */
export function LeadIntel() {
  const router = useRouter()
  const [pulled, setPulled] = useState<Folder | null>(null)

  return (
    <div className="flex h-full min-h-0 flex-col items-center overflow-y-auto overscroll-contain pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div className="flex w-full max-w-xl flex-col items-center">
        <Riffle
          pageKeys
          aria-label="Lead sections, as folders. Hover or use the arrow keys to pull one, then click or press Enter to open it."
          labels={FOLDERS.map((f) => f.label)}
          className="text-foreground w-full max-w-[min(28rem,50dvh)]"
          onRead={(text) => {
            const n = Number(text)
            setPulled(Number.isInteger(n) && n >= 1 ? (FOLDERS[n - 1] ?? null) : null)
          }}
          onPick={(card) => {
            const folder = FOLDERS[card - 1]
            if (folder) router.push(folder.href)
          }}
        />

        <p className="text-muted-foreground -mt-2 min-h-5 text-center text-sm" aria-hidden="true">
          {pulled ? (
            <>
              <span className="text-foreground font-medium">{pulled.label}</span> · {pulled.hint}
            </>
          ) : (
            'Pull a folder to see what it opens'
          )}
        </p>

        {/* The same folders as buttons, for touch, keyboard and anyone who'd rather not hover. */}
        <ul className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Lead sections">
          {FOLDERS.map((folder) => (
            <li key={folder.key}>
              <button
                type="button"
                onClick={() => router.push(folder.href)}
                onMouseEnter={() => setPulled(folder)}
                className={cn(
                  'border-border bg-background hover:bg-muted inline-flex h-9 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors',
                  'focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
                  pulled?.key === folder.key && 'border-foreground/40',
                )}
              >
                {folder.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
