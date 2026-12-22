'use client'

import { useEffect, useState, useTransition } from 'react'
import { setBusinessRegion } from '@/actions/region'
import { REGIONS, regionFromTimezone, type Region } from '@/lib/region/regions'
import { toast } from '@/lib/toast'

/** Services → Connection: where your customers are. Asked at onboarding; older accounts pick it here, once. */
export function BusinessRegionCard({ value }: { value: Region | null }) {
  const [region, setRegion] = useState<Region | null>(value)
  const [guess, setGuess] = useState<Region | null>(null)
  const [busy, startBusy] = useTransition()

  // Read after mount: the server doesn't know the browser's timezone.
  useEffect(() => setGuess(regionFromTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone)), [])

  const pick = (next: Region) =>
    startBusy(async () => {
      const result = await setBusinessRegion(next).catch(() => ({ ok: false as const, error: 'Could not save. Please try again.' }))
      if (!result.ok) return void toast.error(result.error)
      setRegion(next)
      toast.success('Saved')
    })

  if (region) {
    return (
      <div className="space-y-1">
        <p className="text-sm">{REGIONS.find((item) => item.id === region)?.label}</p>
        <p className="text-muted-foreground text-xs">For your website and all your projects. It can&apos;t be changed.</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Where most of your customers are" className="flex flex-wrap gap-2">
        {REGIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={busy}
            onClick={() => pick(item.id)}
            className="border-border hover:bg-muted rounded-full border px-3 py-1.5 text-xs transition-colors disabled:opacity-60"
          >
            {item.label}
            {guess === item.id ? ' · suggested' : ''}
          </button>
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        For your website and all your projects. Outside the Americas, buyers type their WhatsApp number with its country code. Pick
        once: it can&apos;t be changed later.
      </p>
    </div>
  )
}
