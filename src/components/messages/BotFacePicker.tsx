'use client'

import { useState } from 'react'
import { LiveOrbFace } from '@/components/ui/live-orb'
import { setBotFaceAction } from '@/actions/sts'
import { BOT_FACES, botFaceProps, type BotFace } from '@/lib/sts/botFace'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

/**
 * The three faces of the @sts bot. Saves on pick; `onPicked` lets the page show it at once.
 * `tone="onDark"` for onboarding's coloured cards.
 */
export function BotFacePicker({
  value,
  onPicked,
  tone = 'default',
  className,
}: {
  value: BotFace
  onPicked?: (face: BotFace) => void
  tone?: 'default' | 'onDark'
  className?: string
}) {
  const [face, setFace] = useState<BotFace>(value)
  const [saving, setSaving] = useState(false)

  async function pick(next: BotFace) {
    if (next === face || saving) return
    const before = face
    setFace(next)
    setSaving(true)
    const res = await setBotFaceAction(next).catch(() => ({ ok: false as const, error: 'Could not save the face.' }))
    setSaving(false)
    if (!res.ok) {
      setFace(before)
      toast.error(res.error)
      return
    }
    onPicked?.(next)
  }

  return (
    <div role="radiogroup" aria-label="Your bot's face" className={cn('flex gap-2', className)}>
      {BOT_FACES.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={face === option.id}
          onClick={() => void pick(option.id)}
          className={cn(
            'flex flex-col items-center gap-1.5 rounded-xl border px-3 py-2 text-xs transition-colors',
            tone === 'onDark'
              ? face === option.id
                ? 'border-white bg-white/15 text-white'
                : 'border-white/25 text-white/75 hover:border-white/60'
              : face === option.id
                ? 'border-foreground/40 text-foreground'
                : 'border-border text-muted-foreground hover:text-foreground',
          )}
        >
          {/* Plain on a coloured card: the light face, so it shows. */}
          <LiveOrbFace size={28} {...(tone === 'onDark' && option.id === 'plain' ? { variant: 'white' as const } : botFaceProps(option.id))} />
          {option.label}
        </button>
      ))}
    </div>
  )
}
