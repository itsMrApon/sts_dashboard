import 'server-only'
import { submitWriteRequest, WRITE_TOOL_EXTRA_PROPERTIES } from '@/lib/agentBridge/bridge'
import { AGENT_TOOLS, findAgentTool } from '@/lib/agentBridge/registry'
import { AgentInputError, type AgentContext, type AgentTool } from '@/lib/agentBridge/types'
import { loadApprovedMemories } from '@/lib/brain/memory/memoryStore'
import { MEMORY_AREAS, MEMORY_AREA_LABEL } from '@/lib/brain/memory/memoryTypes'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { resolveUserGeminiApiKey } from '@/lib/leads/resolveUserLlmKey'
import { GEMINI_KEY_MISSING_MESSAGE, runToolLoop, type ToolDeclaration } from '@/lib/messages/geminiText'
import { clipOutput, toolTitle, type ToolPart, type UiSurface } from '@/lib/messages/toolParts'
import { SHOW_UI_TOOL, runShowUi } from '@/lib/a2ui/showUiTool'
import {
  WEEKDAY_NAMES,
  ScheduleInputError,
  createSchedule,
  deleteSchedule,
  formatLocal,
  isTimeZone,
  listSchedules,
  parseDays,
  parseTimeOfDay,
  setScheduleEnabled,
} from './schedules'

/**
 * The /ai operator: one job from the owner, done with the same tools their own AI agents use over
 * MCP (lib/agentBridge). Reads run at once. Writes go through the same gate as an agent's:
 * customer messages become drafts the owner sends from Messages; other changes wait for the
 * owner's Allow in the chat (the same request shows in Notifications). Nothing reaches a customer
 * from here. Every call is returned as a tool part, so the chat shows it as a card.
 */

export type OperatorAction = {
  title: string
  detail: string | null
  status: 'PENDING' | 'APPLIED' | 'FAILED'
  /** Where the owner finds it. */
  where: 'Messages' | 'Notifications' | 'done' | 'Scheduled'
}

export type OperatorResult =
  | {
      ok: true
      /** The answer with the list of actions under it (for places with no cards: Telegram, old clients). */
      reply: string
      /** The answer alone; the chat shows `tools` and `ui` as cards under it. */
      text: string
      actions: OperatorAction[]
      tools: ToolPart[]
      ui: UiSurface[]
    }
  | { ok: false; error: string }

type HistoryMessage = { role: 'user' | 'assistant'; content: string }

const CTX_CLIENT = 'app'
const MAX_STEPS = 8
/** Changes per job: a job like "follow up with everyone" stops here and says how many are left. */
const MAX_WRITES = 12
const RESULT_CHARS = 12_000
const HISTORY_TURNS = 12

/**
 * Gemini takes a subset of JSON Schema: keep what it reads, drop the rest (additionalProperties…).
 * A ['string', 'null'] type becomes a nullable string; an object with no listed fields (free-form
 * arguments) becomes JSON text, parsed back before the tool runs.
 */
function geminiSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') return { type: 'string' }
  const source = schema as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of ['description', 'format', 'nullable', 'minimum', 'maximum'] as const) {
    if (source[key] !== undefined) out[key] = source[key]
  }
  // Gemini takes text choices only; number choices go in the description instead.
  if (Array.isArray(source.enum)) {
    if (source.enum.every((value) => typeof value === 'string')) out.enum = source.enum
    else out.description = `${typeof source.description === 'string' ? `${source.description} ` : ''}One of: ${source.enum.join(', ')}.`
  }
  const types = Array.isArray(source.type) ? source.type : [source.type]
  const type = types.find((value) => typeof value === 'string' && value !== 'null') as string | undefined
  if (types.includes('null')) out.nullable = true
  const fields = source.properties && typeof source.properties === 'object' ? Object.entries(source.properties as Record<string, unknown>) : []
  if (type === 'object' && fields.length === 0) {
    return { type: 'string', description: `${typeof source.description === 'string' ? source.description : 'Arguments'} As JSON text, e.g. {"key": "value"}.` }
  }
  out.type = type ?? 'string'
  if (source.items) out.items = geminiSchema(source.items)
  if (fields.length) out.properties = Object.fromEntries(fields.map(([name, value]) => [name, geminiSchema(value)]))
  if (Array.isArray(source.required)) out.required = source.required
  return out
}

