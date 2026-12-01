'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { loadCreatorNotifications, type CreatorNotifications } from '@/lib/notifications/creatorNotifications'

/** The STS button's feed for the signed-in creator. Null when signed out. */
export async function getCreatorNotifications(): Promise<CreatorNotifications | null> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return null
  return loadCreatorNotifications(auth.user.id)
}
