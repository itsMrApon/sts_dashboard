import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { addSiteOrigins, callTool, siteStatus } from './api.js'
import { detectSite } from './site.js'
import type { SavedLogin } from './store.js'
import { applyTags, listPages, planTags, sectionsFromCode, sectionsFromDevServer, type Page, type Section } from './tourSections.js'
import { bold, cyan, dim, green, red, type Ask } from './ui.js'

/**
 * `npx @sts-ai/cli website` (`tour` still works): the website tour from the terminal. The creator says where the site runs
 * (one or more addresses) and where to read it (the running dev server, or the GitHub repo), picks
 * pages, and the Tour assistant writes each page. The same sts-ai tools Claude Code and Antigravity
 * use (list_tour_pages, build_tour_page, set_tour_page_on), so every path ends the same way.
 */

export type TourOptions = {
  baseUrl: string
  /** --site a,b: website addresses (added to the key, never removed). */
  sites?: string
  /** --from local|github */
  from?: string
  /** --dev-url http://localhost:3000 */
  devUrl?: string
  /** --repo https://github.com/you/site (default: this folder's git remote) */
  repo?: string
  branch?: string
  /** --pages /,/pricing */
  pages?: string
  tag: boolean
  on: boolean
  replace: boolean
  write: boolean
}

type TourList = { origins: string[]; tourAssistant: { id: string; name: string } | null; pages: { pagePath: string; isPublished: boolean }[] }
type BuiltPage = { page: string; on: boolean; note: string | null; lines: { section: string; says: string; back: string }[] }

function originOf(value: string): string | null {
  const raw = value.trim()
  if (!raw) return null
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin
  } catch {
    return null
  }
}

function gitRemote(root: string): string | null {
  const res = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' })
  return res.status === 0 ? res.stdout.trim() || null : null
}

/** "git@github.com:you/site.git" and "https://github.com/you/site" → "github.com/you/site". */
const repoKey = (url: string) =>
  url
    .trim()
    .replace(/^git@([^:]+):/, '$1/')
    .replace(/^https?:\/\//, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
    .toLowerCase()

function wrap(text: string, width = 76, indent = '      '): string {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    if ((line + ' ' + word).trim().length > width) {
      lines.push(line)
      line = word
    } else line = `${line} ${word}`.trim()
  }
  if (line) lines.push(line)
  return lines.map((l) => indent + l).join('\n')
}

