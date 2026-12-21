import 'server-only'
import { cache } from 'react'
import { prismaClient } from '@/lib/prismaClient'
import { isLogoDataUrl, readStoredLogo } from './logo'

/** The creator's logo (a data: URL), or null for the STS mark. Request-scoped. */
export const getBusinessLogo = cache(async (userId: string): Promise<string | null> => {
  const workspace = await prismaClient.workspace.findUnique({
    where: { userId },
    select: { publishProfile: { select: { logo: true } } },
  })
  return readStoredLogo(workspace?.publishProfile?.logo)
})

/** Saves (or with null, clears) the logo on the creator's business profile. */
export async function setBusinessLogo(userId: string, logo: string | null): Promise<void> {
  if (logo !== null && !isLogoDataUrl(logo)) throw new Error('Upload an SVG, PNG, JPG or WebP logo.')
  const updated = await prismaClient.publishProfile.updateMany({
    where: { workspaces: { some: { userId } } },
    data: { logo },
  })
  if (updated.count === 0) throw new Error('Create your business first.')
}
