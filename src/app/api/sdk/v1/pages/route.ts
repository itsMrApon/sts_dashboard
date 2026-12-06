import { after } from 'next/server'
import { EMBED_RATE_LIMITS } from '@/lib/embed/rateLimit'
import { guardSdkRequest, sdkJson, sdkOptions, SDK_ROUTE_ERROR_CORS } from '@/lib/sdk/sdkGuard'
import { withRouteErrors } from '@/lib/http/routeErrors'
import { prismaClient } from '@/lib/prismaClient'
import { isPagePattern, normalizePagePath } from '@/lib/wizard/tourPages'
import { draftReportedPage } from '@/lib/wizard/buildTourPage'

export const OPTIONS = withRouteErrors('api/sdk/v1/pages', async function OPTIONS(request: Request) {
  return sdkOptions(request)
}, SDK_ROUTE_ERROR_CORS)

const SECTION = /^[\w-]{1,60}$/u
const SECTIONS_MAX = 50

/**
 * A page of your website and its tour spots (`data-sts-step` names), as the SDK saw it. One row per
 * page, refreshed on each report. A new page with spots gets its tour drafted once by the Tour
 * assistant, from the page as sts-ai reads it (the names sent here are only the hint).
 */
export const POST = withRouteErrors('api/sdk/v1/pages', async function POST(request: Request) {
  const guard = await guardSdkRequest(request, { scope: 'read', perIp: EMBED_RATE_LIMITS.read })
  if (!guard.ok) return guard.response

  const body = (await request.json().catch(() => null)) as { path?: unknown; sections?: unknown } | null
  const path = typeof body?.path === 'string' ? normalizePagePath(body.path) : null
  if (!path || isPagePattern(path)) return sdkJson({ error: 'path is required', code: 'INVALID_PAGE' }, guard.corsHeaders, { status: 400 })
  const sections = Array.isArray(body?.sections)
    ? [...new Set(body.sections.filter((name): name is string => typeof name === 'string' && SECTION.test(name)))].slice(0, SECTIONS_MAX)
    : []

  await prismaClient.websitePage.upsert({
    where: { workspaceId_path: { workspaceId: guard.business.workspaceId, path } },
    create: { workspaceId: guard.business.workspaceId, path, sections },
    update: { sections, seenAt: new Date() },
  })
  if (sections.length) {
    const business = guard.business
    after(() => draftReportedPage(business, path))
  }
  return sdkJson({ ok: true }, guard.corsHeaders)
}, SDK_ROUTE_ERROR_CORS)
