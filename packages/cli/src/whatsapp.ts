import { callTool } from './api.js'
import type { SavedLogin } from './store.js'
import { bold, cyan, dim, green, red, type Ask } from './ui.js'

/**
 * `npx @sts-ai/cli init --whatsapp` (also asked by `init` when it sets up a website): the creator's
 * custom-request questions, written into their WhatsApp assistant's prompt under "## Custom
 * requests". Everything else the WhatsApp assistant does is set in AI Agents → WhatsApp → Behaviour.
 * The change goes through update_assistant: it waits for the creator's OK in Notifications.
 */

type Assistant = { id: string; name: string; madeFor: string | null; runs: string[]; prompt: string }

/** Keep in step with src/lib/whatsapp/behaviour.ts (CUSTOM_REQUESTS_HEADING, withCustomRequests). */
const HEADING = '## Custom requests'
const TRUNCATED = /\n…\(\d+ more characters\)$/
const SUGGESTED = 'What they need, quantity or size, deadline, budget, a reference link'

function withCustomRequests(prompt: string, lines: string[]): string {
  const pattern = new RegExp(`\\n*${HEADING}\\n[\\s\\S]*?(?=\\n## |$)`)
  const base = prompt.replace(pattern, '\n').trimEnd()
  if (!lines.length) return base
  const section = [
    HEADING,
    'When someone wants something made or done just for them, collect these one or two at a time, in a natural chat (not a form):',
    ...lines.map((line) => `- ${line}`),
    'Then repeat it back in a short summary so they can correct it.',
  ].join('\n')
  return base ? `${base}\n\n${section}` : section
}

function currentLines(prompt: string): string[] {
  const start = prompt.indexOf(HEADING)
  if (start < 0) return []
  const rest = prompt.slice(start + HEADING.length)
  const end = rest.search(/\n## /)
  return (end < 0 ? rest : rest.slice(0, end))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2))
}

export async function runWhatsAppIntake(options: { baseUrl: string }, ask: Ask, login: () => Promise<SavedLogin>) {
  const saved = await login()
  const tools = (name: string, args: Record<string, unknown>) => callTool(saved.mcpUrl, saved.token, name, args)
  const list = ((await tools('list_assistants', {})).structured?.assistants ?? []) as Assistant[]
  const assistant =
    list.find((item) => item.runs.includes('whatsapp')) ?? list.find((item) => item.madeFor === 'whatsapp')
  const editUrl = `${options.baseUrl}/ai-agents/assistants`
  if (!assistant) {
    console.log(
      `\n  No WhatsApp assistant yet. Make one in ${cyan(`${editUrl}?new`)} (pick WhatsApp),\n` +
        `  or connect WhatsApp in ${cyan(`${options.baseUrl}/integrations/whatsapp`)}: one is made with the first message.\n`,
    )
    return
  }

  console.log(`\n  ${bold('WhatsApp')} ${dim(`· ${assistant.name}`)}`)
  const existing = currentLines(assistant.prompt)
  if (existing.length) console.log(`  ${dim('It collects now:')} ${existing.join(', ')}`)

  const custom = await ask.yes(
    existing.length
      ? '\n  Change what it collects for custom requests?'
      : '\n  Do customers ask you for custom work on WhatsApp (made to order, a quote, a special size)?',
    !existing.length,
  )
  if (!custom) {
    console.log(dim('  No custom requests. Opening options, sales talk, leads and hand-off are in AI Agents → WhatsApp.'))
    return
  }
  if (TRUNCATED.test(assistant.prompt)) {
    console.log(`  ${red('✗')} This prompt is too long to change here. Add it under "${HEADING}" in ${cyan(`${editUrl}?assistant=${assistant.id}`)}.`)
    return
  }
  const answer = await ask.text(
    '  What should the AI collect? (separate with commas; "none" removes it)',
    existing.length ? existing.join(', ') : SUGGESTED,
  )
  const lines = (/^none$/i.test(answer.trim()) ? '' : answer)
    .split(/[,\n]/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 12)
  const prompt = withCustomRequests(assistant.prompt, lines)
  if (prompt === assistant.prompt) {
    console.log(dim('  No change.'))
    return
  }

  const result = await tools('update_assistant', {
    assistant_id: assistant.id,
    prompt,
    task: 'WhatsApp custom requests from the sts-ai CLI',
    why: `The creator set what ${assistant.name} collects for custom requests in \`npx @sts-ai/cli init --whatsapp\`.`,
  })
  const status = (result.structured as { status?: string } | null)?.status
  console.log(
    status === 'APPLIED'
      ? `  ${green('✓')} Saved. Custom requests are collected from the next message.`
      : `  ${green('✓')} Sent. Allow it in ${cyan(`${options.baseUrl}/home?notifications=1`)} (the STS button), then it's live.`,
  )
  console.log(dim(`  Opening options, sales talk, leads and hand-off: ${editUrl}?assistant=${assistant.id}`))
}
