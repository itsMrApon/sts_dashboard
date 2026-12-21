import type { LiveOrbVariant } from '@/components/ui/live-orb'

/**
 * The face of the creator's Messages bot (@sts), picked at onboarding (and in Messages → New chat):
 * one of three looks of LiveOrb, drawn still beside each answer. Client-safe.
 */
export const BOT_FACES = [
  { id: 'plain', label: 'Plain' },
  { id: 'colour', label: 'Colour' },
  { id: 'wash', label: 'Wash' },
] as const

export type BotFace = (typeof BOT_FACES)[number]['id']

export function isBotFace(value: unknown): value is BotFace {
  return BOT_FACES.some((face) => face.id === value)
}

/** LiveOrbFace props for a face: plain follows the theme, colour is the custom body, wash the gradient. */
export function botFaceProps(face: BotFace | null | undefined): { variant?: LiveOrbVariant } {
  if (face === 'colour') return { variant: 'custom' }
  if (face === 'wash') return { variant: 'webgl' }
  return {}
}
