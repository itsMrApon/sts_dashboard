'use client'

import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BusinessLogo } from './BusinessLogo'
import { LOGO_ACCEPT, readLogoFile } from './readLogoFile'

/**
 * The logo as a button: shows the current one (the STS mark when none) and opens a file picker.
 * `onPick` gets the logo as a data: URL ready to save; `onError` a message to show.
 */
export function LogoButton({
  value,
  onPick,
  onError,
  label = 'Upload your logo',
  className,
  logoClassName = 'size-6',
}: {
  value: string | null
  onPick: (logo: string) => void | Promise<void>
  onError: (message: string) => void
  label?: string
  className?: string
  logoClassName?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)

  async function pick(file: File | undefined) {
    if (!file) return
    setReading(true)
    try {
      await onPick(await readLogoFile(file))
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not use that file.')
    } finally {
      setReading(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={reading}
        aria-label={label}
        title={label}
        className={cn('grid shrink-0 place-items-center disabled:opacity-60', className)}
      >
        {reading ? <Loader2 className="size-4 animate-spin" /> : <BusinessLogo src={value} className={logoClassName} />}
      </button>
      <input ref={input} type="file" accept={LOGO_ACCEPT} hidden onChange={(e) => void pick(e.target.files?.[0])} />
    </>
  )
}
