'use client'

import { useEffect, useState, useTransition } from 'react'
import { setBusinessRegion } from '@/actions/region'
import { REGIONS, regionFromTimezone, type Region } from '@/lib/region/regions'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

/** Services → Connection: where the customers on your website and support chats are. */
export function BusinessRegionCard({ value }: { value: Region | null }) {
  const [region, setRegion] = useState<Region | null>(value)
  const [guess, setGuess] = useState<Region | null>(null)
  const [busy, startBusy] = useTransition()

  // Read after mount: the server doesn't know the browser's timezone.
  useEffect(() => setGuess(regionFromTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone)), [])

  const pick = (next: Region) =>
    startBusy(async () => {
      const before = region
      setRegion(next)
      const result = await setBusinessRegion(next).catch(() => ({ ok: false as const, error: 'Could not save. Please try again.' }))
      if (result.ok) return void toast.success('Saved')
      setRegion(before)
      toast.error(result.error)
    })

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Where most of your customers are" className="flex flex-wrap gap-2">
        {REGIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={region === item.id}
            disabled={busy}
            onClick={() => pick(item.id)}
            className={cn(
              'border-border hover:bg-muted rounded-full border px-3 py-1.5 text-xs transition-colors disabled:opacity-60',
              region === item.id && 'border-foreground bg-foreground text-background hover:bg-foreground',
            )}
          >
            {item.label}
            {!region && guess === item.id ? ' · suggested' : ''}
          </button>
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        For your website and all your projects. Outside the Americas, buyers type their WhatsApp number with its country code. All
        regions use the same server for now.
      </p>
    </div>
  )
}
