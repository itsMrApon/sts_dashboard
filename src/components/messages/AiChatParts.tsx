'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { toast } from '@/lib/toast'
import { ToolCall } from '@/components/ui/tool-call'
import { decideToolCallAction } from '@/actions/messages'
import type { ThreadDetail } from '@/lib/messages/inbox'
import { toolTitle, type ToolPart, type UiSurface } from '@/lib/messages/toolParts'
import type { A2uiChatAction } from './a2ui/A2uiView'

// A2UI's basic components are custom elements: browser only.
const A2uiView = dynamic(() => import('./a2ui/A2uiView'), { ssr: false })

/** "Always allow" covers the tool, not this one item: say the tool's name. */
function grantLabel(part: ToolPart): string {
  const name = toolTitle(part.name)
  const label = name.charAt(0).toLowerCase() + name.slice(1)
  return part.app && part.app !== 'STS' ? `${label} in ${part.app}` : label
}

/**
 * The tools one AI answer called, as chatcn tool cards: reads with what came back, and changes
 * waiting for Allow (once or always) or Deny. Allow runs exactly the saved call on the server.
 */
export function ToolCards({
  threadId,
  tools,
  onChange,
  onDeniedWithReason,
}: {
  threadId: string
  tools: ToolPart[]
  onChange: (next: ThreadDetail) => void
  /** Deny with a note: the note goes back to the AI as the next message. */
  onDeniedWithReason?: (reason: string) => void
}) {
  const [answering, setAnswering] = useState<Record<string, 'allow' | 'deny'>>({})

  async function decide(part: ToolPart, approve: boolean, scope?: 'once' | 'always', reason?: string) {
    setAnswering((current) => ({ ...current, [part.id]: approve ? 'allow' : 'deny' }))
    try {
      const res = await decideToolCallAction({ threadId, toolId: part.id, approve, scope, reason })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      onChange(res.data)
      if (!approve && reason?.trim()) onDeniedWithReason?.(reason.trim())
    } catch {
      toast.error('Could not reach sts-ai. Try again.')
    } finally {
      setAnswering((current) => {
        const next = { ...current }
        delete next[part.id]
        return next
      })
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {tools.map((part) => {
        const pending = answering[part.id]
        const waiting = part.state === 'approval-requested' && !pending
        // While the answer travels: Allow shows it running, Deny shows it denied.
        const state = pending === 'allow' ? 'approval-responded' : pending === 'deny' ? 'output-denied' : part.state
        return (
          <ToolCall
            key={part.id}
            name={part.name}
            title={part.title ?? toolTitle(part.name)}
            meta={part.app}
            state={state}
            input={part.input}
            output={part.output}
            errorText={part.errorText}
            durationMs={part.durationMs}
            approvalTarget={grantLabel(part)}
            approval={waiting ? { id: part.id, reason: part.reason } : undefined}
            decision={pending === 'allow' ? { approved: true } : pending === 'deny' ? { approved: false } : part.decision}
            onApprove={(_, scope) => void decide(part, true, scope)}
            onDeny={(_, reason) => void decide(part, false, undefined, reason)}
          />
        )
      })}
    </div>
  )
}

/** The UIs one AI answer drew (A2UI). */
export function AiSurfaces({ ui, onAction }: { ui: UiSurface[]; onAction: (action: A2uiChatAction) => void }) {
  return (
    <div className="flex flex-col gap-3">
      {ui.map((surface) => (
        <A2uiView key={surface.surfaceId} surface={surface} onAction={onAction} />
      ))}
    </div>
  )
}
