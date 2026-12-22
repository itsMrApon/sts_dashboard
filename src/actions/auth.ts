"use server"

import { homeDb } from "@/lib/prismaClient"
import { clientForRegion, HOME_REGION } from "@/lib/db/regionClients"
import { viewerRegion } from "@/lib/db/regionContext"
import { auth, currentUser } from "@clerk/nextjs/server"
import { unstable_rethrow } from "next/navigation"
import { startPerf, timeAsync } from "@/lib/dev/perf"
import { cache } from "react"
import type { User } from "@prisma/client"
import {
  isDatabaseConnectivityError,
  logDatabaseConnectivityFailure,
} from "@/lib/prismaErrors"

type AuthUserResult =
  | { status: 200 | 201; user: User; error?: undefined }
  | { status: 403; user?: undefined; error?: undefined }
  | { status: 500; user?: undefined; error: string }

/**
 * Request-scoped only (React cache). Avoid unstable_cache here — its background
 * revalidation logs raw Prisma pool/network errors into the Next.js overlay when offline.
 */
const resolveAuthenticatedUser = cache(async (): Promise<AuthUserResult> => {
  const routeTimer = startPerf('auth.onAuthenticateUser')
  try {
    const { userId: clerkId } = await timeAsync('auth.clerk.auth', () => auth())
    if (!clerkId) {
      return {
        status: 403,
      }
    }

    // Always the viewer's own database, even on another creator's public page.
    const region = await viewerRegion()
    const userExists = await timeAsync('auth.user.findUnique', () =>
      clientForRegion(region).user.findUnique({
        where: { clerkId },
      }),
    )

    if (userExists) {
      return {
        status: 200,
        user: userExists
      }
    }
    // The directory says the account is in another region, but its row is not there. Making a new
    // one would give this person a second, empty account.
    if (region !== HOME_REGION) throw new Error(`Account row missing in region ${region}`)
    const clerkUser = await timeAsync('auth.clerk.currentUser', () => currentUser())
    if (!clerkUser) {
      return {
        status: 403,
      }
    }

    const newUser = await timeAsync('auth.user.create', () =>
      // New sign-ins start in the US directory; onboarding's first step picks the account's region.
      homeDb.user.create({
        data: {
          clerkId,
          email: clerkUser.emailAddresses[0].emailAddress,
          // Skip missing parts so a user without a last name isn't saved as "Name null".
          name:
            [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ') ||
            clerkUser.username ||
            clerkUser.emailAddresses[0]?.emailAddress.split('@')[0] ||
            'Creator',
          profileImage: clerkUser.imageUrl,
        },
      }),
    )
    if (!newUser) {
      return {
        status: 500,
        error: "Failed to create user"
      }
    }
    return {
      status: 201,
      user: newUser
    }
  } catch (error) {
    // Next's own signals (dynamic rendering bail-out at build, redirect, notFound) must pass
    // through; swallowing them made every protected page fail to prerender as "500".
    unstable_rethrow(error)
    if (isDatabaseConnectivityError(error)) {
      logDatabaseConnectivityFailure('auth.onAuthenticateUser', error)
      return {
        status: 500,
        error: 'DATABASE_UNAVAILABLE',
      }
    }
    console.warn(
      '[auth.onAuthenticateUser]',
      error instanceof Error ? error.message : String(error),
    )
    return {
      status: 500,
      error: "Internal server error"
    }
  } finally {
    routeTimer.end()
  }
})

export async function onAuthenticateUser() {
  return resolveAuthenticatedUser()
}