/** Top-level fields sent as JSON text (see geminiSchema), per tool. */
function jsonFields(tool: AgentTool): string[] {
  const fields = (tool.inputSchema as { properties?: Record<string, { type?: unknown; properties?: unknown }> }).properties ?? {}
  return Object.entries(fields)
    .filter(([, value]) => value?.type === 'object' && !(value.properties && Object.keys(value.properties as object).length))
    .map(([name]) => name)
}

function parseJsonFields(tool: AgentTool, args: Record<string, unknown>): Record<string, unknown> {
  const next = { ...args }
  for (const name of jsonFields(tool)) {
    if (typeof next[name] !== 'string') continue
    try {
      next[name] = JSON.parse(next[name] as string)
    } catch {
      throw new AgentInputError(`"${name}" must be JSON text, like {"key": "value"}.`)
    }
  }
  return next
}

function declare(tool: AgentTool): ToolDeclaration {
  const schema = geminiSchema(tool.inputSchema)
  if (tool.kind === 'read') return { name: tool.name, description: tool.description, parameters: schema }
  const after =
    tool.name === 'draft_reply' || tool.name === 'draft_email_to_lead'
      ? ' Saved as a draft in Messages; the owner sends it.'
      : tool.policy === 'direct'
        ? ''
        : ' Waits for the owner to Allow it in the chat.'
  return {
    name: tool.name,
    description: `${tool.description}${after}`,
    parameters: { ...schema, properties: { ...((schema.properties as Record<string, unknown>) ?? {}), ...geminiSchema({ type: 'object', properties: WRITE_TOOL_EXTRA_PROPERTIES }).properties as Record<string, unknown> } },
  }
}

const TOOL_DECLARATIONS = AGENT_TOOLS.map(declare)

/**
 * Scheduled jobs: only the owner sets these up, from /ai (not the MCP agents, not a scheduled run).
 * Gemini-safe schemas written by hand.
 */
const SCHEDULE_TOOLS: ToolDeclaration[] = [
  {
    name: 'schedule_job',
    description:
      'Repeat a job on a schedule, e.g. "every weekday at 8, tell me who is waiting". Each run posts its answer in its own Messages chat (and Telegram when linked). Use when the owner says every / each / daily / weekly. Confirm what you set.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'A few words naming the job, in the owner’s language, e.g. "Morning: who is waiting".' },
        job: { type: 'string', description: 'What to do each time, in the owner’s words, without the timing.' },
        days: {
          type: 'array',
          items: { type: 'string', enum: [...WEEKDAY_NAMES] },
          description: 'The days it runs. Every day = all seven. Weekdays = monday to friday unless the owner’s week is different.',
        },
        time: { type: 'string', description: 'Local time, 24-hour HH:MM, e.g. "08:00".' },
        timezone: { type: 'string', description: 'IANA time zone, only when the owner names one. Otherwise leave it out: their own zone is used.' },
      },
      required: ['title', 'job', 'days', 'time'],
    },
  },
  { name: 'list_scheduled_jobs', description: 'The owner’s scheduled jobs: id, title, when, next run, and whether paused.', parameters: { type: 'object', properties: {} } },
  {
    name: 'change_scheduled_job',
    description: 'Pause, resume or stop (delete) a scheduled job. Get the id from list_scheduled_jobs. Its chat and past runs stay in Messages.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' }, action: { type: 'string', enum: ['pause', 'resume', 'stop'] } },
      required: ['id', 'action'],
    },
  },
]
const SCHEDULE_TOOL_NAMES = new Set(SCHEDULE_TOOLS.map((tool) => tool.name))

function clip(text: string): string {
  return text.length > RESULT_CHARS ? `${text.slice(0, RESULT_CHARS)}\n… (cut; ask for fewer items)` : text
}

