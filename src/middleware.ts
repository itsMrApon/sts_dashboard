import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'

const isPublicRoute = createRouteMatcher([
  '/',
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/api(.*)',
  // Live link: waiting room and the live session room.
  '/live/:slug',
  '/live/:slug/room',
  // Buyer share links. Not '/o(.*)': that would also make /onboarding public.
  '/o/:slug',
  '/o/:slug/opengraph-image(.*)',
  '/pay/:slug',
  // A lead's personal link to a Sales project (it signs them in as that buyer, then opens /o/<slug>).
  '/l/:token',
  // A customer's private review link.
  '/review/:token',
  '/callback(.*)',
])

export default clerkMiddleware(async (auth, req) => {
  if (!isPublicRoute(req)) {
    await auth.protect()
  }
})

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
}
