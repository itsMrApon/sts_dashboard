import 'server-only'
import type { ToolDeclaration } from '@/lib/messages/geminiText'
import type { UiSurface } from '@/lib/messages/toolParts'
import { SHOW_UI_GUIDE } from './stsCatalogApi'
import { ShowUiError, buildUiSurface } from './surface'

/** At most this many drawings per answer: a chat turn, not a dashboard. */
const MAX_SURFACES = 3

/** The show_ui tool, for any AI chat in Messages (/ai and the partner apps). */
export const SHOW_UI_TOOL: ToolDeclaration = {
  name: 'show_ui',
  description: SHOW_UI_GUIDE,
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'A few words over the UI, e.g. "Waiting for a reply".' },
      components: { type: 'string', description: 'The A2UI components as JSON text: a flat array with one "root".' },
      data: { type: 'string', description: 'Optional JSON object text for {"@path": "/x"} bindings. Usually leave it out and write values inline.' },
    },
    required: ['components'],
  },
}

/** Runs show_ui: adds the surface to `ui`, or tells the model what to fix. */
export function runShowUi(args: Record<string, unknown>, ui: UiSurface[]): Record<string, unknown> {
  if (ui.length >= MAX_SURFACES) return { error: `At most ${MAX_SURFACES} UIs per answer.` }
  try {
    ui.push(buildUiSurface(args))
    return { result: 'Shown in the chat under your answer. Do not repeat its contents in your text.' }
  } catch (error) {
    if (error instanceof ShowUiError) return { error: error.message }
    console.error('[show_ui] failed', error)
    return { error: 'The UI could not be drawn. Answer in text.' }
  }
}