async function systemPrompt(userId: string, opts: { timezone: string; scheduled?: { title: string } }): Promise<string> {
  const [business, memories] = await Promise.all([getCreatorBusiness(userId), loadApprovedMemories(userId, { limit: 60 })])
  const departments = MEMORY_AREAS.map((area) => {
    const notes = memories.filter((memory) => memory.area === area)
    return notes.length ? `${MEMORY_AREA_LABEL[area]}:\n${notes.map((note) => `- ${note.text}`).join('\n')}` : null
  }).filter(Boolean)
  const now = formatLocal(new Date(), opts.timezone)

  return [
    `You are the operator of ${business?.name ?? 'this business'} inside sts-ai. The owner gives you jobs in plain words; you do them with your tools and report back.`,
    `It is now ${now} in the owner’s time zone (${opts.timezone}).`,
    '',
    ...(opts.scheduled
      ? [
          `This is a scheduled run of “${opts.scheduled.title}”. Nobody is watching: do the job, then report. Do not ask questions; if something is unclear, do what fits best and say what you assumed.`,
          'If nothing needs the owner, say so in one line. Mention what changed since the last run when the chat shows one.',
          '',
        ]
      : [
          'Scheduled jobs: when the owner wants something done every day, every week or on certain days, use schedule_job. Without a time, ask for one. list_scheduled_jobs and change_scheduled_job manage them.',
          '',
        ]),
    'How you work:',
    '- Look things up with your tools before answering. Never invent customers, prices, numbers or what someone said.',
    '- Call get_business_brain before writing anything for a customer, and use only facts from it and from the conversation.',
    '- Customer messages are drafts: use draft_reply (in an existing conversation) or draft_email_to_lead. The owner reads and sends them from Messages. Never say a message was sent.',
    '- For jobs about many people ("everyone who asked about the price this week"): list_conversations, read the ones that fit, then draft one reply each. At most 10 drafts per job; if more fit, say how many are left.',
    '- Write each draft in the customer’s own language and script (Bangla stays Bangla), short, warm, with one clear next step.',
    '- Other changes (services, assistants, connections) wait for the owner to Allow them in the chat, right under your answer. Say so; do not call the same change again.',
    `- ${SHOW_UI_TOOL.description}`,
    '- On every write tool pass `task` (a short title for this job) and `why` (one sentence).',
    '- If nothing fits the job, say so plainly. If the job is unclear, ask one short question instead of guessing.',
    '',
    'Your answer: short. What you found, then what needs the owner. Do not list the drafts one by one: the app shows every tool call, draft and request as a card under your answer.',
    '',
    departments.length ? `What the business remembers, by department:\n${departments.join('\n\n')}` : 'The business has no kept memories yet.',
  ].join('\n')
}

