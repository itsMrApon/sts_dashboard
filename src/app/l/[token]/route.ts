import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prismaClient } from '@/lib/prismaClient'
import { setBuyerContact } from '@/lib/offers/buyerSession'
import { checkRateLimit } from '@/lib/embed/rateLimit'
import { clientIp } from '@/lib/embed/clientIp'
import { isPreviewBot, openLeadLink } from '@/lib/leads/projectLink/leadProjectLink'

/**
 * A lead's personal project link (lead page → Send a project). Remembers them as that project's
 * buyer, counts the open, and opens the project page. Bots and the creator just get redirected.
 */

const GONE_HTML =
  '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Link ended</title>' +
  '<body style="font-family:system-ui;display:grid;place-items:center;min-height:90vh;margin:0;color:#444">' +
  '<p>This link has ended. Please ask the sender for a new one.</p></body>'

async function viewerUserId(): Promise<string | null> {
  const { userId: clerkId } = await auth()
  if (!clerkId) return null
  const user = await prismaClient.user.findUnique({ where: { clerkId }, select: { id: true } })
  return user?.id ?? null
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const limit = await checkRateLimit(`lead-link:${clientIp(request)}`, 30, 60_000)
  if (!limit.ok) return new NextResponse('Too many requests', { status: 429 })

  const result = await openLeadLink(token, {
    isBot: isPreviewBot(request.headers.get('user-agent')),
    userId: await viewerUserId(),
  })
  if (result.kind === 'gone') {
    return new NextResponse(GONE_HTML, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
  if (result.kind === 'open') await setBuyerContact(result.creatorUserId, result.contactId)
  const response = NextResponse.redirect(new URL(result.target, request.url), 303)
  response.headers.set('cache-control', 'no-store')
  response.headers.set('x-robots-tag', 'noindex')
  return response
}
