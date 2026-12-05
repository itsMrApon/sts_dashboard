'use client'

import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { A2uiSurface, MarkdownComponentContext } from '@a2ui/react'
import { MessageProcessor, type ActionPayload } from '@a2ui/web_core'
import type { UiSurface } from '@/lib/messages/toolParts'
import { MESSAGES_A2UI_CATALOG } from './a2uiCatalog'

/** What a button in an AI-drawn UI asks the chat to do. */
export type A2uiChatAction = { kind: 'ask'; text: string } | { kind: 'open'; url: string }

function toChatAction(action: ActionPayload): A2uiChatAction | null {
  const context = action.context ?? {}
  if (action.name === 'ask' && typeof context.text === 'string' && context.text.trim()) return { kind: 'ask', text: context.text.trim().slice(0, 4000) }
  if (action.name === 'open' && typeof context.url === 'string' && context.url.trim()) return { kind: 'open', url: context.url.trim() }
  return null
}

function ChatMarkdown({ markdown }: { markdown: string }) {
  // No raw HTML: what the AI writes is text.
  return <ReactMarkdown>{markdown}</ReactMarkdown>
}

/**
 * One A2UI surface the AI drew in a chat. Loaded in the browser only (A2UI's basic components are
 * custom elements). A surface that fails to build shows nothing rather than half a UI.
 */
export default function A2uiView({ surface, onAction }: { surface: UiSurface; onAction: (action: A2uiChatAction) => void }) {
  const onActionRef = useRef(onAction)
  useEffect(() => {
    onActionRef.current = onAction
  }, [onAction])

  const [state] = useState(() => {
    try {
      const processor = new MessageProcessor([MESSAGES_A2UI_CATALOG], (action: ActionPayload) => {
        const next = toChatAction(action)
        if (next) onActionRef.current(next)
      })
      processor.processMessages(surface.messages as Parameters<typeof processor.processMessages>[0])
      return { processor, model: processor.model.surfacesMap.get(surface.surfaceId) ?? null }
    } catch (error) {
      console.warn('[a2ui] surface could not be built', error)
      return { processor: null, model: null }
    }
  })
  // No dispose on unmount: React's dev remount would reuse a dead processor. It holds no timers or
  // connections (no agent calls), so it goes with the message.

  if (!state.model) return null
  return (
    <figure className="a2ui-chat m-0 flex flex-col gap-1.5">
      {surface.title ? <figcaption className="text-(color:--chatcn-fg-subtle) text-[0.75rem]/[1rem] font-medium">{surface.title}</figcaption> : null}
      <MarkdownComponentContext.Provider value={ChatMarkdown}>
        <A2uiSurface surface={state.model as Parameters<typeof A2uiSurface>[0]['surface']} />
      </MarkdownComponentContext.Provider>
    </figure>
  )
}
