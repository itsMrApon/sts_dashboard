import 'server-only'
import { prismaClient } from '@/lib/prismaClient'

/**
 * What website visitors do with the services, for Support → Results. Recording never blocks or
 * breaks the visitor's request: a failed write is logged and dropped.
 */

export const ACTIVITY_SERVICES = ['site', 'chat', 'voice', 'form', 'wizard'] as const
export const ACTIVITY_KINDS = ['visit', 'open', 'start', 'step', 'finish', 'click'] as const
export type ActivityService = (typeof ACTIVITY_SERVICES)[number]
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]
export type ActivityVia = 'sdk'

export type ActivityInput = {
  workspaceId: string
  service: ActivityService
  kind: ActivityKind
  via: ActivityVia
  /** The visitor's conversation key: `sdk-<sid>`, the key their website chat is saved under. */
  visitorId?: string | null
  /** The call room, the tour slug, or `<tour slug>:<step id>`. */
  ref?: string | null
}

export const isActivityService = (value: unknown): value is ActivityService =>
  typeof value === 'string' && (ACTIVITY_SERVICES as readonly string[]).includes(value)
export const isActivityKind = (value: unknown): value is ActivityKind =>
  typeof value === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(value)

/** The SDK's conversation key for a visitor session (the same key its chat is saved under). */
export const sdkVisitorId = (sid: string) => `sdk-${sid}`

/** A website call room: the business room plus `-v<stamp>`, one per call. */
export const WEBSITE_CALL_ROOM = /-v\d+$/u

export async function recordActivity(input: ActivityInput): Promise<void> {
  try {
    await prismaClient.serviceActivity.create({
      data: {
        workspaceId: input.workspaceId,
        service: input.service,
        kind: input.kind,
        via: input.via,
        visitorId: input.visitorId?.slice(0, 160) || null,
        ref: input.ref?.slice(0, 255) || null,
      },
    })
  } catch (error) {
    console.error('[activity] could not record', input.service, input.kind, error)
  }
}

/** Who started this website call, so its transcript joins their Messages thread. */
export async function findCallStart(callRoomName: string) {
  if (!WEBSITE_CALL_ROOM.test(callRoomName)) return null
  return prismaClient.serviceActivity.findFirst({
    where: { ref: callRoomName, service: 'voice', kind: 'start' },
    orderBy: { createdAt: 'desc' },
    select: { workspaceId: true, visitorId: true, via: true },
  })
}
