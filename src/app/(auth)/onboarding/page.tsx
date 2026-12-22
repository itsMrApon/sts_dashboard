import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { getAccountRegion } from '@/lib/db/accountRegion'
import { configuredRegions } from '@/lib/db/regionClients'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { resolveUserProviderKey } from '@/lib/credentials/providerKeys'
import { ensureGuideAgent } from '@/lib/onboarding/setupGuide'
import { getBusinessLogo } from '@/lib/business/logoStore'
import { OnboardingFlow, type CardId } from './_components/OnboardingFlow'

/**
 * Setup, one small card at a time: region → keys → business → agents → tools → social and channels → leads → finish. Progress
 * after the workspace exists is saved on it, so a refresh or a later visit resumes here.
 */
export default async function OnboardingPage() {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const userId = auth.user.id
  const [business, accountRegion, geminiKey, cartesiaKey] = await Promise.all([
    getCreatorBusiness(userId),
    getAccountRegion(userId),
    resolveUserProviderKey(userId, 'google'),
    resolveUserProviderKey(userId, 'cartesia'),
  ])
  if (business && !business.onboardingStep) redirect('/home')

  const keysReady = Boolean(geminiKey && cartesiaKey)
  let start: CardId
  if (!business && !accountRegion) start = 'region'
  else if (!business) start = keysReady ? 'name' : 'keys'
  else start = business.onboardingStep === 'agent' ? 'service' : (business.onboardingStep ?? 'finish')
  // Keys saved some other way (e.g. Config) skip card 1, so the wizard is made here instead.
  if (keysReady) await ensureGuideAgent(userId)

  return (
    <OnboardingFlow
      start={start}
      openRegions={configuredRegions()}
      businessName={business?.name ?? null}
      savedKeys={{ gemini: Boolean(geminiKey), cartesia: Boolean(cartesiaKey) }}
      logo={business ? await getBusinessLogo(userId) : null}
    />
  )
}
