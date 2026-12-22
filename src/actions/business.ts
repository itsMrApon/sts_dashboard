'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { createCreatorBusiness } from '@/lib/business/creatorBusiness'
import { isLogoDataUrl } from '@/lib/business/logo'
import { setBusinessLogo } from '@/lib/business/logoStore'
import { getAccountRegion } from '@/lib/db/accountRegion'

type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

/** Onboarding: the only place a business is created (one per creator). */
export async function createMyBusiness(input: {
  name: string
  type?: string
  location?: string
  /** A data: URL from the name card's logo button; anything else is ignored. */
  logo?: string | null
}): Promise<ActionResult> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'UNAUTHENTICATED' }
  if (!input.name?.trim()) return { ok: false, error: 'Business name is required' }

  try {
    const region = await getAccountRegion(auth.user.id)
    if (!region) return { ok: false, error: 'Pick where your customers are first. Reload the page.' }
    await createCreatorBusiness(auth.user.id, {
      name: input.name,
      type: typeof input.type === 'string' ? input.type : null,
      location: typeof input.location === 'string' ? input.location : null,
      logo: isLogoDataUrl(input.logo) ? input.logo : null,
      region,
    })
  } catch (error) {
    console.error('[createMyBusiness]', error)
    return { ok: false, error: 'Could not create your business. Please try again.' }
  }
  revalidatePath('/', 'layout')
  return { ok: true }
}

/** Changes (or with null, clears) the creator's logo: the side rail and their bot in Messages. */
export async function setMyLogoAction(logo: string | null): Promise<ActionResult> {
  if (logo !== null && !isLogoDataUrl(logo)) return { ok: false, error: 'Upload an SVG, PNG, JPG or WebP logo under 40 KB.' }
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'UNAUTHENTICATED' }
  try {
    await setBusinessLogo(auth.user.id, logo)
  } catch (error) {
    console.error('[setMyLogoAction]', error)
    return { ok: false, error: 'Could not save your logo. Please try again.' }
  }
  revalidatePath('/', 'layout')
  return { ok: true }
}
