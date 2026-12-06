import { NextRequest, NextResponse } from 'next/server'
import { readJsonObject, withRouteErrors } from '@/lib/http/routeErrors'
import { checkRateLimit } from '@/lib/embed/rateLimit'
import { verifyCliToken } from '@/lib/cli/cliAuth'
import { addCliSiteOrigins, cliSiteStatus, setupCliSite } from '@/lib/cli/cliSite'
import { claimedElsewhereMessage } from '@/lib/embed/originClaims'

async function session(request: NextRequest) {
  const header = request.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  return token ? verifyCliToken(token) : null
}

const NO_STORE = { 'Cache-Control': 'no-store' }

/** GET /api/cli/site — is the creator's website set up, and for which URLs. */
export const GET = withRouteErrors('api/cli/site', async function GET(request: NextRequest) {
  const auth = await session(request)
  if (!auth) return NextResponse.json({ error: 'Log in again: npx @sts-ai/cli init --relogin' }, { status: 401 })
  return NextResponse.json(await cliSiteStatus(auth.userId), { headers: NO_STORE })
})

/**
 * POST /api/cli/site { origins: string[], replace?: boolean } — makes the site key for the
 * creator's website and allows its URLs. The key is returned once, for the CLI to write into
 * `.env.local`. 409 KEY_EXISTS when a key is already live and `replace` was not set.
 */
export const POST = withRouteErrors('api/cli/site', async function POST(request: NextRequest) {
  const auth = await session(request)
  if (!auth) return NextResponse.json({ error: 'Log in again: npx @sts-ai/cli init --relogin' }, { status: 401 })
  const limit = await checkRateLimit(`cli-site:${auth.userId}`, 10, 60 * 60 * 1000)
  if (!limit.ok) return NextResponse.json({ error: 'Too many website setups this hour. Try again later.' }, { status: 429 })

  const body = await readJsonObject<{ origins: unknown; replace: unknown }>(request)
  const origins = Array.isArray(body?.origins) ? body.origins.filter((o): o is string => typeof o === 'string') : []
  const result = await setupCliSite(auth.userId, { origins, replace: body?.replace === true })
  if (result.ok) return NextResponse.json(result, { headers: NO_STORE })
  // 403, not 409: published CLIs read every 409 as "a key exists" and offer to replace it.
  if (result.code === 'ORIGIN_CLAIMED') {
    return NextResponse.json({ code: result.code, error: claimedElsewhereMessage(result.claimed) }, { status: 403 })
  }
  if (result.code === 'KEY_EXISTS') {
    return NextResponse.json({ code: result.code, allowedOrigins: result.allowedOrigins, error: 'A website key is already in use.' }, { status: 409 })
  }
  return NextResponse.json(
    {
      code: result.code,
      error: result.code === 'NO_BUSINESS' ? 'Finish setting up your business in sts-ai first.' : 'Give your website address (e.g. https://your-site.com).',
    },
    { status: 400 },
  )
})

/**
 * PATCH /api/cli/site { origins: string[] } — adds website addresses to the live key (no new key).
 * 409 NO_KEY when the website isn't set up yet (POST first).
 */
export const PATCH = withRouteErrors('api/cli/site', async function PATCH(request: NextRequest) {
  const auth = await session(request)
  if (!auth) return NextResponse.json({ error: 'Log in again: npx @sts-ai/cli init --relogin' }, { status: 401 })
  const limit = await checkRateLimit(`cli-site:${auth.userId}`, 10, 60 * 60 * 1000)
  if (!limit.ok) return NextResponse.json({ error: 'Too many website changes this hour. Try again later.' }, { status: 429 })

  const body = await readJsonObject<{ origins: unknown }>(request)
  const origins = Array.isArray(body?.origins) ? body.origins.filter((o): o is string => typeof o === 'string') : []
  const result = await addCliSiteOrigins(auth.userId, { origins })
  if (result.ok) return NextResponse.json(result, { headers: NO_STORE })
  if (result.code === 'ORIGIN_CLAIMED') {
    return NextResponse.json({ code: result.code, error: claimedElsewhereMessage(result.claimed) }, { status: 403 })
  }
  if (result.code === 'NO_KEY') {
    return NextResponse.json({ code: result.code, error: 'Set up the website first: npx @sts-ai/cli init' }, { status: 409 })
  }
  return NextResponse.json(
    {
      code: result.code,
      error: result.code === 'NO_BUSINESS' ? 'Finish setting up your business in sts-ai first.' : 'Give your website address (e.g. https://your-site.com).',
    },
    { status: 400 },
  )
})
