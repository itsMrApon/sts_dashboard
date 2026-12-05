import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { applyRequest, denyRequests, grantTools } from '@/lib/agentBridge/bridge'
import { AgentInputError } from '@/lib/agentBridge/types'
import { buildPartnerToolBundle, executePartnerTool } from '@/lib/partners/toolRegistry'
import { partnerGrantKey, partnerOutput } from '@/lib/partners/runPartnerChat'
import { findAssistantToolPart, updateAssistantToolPart } from './inbox'
import { clipOutput } from './toolParts'

/**
 * Allow or Deny on a tool card in an AI chat. The card is claimed first (waiting → allowed), so a
 * second click, or the same request answered in Notifications, never runs it twice. What runs is
 * the call saved with the turn by the server, not anything the browser sends.
 */
export async function decideToolPart(
  userId: string,
  input: { threadId: string; toolId: string; approve: boolean; scope?: 'once' | 'always'; reason?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const found = await findAssistantToolPart(userId, input.threadId, input.toolId)
  if (!found) return { ok: false, error: 'That request is gone.' }
  const { conversationId, part } = found
  if (part.state !== 'approval-requested' || !part.approval) return { ok: false, error: 'That request was already answered.' }
  const reason = input.reason?.trim().slice(0, 1000) || undefined

  if (!input.approve) {
    if (part.approval.kind === 'agent') await denyRequests(userId, [part.approval.requestId], reason ?? null)
    const denied = await updateAssistantToolPart(conversationId, part.id, 'approval-requested', {
      state: 'output-denied',
      decision: { approved: false, ...(reason ? { reason } : {}) },
    })
    return denied ? { ok: true } : { ok: false, error: 'That request was already answered.' }
  }

  const scope = input.scope === 'always' ? 'always' : 'once'
  const claimed = await updateAssistantToolPart(conversationId, part.id, 'approval-requested', {
    state: 'approval-responded',
    decision: { approved: true, scope },
  })
  if (!claimed) return { ok: false, error: 'That request was already answered.' }

  const started = Date.now()
  const finish = (patch: { output?: string; errorText?: string }) =>
    updateAssistantToolPart(conversationId, part.id, 'approval-responded', {
      ...patch,
      state: patch.errorText ? 'output-error' : 'output-available',
      durationMs: Date.now() - started,
    })

  try {
    if (part.approval.kind === 'agent') {
      if (scope === 'always') await grantTools(userId, [part.name])
      const outcome = await applyRequest(userId, part.approval.requestId)
      await finish(outcome.status === 'APPLIED' ? { output: clipOutput(outcome.result ?? 'Done.') } : { errorText: outcome.error ?? 'It failed.' })
      return { ok: true }
    }

    if (scope === 'always') {
      const tool = partnerGrantKey(part.name)
      await prismaClient.agentToolGrant.upsert({ where: { userId_tool: { userId, tool } }, create: { userId, tool }, update: {} })
    }
    // Only the owner's own connectors load (by workspace and user), so a saved call can't reach anyone else's.
    const bundle = await buildPartnerToolBundle(part.approval.workspaceId, userId, part.approval.services)
    const result = await executePartnerTool({ bundle, name: part.name, args: part.approval.args })
    await finish(result.ok ? { output: partnerOutput(result.data) } : { errorText: result.error ?? 'It failed.' })
    return { ok: true }
  } catch (error) {
    const message = error instanceof AgentInputError ? error.message : 'It failed. Try again from a new message.'
    if (!(error instanceof AgentInputError)) console.error('[toolApprovals] run failed', part.name, error)
    await finish({ errorText: message })
    return { ok: true }
  }
}
