import { createInterface } from 'node:readline/promises'

/** Terminal colours (plain text when the output is not a terminal) and the question helpers. */

export const tty = Boolean(process.stdout.isTTY)
const paint = (code: number) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s)
export const bold = paint(1)
export const dim = paint(2)
export const green = paint(32)
export const red = paint(31)
export const cyan = paint(36)

export type Ask = NonNullable<ReturnType<typeof prompter>>

/** Asks in the terminal; `null` when there is no terminal to ask in. */
export function prompter() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  return {
    async text(question: string, fallback = '') {
      const answer = (await rl.question(`  ${question}${fallback ? dim(` (${fallback})`) : ''}: `)).trim()
      return answer || fallback
    },
    /** Like text, but what is typed is not shown (keys, passwords). */
    async secret(question: string) {
      process.stdout.write(`  ${question}: `)
      const muted = rl as unknown as { _writeToOutput?: (text: string) => void }
      const original = muted._writeToOutput
      muted._writeToOutput = () => undefined
      try {
        return (await rl.question('')).trim()
      } finally {
        muted._writeToOutput = original
        process.stdout.write('\n')
      }
    },
    async choose<T extends string>(question: string, options: { value: T; label: string }[], fallback: T): Promise<T> {
      console.log(`\n  ${bold(question)}`)
      options.forEach((option, i) => console.log(`    ${cyan(String(i + 1))}. ${option.label}${option.value === fallback ? dim('  (default)') : ''}`))
      const answer = (await rl.question('  › ')).trim()
      const picked = options[Number(answer) - 1]
      return picked ? picked.value : fallback
    },
    async yes(question: string, fallback: boolean) {
      const answer = (await rl.question(`  ${question} ${dim(fallback ? '[Y/n]' : '[y/N]')} `)).trim().toLowerCase()
      return answer ? answer.startsWith('y') : fallback
    },
    close: () => rl.close(),
  }
}
