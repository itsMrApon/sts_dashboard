import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { runToolLoop, type ToolDeclaration } from '@/lib/messages/geminiText'
import { clipOutput, toolTitle, type ToolPart, type UiSurface } from '@/lib/messages/toolParts'
import { SHOW_UI_TOOL, runShowUi } from '@/lib/a2ui/showUiTool'
import { executePartnerTool, findToolDefinition, type PartnerToolBundle } from './toolRegistry'

/**
 * A partner app chat in Messages (/openreply, /n8n, /medusa…): the model reads with the app's
 * tools as many times as it needs, then proposes writes. A write is never run here: it is saved as
 * a card the owner answers with Allow (once or always) or Deny, and runs exactly as saved
 * (lib/messages/toolApprovals). "Always allow" lives in AgentToolGrant as `partner:<tool>`, next to
 * the /ai grants, so the owner can take it back in Notifications.
 */

const MAX_STEPS = 6
const MAX_WRITES = 5

export const partnerGrantKey = (toolName: string) => `partner:${toolName}`.slice(0, 80)

/** An MCP result as its text (pretty JSON when it is JSON), for the card and the model. */
export function partnerOutput(data: unknown): string {
  const content = (data as { content?: unknown } | null)?.content
  if (Array.isArray(content)) {
    const texts = content.flatMap((item) => (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string' ? [(item as { text: string }).text] : []))
    if (texts.length) {
      return clipOutput(
        texts
          .map((text) => {
            try {
              return JSON.stringify(JSON.parse(text), null, 2)
            } catch {
              return text
            }
          })
          .join('\n\n'),
      )
    }
  }
  return clipOutput(data ?? 'Done.')
}

export type PartnerChatResult = { ok: true; text: string; tools: ToolPart[]; ui: UiSurface[] } | { ok: false; error: string }

export async function runPartnerChat(input: {
  userId: string
  workspaceId: string
  services: string[]
  message: string
  history: { role: 'user' | 'assistant'; content: string }[]
  systemPrompt: string
  bundle: PartnerToolBundle
  toolDeclarations: ToolDeclaration[]
  apiKey: string | null
}): Promise<PartnerChatResult> {
  const tools: ToolPart[] = []
  const ui: UiSurface[] = []
  let writes = 0

  const execute = async (call: { name: string; args: Record<string, unknown> }): Promise<Record<string, unknown>> => {
    if (call.name === SHOW_UI_TOOL.name) return runShowUi(call.args, ui)
    const def = findToolDefinition(input.bundle, call.name)
    if (!def) return { error: `There is no tool called ${call.name}.` }
    const base = { id: crypto.randomUUID(), name: def.name, title: toolTitle(def.name), app: def.connectorLabel, input: call.args }

    if (def.sideEffect === 'write') {
      if (writes >= MAX_WRITES) return { error: `At most ${MAX_WRITES} changes per answer. Tell the owner what is left.` }
      writes += 1
      const granted = await prismaClient.agentToolGrant.findUnique({
        where: { userId_tool: { userId: input.userId, tool: partnerGrantKey(def.name) } },
        select: { id: true },
      })
      if (!granted) {
        tools.push({
          ...base,
          state: 'approval-requested',
          reason: def.description.slice(0, 300),
          approval: { kind: 'partner', workspaceId: input.workspaceId, services: input.services, args: call.args },
        })
        return { result: 'Waiting for the owner to Allow or Deny it in the chat. Nothing ran yet. Do not call it again; say in one line what it will do.' }
      }
    }

    const started = Date.now()
    const result = await executePartnerTool({ bundle: input.bundle, name: def.name, args: call.args })
    const durationMs = Date.now() - started
    const decision = def.sideEffect === 'write' ? { decision: { approved: true, scope: 'always' as const } } : {}
    if (!result.ok) {
      tools.push({ ...base, ...decision, state: 'output-error', errorText: result.error ?? 'It failed.', durationMs })
      return { error: result.error ?? 'It failed.' }
    }
    const output = partnerOutput(result.data)
    tools.push({ ...base, ...decision, state: 'output-available', output, durationMs })
    return { result: output }
  }

  const history = input.history.slice(-12).map((turn) => ({ role: turn.role, content: turn.content.slice(0, 4000) }))
  while (history.length && history[0].role !== 'user') history.shift()

  const result = await runToolLoop({
    userMessage: input.message,
    history,
    systemPrompt: input.systemPrompt,
    tools: [...input.toolDeclarations, SHOW_UI_TOOL],
    execute,
    maxSteps: MAX_STEPS,
    apiKey: input.apiKey,
    accountUserId: input.userId,
    usageSurface: 'tenants',
  })
  if (!result.ok) return tools.length ? { ok: true, text: result.error, tools, ui } : { ok: false, error: result.error }
  return { ok: true, text: result.text || (tools.length || ui.length ? '' : 'I could not finish that. Try saying it another way.'), tools, ui }
}