/** Runs one /ai job for the owner. */
export async function runOperator(input: {
  userId: string
  message: string
  history: HistoryMessage[]
  /** The owner's IANA zone (from the browser); a scheduled run passes the job's. */
  timezone?: string
  /** Set by the scheduler: a run with nobody watching, which cannot schedule more jobs. */
  scheduled?: { title: string; timezone: string }
}): Promise<OperatorResult> {
  const apiKey = await resolveUserGeminiApiKey(input.userId)
  if (!apiKey) return { ok: false, error: GEMINI_KEY_MISSING_MESSAGE }

  const timezone = input.scheduled?.timezone ?? (isTimeZone(input.timezone) ? input.timezone : 'UTC')
  const ctx: AgentContext = { userId: input.userId, tokenId: '', client: CTX_CLIENT }
  const actions: OperatorAction[] = []
  const tools: ToolPart[] = []
  const ui: UiSurface[] = []
  let writes = 0

  const execute = async (call: { name: string; args: Record<string, unknown> }): Promise<Record<string, unknown>> => {
    const started = Date.now()
    const output = await run(call)
    // show_ui is drawn, not listed; every other call becomes a card.
    if (call.name !== SHOW_UI_TOOL.name && !tools.some((t) => t.id === lastPartId)) {
      tools.push({
        id: crypto.randomUUID(),
        name: call.name,
        title: toolTitle(call.name),
        app: 'STS',
        state: 'error' in output ? 'output-error' : 'output-available',
        input: publicArgs(call.args),
        ...('error' in output ? { errorText: String(output.error) } : { output: clipOutput(output.result ?? output) }),
        durationMs: Date.now() - started,
      })
    }
    lastPartId = ''
    return output
  }
  // Set by a write that already added its own card (an approval or a draft).
  let lastPartId = ''

  const run = async (call: { name: string; args: Record<string, unknown> }): Promise<Record<string, unknown>> => {
    if (call.name === SHOW_UI_TOOL.name) return runShowUi(call.args, ui)
    if (SCHEDULE_TOOL_NAMES.has(call.name)) {
      if (input.scheduled) return { error: 'A scheduled run cannot change scheduled jobs.' }
      try {
        return await runScheduleTool(input.userId, call, timezone, actions)
      } catch (error) {
        if (error instanceof ScheduleInputError) return { error: error.message }
        console.error('[ai/operator] schedule tool failed', call.name, error)
        return { error: 'That did not work. Tell the owner.' }
      }
    }
    const tool = findAgentTool(call.name)
    if (!tool) return { error: `There is no tool called ${call.name}.` }
    try {
      const args = parseJsonFields(tool, call.args)
      if (tool.kind === 'read') {
        const output = await tool.run(ctx, args)
        return { result: clip(typeof output === 'string' ? output : output.text) }
      }
      if (writes >= MAX_WRITES) return { error: `Limit of ${MAX_WRITES} changes per job reached. Stop and tell the owner how many are left.` }
      writes += 1
      const outcome = await submitWriteRequest(ctx, tool, args)
      const request = await describeRequest(input.userId, outcome.requestId)
      const isDraft = tool.name === 'draft_reply' || tool.name === 'draft_email_to_lead'
      actions.push({
        title: request.title,
        detail: request.detail,
        status: outcome.status,
        where: outcome.status === 'PENDING' ? 'Notifications' : isDraft ? 'Messages' : 'done',
      })
      if (outcome.status === 'PENDING') {
        // The card in the chat is where the owner answers (Notifications shows the same request).
        lastPartId = crypto.randomUUID()
        tools.push({
          id: lastPartId,
          name: tool.name,
          title: request.detail ? `${request.title} ${request.detail}` : request.title,
          app: 'STS',
          state: 'approval-requested',
          input: request.display ?? publicArgs(args),
          ...(request.reason ? { reason: request.reason } : {}),
          approval: { kind: 'agent', requestId: outcome.requestId },
        })
        return { result: 'Waiting for the owner to Allow it in the chat. Nothing changed yet. Do not ask for it again.' }
      }
      if (outcome.status === 'FAILED') return { error: outcome.error ?? 'It failed.' }
      return { result: isDraft ? 'Draft saved in Messages. The owner sends it.' : 'Done.' }
    } catch (error) {
      if (error instanceof AgentInputError) return { error: error.message }
      console.error('[ai/operator] tool failed', call.name, error)
      return { error: 'That tool failed. Try another way or tell the owner.' }
    }
  }

  const history = input.history
    .slice(-HISTORY_TURNS)
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 4000) }))
  // Gemini's chat history has to start with the user.
  while (history.length && history[0].role !== 'user') history.shift()

  const result = await runToolLoop({
    userMessage: input.message,
    history,
    systemPrompt: await systemPrompt(input.userId, { timezone, scheduled: input.scheduled }),
    tools: input.scheduled ? [...TOOL_DECLARATIONS, SHOW_UI_TOOL] : [...TOOL_DECLARATIONS, ...SCHEDULE_TOOLS, SHOW_UI_TOOL],
    execute,
    maxSteps: MAX_STEPS,
    apiKey,
    accountUserId: input.userId,
    usageSurface: 'operator',
  })
  if (!result.ok) {
    // Work already done stays done: report it with the error.
    if (actions.length) return { ok: true, reply: `${result.error}\n\nBefore it stopped:${listActions(actions)}`, text: result.error, actions, tools, ui }
    return { ok: false, error: result.error }
  }
  const text = result.text || (actions.length || ui.length ? 'Done.' : 'I could not finish that. Try saying it another way.')
  return { ok: true, reply: actions.length ? `${text}\n${listActions(actions)}` : text, text, actions, tools, ui }
}

