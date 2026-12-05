import 'server-only'
import { BASIC_COMPONENTS, BASIC_FUNCTIONS } from '@a2ui/web_core/catalogs/basic/v1'
import { Catalog, MessageProcessor, type ComponentApi } from '@a2ui/web_core/v1_0'
import type { UiSurface } from '@/lib/messages/toolParts'
import { STS_CATALOG_ID, STS_COMPONENT_APIS } from './stsCatalogApi'

/**
 * show_ui on the server: turns the AI's component list into A2UI messages and checks them with the
 * same A2UI processor the browser renders with, against the same catalog (basic + STS). What fails
 * the check goes back to the AI to fix, and never reaches the chat.
 */

const MAX_COMPONENTS = 80
const MAX_JSON_CHARS = 24_000

export class ShowUiError extends Error {}

function parseJson(value: unknown, what: string): unknown {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') return value
  if (value.length > MAX_JSON_CHARS) throw new ShowUiError(`${what} is too long. Show less.`)
  try {
    return JSON.parse(value)
  } catch {
    throw new ShowUiError(`${what} must be JSON.`)
  }
}

/** Builds and checks one surface. Throws ShowUiError with a message the AI can act on. */
export function buildUiSurface(args: { title?: unknown; components?: unknown; data?: unknown }): UiSurface {
  const components = parseJson(args.components, 'components')
  if (!Array.isArray(components) || components.length === 0) throw new ShowUiError('components must be a non-empty JSON array.')
  if (components.length > MAX_COMPONENTS) throw new ShowUiError(`At most ${MAX_COMPONENTS} components.`)
  if (!components.some((c) => c && typeof c === 'object' && (c as { id?: unknown }).id === 'root')) {
    throw new ShowUiError('One component needs the id "root".')
  }
  checkTree(components as Record<string, unknown>[])
  const data = parseJson(args.data, 'data')
  if (data !== undefined && (typeof data !== 'object' || Array.isArray(data))) throw new ShowUiError('data must be a JSON object.')

  const surfaceId = `ui-${crypto.randomUUID().slice(0, 8)}`
  const messages: unknown[] = [
    { version: '1.0', createSurface: { surfaceId, catalogId: STS_CATALOG_ID } },
    { version: '1.0', updateComponents: { surfaceId, components } },
    ...(data ? [{ version: '1.0', updateDataModel: { surfaceId, path: '/', value: data } }] : []),
  ]

  const processor = new MessageProcessor([serverCatalog()])
  try {
    processor.processMessages(messages as Parameters<typeof processor.processMessages>[0])
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new ShowUiError(`The UI did not pass the A2UI check: ${detail.slice(0, 600)}`)
  } finally {
    processor.dispose?.()
  }

  const title = typeof args.title === 'string' ? args.title.trim().slice(0, 120) : ''
  return { surfaceId, ...(title ? { title } : {}), messages }
}

/** A2UI accepts unknown names and dangling ids until it renders; the chat should never show either. */
function checkTree(components: Record<string, unknown>[]) {
  const names = new Set([...(BASIC_COMPONENTS as readonly ComponentApi[]), ...STS_COMPONENT_APIS].map((api) => api.name))
  const ids = new Set<string>()
  for (const component of components) {
    if (!component || typeof component !== 'object' || typeof component.id !== 'string' || !component.id) {
      throw new ShowUiError('Every component needs a string "id".')
    }
    if (ids.has(component.id)) throw new ShowUiError(`The id "${component.id}" is used twice.`)
    ids.add(component.id)
    if (typeof component.component !== 'string' || !names.has(component.component)) {
      throw new ShowUiError(`"${String(component.component)}" (id ${component.id}) is not a component. Use one of: ${[...names].join(', ')}.`)
    }
  }
  const refsOf = (component: Record<string, unknown>): string[] => [
    ...(typeof component.child === 'string' ? [component.child] : []),
    ...(Array.isArray(component.children) ? component.children.filter((c): c is string => typeof c === 'string') : []),
    ...(typeof component.trigger === 'string' ? [component.trigger] : []),
    ...(typeof component.content === 'string' ? [component.content] : []),
  ]
  const byId = new Map(components.map((component) => [component.id as string, component]))
  for (const component of components) {
    const missing = refsOf(component).find((ref) => !ids.has(ref))
    if (missing) throw new ShowUiError(`${component.id} points to "${missing}", which is not in components.`)
  }

  // A2UI draws only what root reaches: a component nobody points to would silently not show.
  const reached = new Set<string>()
  const queue = ['root']
  while (queue.length) {
    const id = queue.pop() as string
    if (reached.has(id)) continue
    reached.add(id)
    queue.push(...refsOf(byId.get(id) ?? {}))
  }
  const orphans = [...ids].filter((id) => !reached.has(id))
  if (orphans.length) {
    throw new ShowUiError(
      `${orphans.slice(0, 8).join(', ')} ${orphans.length === 1 ? 'is' : 'are'} not inside root, so ${orphans.length === 1 ? 'it' : 'they'} would not show. Put each in a parent's "children" (or "child"), e.g. a Column holding a campaign and its Button.`,
    )
  }
}

let catalog: Catalog<ComponentApi> | null = null
function serverCatalog(): Catalog<ComponentApi> {
  // The browser's catalog has the same components with React views (a2uiCatalog.tsx).
  catalog ??= new Catalog<ComponentApi>(STS_CATALOG_ID, '1.0', [...(BASIC_COMPONENTS as readonly ComponentApi[]), ...STS_COMPONENT_APIS], BASIC_FUNCTIONS)
  return catalog
}
