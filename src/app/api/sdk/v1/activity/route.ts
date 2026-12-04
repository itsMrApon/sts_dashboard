import { EMBED_RATE_LIMITS } from '@/lib/embed/rateLimit'
import { guardSdkRequest, sdkJson, sdkOptions, SDK_ROUTE_ERROR_CORS } from '@/lib/sdk/sdkGuard'
import { withRouteErrors } from '@/lib/http/routeErrors'
import { recordActivity, sdkVisitorId } from '@/lib/services/activity'

export const OPTIONS = withRouteErrors('api/sdk/v1/activity', async function OPTIONS(request: Request) {
  return sdkOptions(request)
}, SDK_ROUTE_ERROR_CORS)

/** What a visitor did on your website that the server cannot see: a tour step, the tour's end, a tour button. */
const ALLOWED = {
  step: 'wizard',
  finish: 'wizard',
  click: 'wizard',
} as const

const SLUG = /^[\w-]{1,120}$/u

/** Reports one tour step, finish or button click (Support → Results). Fire and forget; nothing is returned. */
export const POST = withRouteErrors('api/sdk/v1/activity', async function POST(request: Request) {
  const guard = await guardSdkRequest(request, { scope: 'read', perIp: EMBED_RATE_LIMITS.read })
  if (!guard.ok) return guard.response

  const body = (await request.json().catch(() => null)) as { kind?: unknown; tour?: unknown; step?: unknown } | null
  const kind = typeof body?.kind === 'string' ? body.kind : ''
  if (!(kind in ALLOWED)) return sdkJson({ error: 'Unknown activity', code: 'INVALID_ACTIVITY' }, guard.corsHeaders, { status: 400 })

  const service = ALLOWED[kind as keyof typeof ALLOWED]
  const tour = typeof body?.tour === 'string' && SLUG.test(body.tour) ? body.tour : null
  const step = typeof body?.step === 'string' && SLUG.test(body.step) ? body.step : null
  if (service === 'wizard' && !tour) return sdkJson({ error: 'tour is required', code: 'INVALID_ACTIVITY' }, guard.corsHeaders, { status: 400 })

  await recordActivity({
    workspaceId: guard.business.workspaceId,
    service,
    kind: kind as keyof typeof ALLOWED,
    via: 'sdk',
    visitorId: sdkVisitorId(guard.claims.sid),
    ref: tour ? (step ? `${tour}:${step}` : tour) : null,
  })
  return sdkJson({ ok: true }, guard.corsHeaders)
}, SDK_ROUTE_ERROR_CORS)
