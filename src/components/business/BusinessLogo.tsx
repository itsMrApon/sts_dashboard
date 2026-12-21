import STS from '@/icons/sts'
import { cn } from '@/lib/utils'

/**
 * The creator's logo, or the STS mark when they have none. Always an <img> for an uploaded logo,
 * so an SVG's scripts never run. `className` sets the size (e.g. `size-6`).
 */
export function BusinessLogo({ src, className, label }: { src: string | null | undefined; className?: string; label?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- a data: URL; nothing for next/image to optimise
    return <img src={src} alt={label ?? ''} aria-hidden={label ? undefined : true} className={cn('shrink-0 object-contain', className)} />
  }
  return <STS className={cn('shrink-0', className)} aria-label={label} aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} />
}
