/** The public pages a customer can open (the review page uses the shell; the business page is gone). */
export type PublicServiceKind = 'chat' | 'speak' | 'form' | 'business'

export type PublicServiceLinks = Partial<Record<PublicServiceKind | 'wizard', string>>
