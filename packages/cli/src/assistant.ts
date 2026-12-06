import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { callTool } from './api.js'
import type { SavedLogin } from './store.js'
import { bold, cyan, dim, green, red, type Ask } from './ui.js'

/**
 * `npx @sts-ai/cli assistant [id]`: an assistant's prompt, first message and language from the
 * terminal. The prompt opens in $EDITOR. Changes go through update_assistant, like the creator's AI
 * agent: they wait for the creator's OK in sts-ai → Notifications (or apply at once if "always allowed").
 */

type Assistant = {
  id: string
  name: string
  madeFor: string | null
  runs: string[]
  language: string
  firstMessage: string
  prompt: string
}

const TRUNCATED = /\n…\(\d+ more characters\)$/

function editInEditor(text: string): string | null {
  const dir = mkdtempSync(join(tmpdir(), 'sts-ai-prompt-'))
  const file = join(dir, 'prompt.md')
  writeFileSync(file, text)
  const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === 'win32' ? 'notepad' : 'nano')
  try {
    const res = spawnSync(editor, [file], { stdio: 'inherit', shell: process.platform === 'win32' })
    if (res.status !== 0) return null
    return readFileSync(file, 'utf8')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function runAssistant(options: { baseUrl: string; id?: string }, ask: Ask, login: () => Promise<SavedLogin>) {
  const saved = await login()
  const tools = (name: string, args: Record<string, unknown>) => callTool(saved.mcpUrl, saved.token, name, args)

  const list = ((await tools('list_assistants', {})).structured?.assistants ?? []) as Assistant[]
  if (!list.length) throw new Error(`No assistants yet. Make one in ${options.baseUrl}/ai-agents/assistants`)
  let assistant = options.id ? list.find((item) => item.id === options.id) : undefined
  if (options.id && !assistant) throw new Error(`No assistant with id ${options.id}.`)
  if (!assistant) {
    const id = await ask.choose(
      'Which assistant?',
      list.map((item) => ({ value: item.id, label: `${item.name} ${dim(`· ${item.madeFor ?? 'main'}${item.runs.length ? ` · runs ${item.runs.join(', ')}` : ''}`)}` })),
      list[0].id,
    )
    assistant = list.find((item) => item.id === id)!
  }

  console.log(`\n  ${bold(assistant.name)} ${dim(`${assistant.madeFor ?? 'main'} · ${assistant.language === 'bn' ? 'বাংলা' : 'English'}`)}`)
  console.log(`  ${dim('First message:')} ${assistant.firstMessage || dim('(none)')}`)
  console.log(`  ${dim('Prompt:')} ${assistant.prompt.split('\n')[0]?.slice(0, 90) || dim('(empty)')}${assistant.prompt.includes('\n') ? dim(' …') : ''}`)

  const change: Record<string, string> = {}
  while (true) {
    const what = await ask.choose(
      'What do you want to change?',
      [
        { value: 'prompt', label: 'Prompt (opens your editor)' },
        { value: 'first', label: 'First message' },
        { value: 'language', label: 'Language' },
        { value: 'done', label: Object.keys(change).length ? 'Send the changes' : 'Nothing, quit' },
      ],
      'done',
    )
    if (what === 'done') break
    if (what === 'prompt') {
      if (TRUNCATED.test(assistant.prompt)) {
        console.log(`  ${red('✗')} This prompt is too long to edit here. Edit it in ${cyan(`${options.baseUrl}/ai-agents/assistants?assistant=${assistant.id}`)}.`)
        continue
      }
      const next = editInEditor(change.prompt ?? assistant.prompt)
      if (next === null) console.log(`  ${red('✗')} The editor closed with an error. Nothing changed.`)
      else if (next.trim() && next !== assistant.prompt) {
        change.prompt = next
        console.log(`  ${green('✓')} Prompt edited (${next.length.toLocaleString()} characters).`)
      } else console.log(dim('  No change.'))
    } else if (what === 'first') {
      const next = await ask.text('New first message', change.first_message ?? assistant.firstMessage)
      if (next !== assistant.firstMessage) change.first_message = next
    } else {
      change.language = await ask.choose(
        'Language',
        [
          { value: 'en', label: 'English' },
          { value: 'bn', label: 'বাংলা (Bangla)' },
        ],
        assistant.language === 'bn' ? 'bn' : 'en',
      )
      if (change.language === assistant.language) delete change.language
    }
  }
  if (!Object.keys(change).length) {
    console.log('\n  Nothing was changed.\n')
    return
  }

  const result = await tools('update_assistant', {
    assistant_id: assistant.id,
    ...change,
    task: 'Assistant edit from the sts-ai CLI',
    why: `The creator edited ${assistant.name} in \`npx @sts-ai/cli assistant\`.`,
  })
  const status = (result.structured as { status?: string } | null)?.status
  console.log(
    status === 'APPLIED'
      ? `\n  ${green('✓')} Saved. New chats and calls use it.\n`
      : `\n  ${green('✓')} Sent. Allow it in ${cyan(`${options.baseUrl}/home?notifications=1`)} (the STS button), then it's live.\n` +
          dim(`    Tip: "Always allow" there skips this step next time.\n`),
  )
}