export async function runTour(options: TourOptions, ask: Ask | null, login: () => Promise<SavedLogin>) {
  const saved = await login()
  const tools = (name: string, args: Record<string, unknown>) => callTool(saved.mcpUrl, saved.token, name, args)

  const listed = (await tools('list_tour_pages', {})).structured as TourList | null
  if (!listed) throw new Error('sts-ai did not answer with the tour. Is the server up to date?')
  if (!listed.tourAssistant) {
    throw new Error(`Make a Tour assistant first: ${options.baseUrl}/ai-agents/assistants?new=tour`)
  }
  console.log(`\n  ${green('✓')} Tour assistant: ${bold(listed.tourAssistant.name)}`)

  // 1. Where the website runs: one or more addresses. Added to the key; never removed.
  const status = await siteStatus(options.baseUrl, saved.token)
  if (!status.configured) throw new Error('Set up the website first, in its folder: npx @sts-ai/cli init')
  let wanted: string[] = []
  if (options.sites !== undefined) wanted = options.sites.split(',').map(originOf).filter((o): o is string => Boolean(o))
  else if (ask) {
    console.log(`\n  ${bold('Your website addresses')} ${dim(`now: ${status.allowedOrigins.join(', ') || 'none'}`)}`)
    while (true) {
      const answer = await ask.text(`Add addresses, comma separated ${dim('(Enter: keep these)')}`)
      if (!answer) break
      const parsed = answer.split(',').map((part) => ({ part, origin: originOf(part) }))
      const bad = parsed.filter((item) => !item.origin)
      if (bad.length) {
        console.log(`  ${red('✗')} Not a website address: ${bad.map((item) => item.part.trim()).join(', ')}`)
        continue
      }
      wanted = parsed.map((item) => item.origin!) as string[]
      break
    }
  }
  const fresh = wanted.filter((origin) => !status.allowedOrigins.includes(origin))
  let origins = status.allowedOrigins
  if (fresh.length) {
    const result = await addSiteOrigins(options.baseUrl, saved.token, fresh)
    origins = result.allowedOrigins
    console.log(`  ${green('✓')} Website addresses: ${bold(origins.join(', '))}`)
  }

  // 2. Where to read the pages: the running dev server, or the GitHub repo.
  const here = detectSite()
  let from: 'local' | 'github' | null = options.from === 'github' || options.from === 'local' ? options.from : null
  if (!from && options.from) throw new Error('--from must be local or github')
  if (!from) {
    from = ask
      ? await ask.choose<'local' | 'github'>(
          'Where should the Tour assistant read your pages?',
          [
            { value: 'local', label: `My running dev server ${dim('(localhost: reads exactly what visitors see)')}` },
            { value: 'github', label: `My GitHub repo ${dim('(reads the text written in the code)')}` },
          ],
          'local',
        )
      : 'local'
  }

  let root: string | null = here?.root ?? null
  let cleanup: (() => void) | null = null
  let devUrl: string | null = null
  if (from === 'local') {
    const fallback = `http://localhost:${here?.devPort ?? 3000}`
    devUrl = originOf(options.devUrl ?? (ask ? await ask.text('Dev server address', fallback) : fallback))
    if (!devUrl) throw new Error('That dev server address is not valid.')
  } else {
    const remote = here ? gitRemote(here.root) : null
    const repo = options.repo ?? (ask ? await ask.text('GitHub repo', remote ?? 'https://github.com/you/your-site') : remote)
    if (!repo || repo.includes('github.com/you/your-site')) throw new Error('Give the repo: --repo https://github.com/you/your-site')
    // This folder is that repo: read (and tag) the files here instead of a copy.
    if (!(here && remote && repoKey(remote) === repoKey(repo))) {
      const dir = mkdtempSync(join(tmpdir(), 'sts-ai-tour-'))
      console.log(dim(`\n  Reading ${repo}…`))
      const args = ['clone', '--depth', '1', ...(options.branch ? ['--branch', options.branch] : []), repo, dir]
      const clone = spawnSync('git', args, { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' })
      if (clone.status !== 0) {
        rmSync(dir, { recursive: true, force: true })
        throw new Error(`git clone failed: ${(clone.stderr || '').trim().split('\n').at(-1) || 'is the repo private? Run this inside your website folder instead.'}`)
      }
      root = dir
      cleanup = () => rmSync(dir, { recursive: true, force: true })
    }
  }

  try {
    // 3. Which pages: the creator picks. Nothing is picked for them.
    const pages: Page[] = root ? listPages(root) : []
    const inTour = new Map(listed.pages.map((page) => [page.pagePath, page.isPublished]))
    let picked: string[] = []
    if (options.pages) picked = options.pages.split(',').map((p) => p.trim()).filter(Boolean)
    else if (ask) {
      if (pages.length) {
        console.log(`\n  ${bold('Pages')}`)
        pages.forEach((page, i) => {
          const state = inTour.has(page.path) ? dim(inTour.get(page.path) ? '  in the tour · on' : '  in the tour · off') : ''
          console.log(`    ${cyan(String(i + 1).padStart(2))}. ${page.path}${state}`)
        })
      }
      while (!picked.length) {
        const answer = await ask.text(pages.length ? 'Which pages? Numbers or paths, comma separated (e.g. 1,3 or /pricing)' : 'Which pages? Paths, comma separated (e.g. /, /pricing)')
        picked = answer
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => (/^\d+$/.test(part) ? (pages[Number(part) - 1]?.path ?? '') : part))
          .filter(Boolean)
      }
    }
    if (!picked.length) throw new Error('Say which pages: --pages /,/pricing')
    picked = [...new Set(picked.map((path) => (path.startsWith('/') || /^https?:/i.test(path) ? path : `/${path}`)))]

    // 4. Each page: read its sections (tag them in the code if it has none), then the Tour assistant writes it.
    const built: BuiltPage[] = []
    for (const path of picked) {
      const pathOnly = /^https?:/i.test(path) ? new URL(path).pathname : path
      const file = pages.find((page) => page.path === pathOnly)?.file ?? null
      console.log(`\n  ${bold(pathOnly)}`)

      let sections = await readSections(from, devUrl, root, file, pathOnly)
      if (sections.ok && !sections.sections.length && options.tag && root && file && root === here?.root) {
        const plans = planTags(root, file)
        if (plans.length) {
          console.log(`    No tour sections yet. Tag these in your code?`)
          for (const plan of plans) console.log(`      ${dim(`${relative(root, plan.file)}:${plan.line}`)}  data-sts-step="${plan.name}"`)
          const go = ask ? await ask.yes('    Add them?', true) : options.write
          if (go) {
            const changed = applyTags(plans)
            console.log(`    ${green('✓')} Tagged ${plans.length} section(s) in ${changed.length} file(s) ${dim('(backups: *.bak-sts-ai)')}`)
            // Give the dev server a moment to pick up the change.
            if (from === 'local') await new Promise((resolve) => setTimeout(resolve, 2500))
            sections = await readSections(from, devUrl, root, file, pathOnly)
          }
        }
      }
      if (!sections.ok) {
        console.log(`    ${red('✗')} ${sections.error}`)
        continue
      }
      const usable = sections.sections.filter((section) => section.text.length >= 20)
      if (!usable.length) {
        console.log(
          `    ${red('✗')} No tour sections with text. Wrap each part of the page in ${bold('data-sts-step="<name>"')}` +
            (root === here?.root ? '' : ', or run this inside your website folder so it can tag them for you') +
            '.',
        )
        continue
      }
      console.log(dim(`    ${usable.length} section(s): ${usable.map((section) => section.name).join(', ')}. Writing…`))

      let replace = options.replace
      if (inTour.has(pathOnly) && !replace) {
        replace = ask ? await ask.yes('    This page is already in the tour. Rewrite it?', false) : false
        if (!replace) {
          console.log(dim('    Kept as it is.'))
          continue
        }
      }
      try {
        const result = await tools('build_tour_page', {
          page: pathOnly,
          sections: usable,
          replace,
          task: 'Website tour from the sts-ai CLI',
          why: `The creator picked ${pathOnly} in \`npx @sts-ai/cli website\`.`,
        })
        const outcome = (result.structured?.result ?? null) as BuiltPage | null
        if (!outcome) throw new Error(result.text || 'No answer.')
        built.push(outcome)
        for (const line of outcome.lines) {
          console.log(`    ${cyan(line.section ? `#${line.section}` : 'greeting')}`)
          console.log(wrap(line.says))
          if (line.back) console.log(dim(wrap(`back: ${line.back}`)))
        }
        if (outcome.note) console.log(dim(`    ${outcome.note}`))
      } catch (error) {
        console.log(`    ${red('✗')} ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    // 5. On or off: new pages start off.
    const off = built.filter((page) => !page.on)
    if (off.length) {
      const turnOn = options.on || (ask ? await ask.yes(`\n  Turn ${off.length === 1 ? 'this page' : `these ${off.length} pages`} on now (records the voice)?`, false) : false)
      for (const page of turnOn ? off : []) {
        try {
          const result = await tools('set_tour_page_on', { page: page.page, on: true, task: 'Website tour from the sts-ai CLI', why: 'The creator turned it on.' })
          const note = (result.structured?.result as { note?: string } | undefined)?.note
          console.log(`  ${green('✓')} ${page.page} is on.${note ? dim(` ${note}`) : ''}`)
        } catch (error) {
          console.log(`  ${red('✗')} ${page.page}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (!turnOn) console.log(dim(`\n  Pages stay off. Turn them on here with --on, or in ${options.baseUrl}/ai-agents/assistants (Tour → Pages).`))
    }
    console.log(
      built.length
        ? `\n  ${green('✓')} ${built.length} page(s) written. Edit any line in ${cyan(`${options.baseUrl}/ai-agents/assistants`)}.\n`
        : `\n  Nothing was written.\n`,
    )
    if (built.length && !origins.some((origin) => !/localhost|127\.0\.0\.1/.test(origin))) {
      console.log(`  ${bold('Before you deploy')}: only localhost is allowed. Run again with ${bold('--site https://your-site.com')}.\n`)
    }
  } finally {
    cleanup?.()
  }
}

async function readSections(
  from: 'local' | 'github',
  devUrl: string | null,
  root: string | null,
  file: string | null,
  path: string,
): Promise<{ ok: true; sections: Section[] } | { ok: false; error: string }> {
  if (from === 'local' && devUrl) return sectionsFromDevServer(devUrl, path)
  if (!root || !file || !existsSync(file)) return { ok: false, error: `No page file for ${path} in the repo (dynamic pages can't be read from code; use the dev server).` }
  return { ok: true, sections: sectionsFromCode(root, file) }
}
