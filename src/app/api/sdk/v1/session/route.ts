import { prismaClient } from '@/lib/prismaClient'
import { enterRegionOf } from '@/lib/db/regionLookup'
import { getBusinessByRoomName } from '@/lib/business/creatorBusiness'
import { issueEmbedSessionForRequest, sessionPayload } from '@/lib/embed/issueEmbedSessionRoute'
import { EMBED_RATE_LIMITS } from '@/lib/embed/rateLimit'
import { hashSiteKey } from '@/lib/embed/siteKey'
import { getSiteKeyFromRequest } from '@/lib/embed/verifySiteKeyAccess'
import { buildSdkSessionPayload } from '@/lib/sdk/sdkPayload'
import { sdkError, sdkJson, sdkOptions, SDK_ROUTE_ERROR_CORS } from '@/lib/sdk/sdkGuard'
import { withRouteErrors } from '@/lib/http/routeErrors'
import { recordActivity, sdkVisitorId } from '@/lib/services/activity'
export const OPTIONS = withRouteErrors('api/sdk/v1/session', async function OPTIONS(request: Request) {
  return sdkOptions(request)
}, SDK_ROUTE_ERROR_CORS)

/** Site key + allowlisted Origin → short-lived session + the business's enabled services. */
export const POST = withRouteErrors('api/sdk/v1/session', async function POST(request: Request) {
  const siteKey = getSiteKeyFromRequest(request)
  if (!siteKey) return sdkError(request, 401, 'SITE_KEY_REQUIRED', 'X-Sts-Site-Key header is required.')

  const siteKeyHash = hashSiteKey(siteKey)
  await enterRegionOf('siteKeyHash', siteKeyHash)
  const config = await prismaClient.roomEmbedConfig.findUnique({
    where: { siteKeyHash },
    select: { roomName: true },
  })
  if (!config) return sdkError(request, 401, 'INVALID_SITE_KEY', 'Invalid site key.')

  const issued = await issueEmbedSessionForRequest(request, config.roomName, {
    name: 'sdk-session',
    ...EMBED_RATE_LIMITS.session,
  })
  if (!issued.ok) return issued.response

  const business = await getBusinessByRoomName(config.roomName)
  if (!business) return sdkError(request, 404, 'BUSINESS_NOT_FOUND', 'Business not found.')

  // One visit per session (Support → Results counts each visitor once).
  void recordActivity({
    workspaceId: business.workspaceId,
    service: 'site',
    kind: 'visit',
    via: 'sdk',
    visitorId: sdkVisitorId(issued.session.claims.sid),
  })

  return sdkJson(
    { session: sessionPayload(issued.session), ...(await buildSdkSessionPayload(business)) },
    issued.corsHeaders,
  )
}, SDK_ROUTE_ERROR_CORS)