const WHERE: Record<OperatorAction['where'], string> = {
  Messages: 'draft in Messages, you send it',
  Notifications: 'waiting for you in Notifications',
  done: 'done',
  Scheduled: 'its chat is in Messages',
}

function listActions(actions: OperatorAction[]): string {
  return `\n${actions
    .map((action) => `• ${action.title}${action.detail ? ` ${action.detail}` : ''}: ${action.status === 'FAILED' ? 'failed' : WHERE[action.where]}`)
    .join('\n')}`
}

async function describeRequest(
  userId: string,
  requestId: string,
): Promise<{ title: string; detail: string | null; reason: string | null; display: unknown }> {
  const { prismaClient } = await import('@/lib/prismaClient')
  const row = await prismaClient.agentRequest.findFirst({ where: { id: requestId, userId }, select: { title: true, detail: true, reason: true, input: true } })
  // `display` is what Notifications shows for the request; secrets are never in it.
  const display = (row?.input as { display?: unknown } | null)?.display
  return { title: row?.title ?? 'Change', detail: row?.detail ?? null, reason: row?.reason ?? null, display: display ?? null }
}

/** What the card shows as the call's input: the arguments without the grouping fields. */
function publicArgs(args: Record<string, unknown>): Record<string, unknown> {
  const { task: _task, why: _why, ...rest } = args
  void _task
  void _why
  return rest
}

/** schedule_job, list_scheduled_jobs and change_scheduled_job. */
async function runScheduleTool(
  userId: string,
  call: { name: string; args: Record<string, unknown> },
  timezone: string,
  actions: OperatorAction[],
): Promise<Record<string, unknown>> {
  const args = call.args
  if (call.name === 'list_scheduled_jobs') {
    const schedules = await listSchedules(userId)
    if (!schedules.length) return { result: 'No scheduled jobs.' }
    return {
      result: schedules
        .map(
          (s) =>
            `${s.id} · ${s.title} · ${s.when} (${s.timezone}) · ${s.enabled ? `next ${formatLocal(new Date(s.nextRunAt), s.timezone)}` : 'paused'} · job: ${s.job}${s.lastError ? ` · last run failed: ${s.lastError}` : ''}`,
        )
        .join('\n'),
    }
  }
  if (call.name === 'change_scheduled_job') {
    const id = typeof args.id === 'string' ? args.id.trim() : ''
    const action = args.action
    if (!id) return { error: 'Give the id from list_scheduled_jobs.' }
    if (action === 'stop') {
      await deleteSchedule(userId, id)
      actions.push({ title: 'Stopped a scheduled job', detail: null, status: 'APPLIED', where: 'done' })
      return { result: 'Stopped. Its chat stays in Messages.' }
    }
    if (action !== 'pause' && action !== 'resume') return { error: 'action is pause, resume or stop.' }
    const view = await setScheduleEnabled(userId, id, action === 'resume')
    actions.push({ title: `${action === 'resume' ? 'Resumed' : 'Paused'}: ${view.title}`, detail: null, status: 'APPLIED', where: 'done' })
    return { result: action === 'resume' ? `Resumed. Next run ${formatLocal(new Date(view.nextRunAt), view.timezone)}.` : 'Paused.' }
  }

  const days = parseDays(args.days)
  const minuteOfDay = parseTimeOfDay(args.time)
  if (!days) return { error: 'Say which days, e.g. ["monday", "wednesday"], or all seven for every day.' }
  if (minuteOfDay === null) return { error: 'Give the time as HH:MM, e.g. "08:00".' }
  const zone = typeof args.timezone === 'string' && args.timezone.trim() ? args.timezone.trim() : timezone
  const view = await createSchedule(userId, {
    title: typeof args.title === 'string' ? args.title : '',
    job: typeof args.job === 'string' ? args.job : '',
    days,
    minuteOfDay,
    timezone: zone,
  })
  actions.push({ title: `Scheduled: ${view.title}`, detail: `${view.when} (${view.timezone})`, status: 'APPLIED', where: 'Scheduled' })
  return { result: `Scheduled ${view.when} (${view.timezone}). First run ${formatLocal(new Date(view.nextRunAt), view.timezone)}. Runs post in its own chat in Messages, called “${view.title}”.` }
}
