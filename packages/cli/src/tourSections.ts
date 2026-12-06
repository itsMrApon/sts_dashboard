import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'

/**
 * Finding a website's pages and their tour sections, without any dependencies:
 *
 * - pages: from the project's routes (Next.js app/ or pages/, Nuxt pages/).
 * - sections from the running dev server: every element tagged data-sts-step="<name>" in the
 *   page's HTML, with the text inside it (the same rule sts-ai uses on the live site).
 * - sections from the code (a GitHub repo, or this folder): the same tags in the page file and the
 *   components it imports, with the words written there.
 * - tagging: untagged <section> elements get data-sts-step="<name>" added in the code.
 */

export type Section = { name: string; text: string }
export type Page = { path: string; file: string }

const SECTION_NAME = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,59}$/u
const SECTION_TEXT_MAX = 1500
const SKIP_TEXT_IN = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe'])
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const CODE_EXT = ['.tsx', '.jsx', '.ts', '.js', '.vue']
const IGNORED_DIRS = new Set(['node_modules', '.next', '.nuxt', '.output', 'dist', 'build', '.git', 'out', 'coverage'])

/* ---------- pages ---------- */

function walk(dir: string, visit: (file: string) => void, depth = 0) {
  if (depth > 12 || !existsSync(dir)) return
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, visit, depth + 1)
    else visit(full)
  }
}

/** Every static page of the site (dynamic routes like /blog/[slug] are left out: they have no single page to tour). */
export function listPages(root: string): Page[] {
  const pages = new Map<string, string>()
  const add = (path: string, file: string) => {
    if (!pages.has(path)) pages.set(path, file)
  }
  for (const base of ['app', 'src/app']) {
    const dir = join(root, base)
    walk(dir, (file) => {
      if (!/^page\.(tsx|jsx|ts|js|mdx)$/.test(basename(file))) return
      const segments = relative(dir, dirname(file)).split(/[\\/]/).filter(Boolean)
      if (segments.some((s) => s.startsWith('_') || s.startsWith('@') || s.includes('[') || s === 'api')) return
      add(`/${segments.filter((s) => !/^\(.*\)$/.test(s)).join('/')}`, file)
    })
  }
  // With the App Router, a pages/ folder is often just components: only read it when app/ has no pages.
  for (const base of pages.size ? [] : ['pages', 'src/pages']) {
    const dir = join(root, base)
    walk(dir, (file) => {
      const ext = extname(file)
      if (!CODE_EXT.includes(ext)) return
      const rel = relative(dir, file).slice(0, -ext.length).split(/[\\/]/)
      if (rel[0] === 'api' || rel.some((s) => s.startsWith('_') || s.includes('['))) return
      if (rel.at(-1) === 'index') rel.pop()
      add(`/${rel.join('/')}`, file)
    })
  }
  return [...pages.entries()]
    .map(([path, file]) => ({ path: path === '/' ? '/' : path.replace(/\/+$/, ''), file }))
    .sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)))
}

/* ---------- sections in HTML (the running dev server) ---------- */

function decode(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
}

function attributesOf(raw: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  for (const match of raw.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attributes[match[1].toLowerCase()] = decode(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attributes
}

function tidy(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, SECTION_TEXT_MAX)
}

/** Every data-sts-step section in rendered HTML with its visible text (Bangla and every script kept as is). */
export function sectionsFromHtml(html: string): Section[] {
  const order: string[] = []
  const texts = new Map<string, string>()
  const stack: { section: string | null; skip: boolean; tag: string }[] = []
  const append = (value: string) => {
    const name = [...stack].reverse().find((entry) => entry.section)?.section
    if (!name || stack.some((entry) => entry.skip)) return
    const current = texts.get(name) ?? ''
    if (current.length < SECTION_TEXT_MAX * 2) texts.set(name, current + value)
  }
  const tag = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g
  let last = 0
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    append(decode(html.slice(last, match.index)))
    last = tag.lastIndex
    if (!match[2]) continue
    const name = match[2].toLowerCase()
    if (match[1]) {
      append('\n')
      const index = stack.map((entry) => entry.tag).lastIndexOf(name)
      if (index !== -1) stack.length = index
      continue
    }
    const attributes = attributesOf(match[3])
    const raw = attributes['data-sts-step']
    const section = raw && SECTION_NAME.test(raw) && !texts.has(raw) ? raw : null
    if (section) {
      order.push(section)
      texts.set(section, '')
    }
    append('\n')
    if (name === 'img' && attributes.alt && /\s/.test(attributes.alt.trim())) append(` ${attributes.alt} `)
    if (VOID.has(name) || match[3].trimEnd().endsWith('/')) continue
    if (SKIP_TEXT_IN.has(name)) {
      // Skip straight to the closing tag: script and style bodies can hold "<" that isn't a tag.
      const close = html.toLowerCase().indexOf(`</${name}`, tag.lastIndex)
      tag.lastIndex = close === -1 ? html.length : close
      last = tag.lastIndex
      continue
    }
    stack.push({ section, skip: 'hidden' in attributes || attributes['aria-hidden'] === 'true', tag: name })
  }
  return order.map((name) => ({ name, text: tidy(texts.get(name) ?? '') }))
}

/** Reads one page of the running dev server. */
export async function sectionsFromDevServer(devUrl: string, path: string): Promise<{ ok: true; sections: Section[] } | { ok: false; error: string }> {
  const url = new URL(path, devUrl)
  try {
    const res = await fetch(url, { headers: { Accept: 'text/html', 'User-Agent': 'sts-ai-cli-tour' }, signal: AbortSignal.timeout(60_000) })
    if (!res.ok) return { ok: false, error: `${url} answered ${res.status}.` }
    return { ok: true, sections: sectionsFromHtml(await res.text()) }
  } catch {
    return { ok: false, error: `Could not open ${url}. Is the dev server running?` }
  }
}

/* ---------- sections in the code (a repo, or this folder) ---------- */

type Block = { file: string; tag: string; openStart: number; openEnd: number; close: number; attrs: Record<string, string>; line: number }

/** Where an element opened at `openEnd` closes: its matching </tag>, counting nested ones of the same tag. */
function closeOf(source: string, tag: string, from: number): number {
  const pattern = new RegExp(`<(/?)${tag}(?=[\\s>/])`, 'g')
  pattern.lastIndex = from
  let depth = 1
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    if (match[1]) {
      depth--
      if (depth === 0) return match.index
    } else {
      // A self-closing one of the same tag doesn't nest.
      const end = source.indexOf('>', match.index)
      if (end !== -1 && source[end - 1] !== '/') depth++
    }
  }
  return source.length
}

/** The end of an opening tag that starts at `start`, skipping `>` inside {…} and quotes. */
function openTagEnd(source: string, start: number): number {
  let braces = 0
  let quote: string | null = null
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '{') braces++
    else if (ch === '}') braces--
    else if (ch === '>' && braces === 0) return i + 1
  }
  return source.length
}

/** Static attributes of a JSX/Vue opening tag (`id="x"`, `data-sts-step='y'`, `className="a b"`). */
function staticAttributes(openTag: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  for (const match of openTag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*["'`]([^"'`]*)["'`]\s*\})/g)) {
    attributes[match[1]] = match[2] ?? match[3] ?? match[4] ?? ''
  }
  return attributes
}

/** <section> elements and anything already tagged with data-sts-step, top level only, in source order. */
export function blocksIn(file: string, source: string): Block[] {
  const blocks: Block[] = []
  const opening = /<([a-zA-Z][\w.]*)(?=[\s>/])/g
  for (let match = opening.exec(source); match; match = opening.exec(source)) {
    const tag = match[1]
    const openEnd = openTagEnd(source, match.index)
    const openTag = source.slice(match.index, openEnd)
    const tagged = /\bdata-sts-step\s*=/.test(openTag)
    if (tag !== 'section' && !tagged) continue
    if (openTag.endsWith('/>')) continue
    blocks.push({
      file,
      tag,
      openStart: match.index,
      openEnd,
      close: closeOf(source, tag, openEnd),
      attrs: staticAttributes(openTag),
      line: source.slice(0, match.index).split('\n').length,
    })
  }
  // Keep the outermost ones: a section inside a tagged section is part of it.
  return blocks.filter((block) => !blocks.some((other) => other !== block && other.openStart < block.openStart && other.close >= block.close))
}

/** "flex items-center gap-2 md:px-4": class names, not words a visitor reads. */
function looksLikeClasses(value: string): boolean {
  const tokens = value.trim().split(/\s+/)
  if (!tokens.every((token) => /^[\w:/[\].#%!-]+$/.test(token))) return false
  return tokens.filter((token) => /[-:[]/.test(token)).length * 2 >= tokens.length
}

/** The words written in a piece of JSX/Vue: text between tags and string literals inside {…}. */
export function textOfCode(code: string): string {
  const withoutComments = code.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
  const literals = (expression: string) =>
    [...expression.matchAll(/(["'`])((?:(?!\1)[^\\]|\\.){2,})\1/g)]
      .map((m) => m[2])
      .filter((value) => /\s/.test(value.trim()) && /\p{L}/u.test(value) && !looksLikeClasses(value))
      .join(' ')
  let out = ''
  let i = 0
  while (i < withoutComments.length) {
    const ch = withoutComments[i]
    if (ch === '<') {
      const end = openTagEnd(withoutComments, i)
      const tagText = withoutComments.slice(i, end)
      const alt = tagText.match(/\balt\s*=\s*["']([^"']*\s[^"']*)["']/)
      if (alt) out += ` ${alt[1]} `
      out += '\n'
      i = end
    } else if (ch === '{') {
      let depth = 0
      let j = i
      for (; j < withoutComments.length; j++) {
        if (withoutComments[j] === '{') depth++
        else if (withoutComments[j] === '}') {
          depth--
          if (depth === 0) break
        }
      }
      out += ` ${literals(withoutComments.slice(i + 1, j))} `
      i = j + 1
    } else {
      out += ch
      i++
    }
  }
  return tidy(decode(out))
}

/** tsconfig/jsconfig "@/*" style aliases → folders. */
function aliasesOf(root: string): [string, string][] {
  for (const name of ['tsconfig.json', 'jsconfig.json']) {
    const file = join(root, name)
    if (!existsSync(file)) continue
    try {
      // Comments and trailing commas are common in tsconfig.
      const json = JSON.parse(
        readFileSync(file, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '')
          .replace(/,(\s*[}\]])/g, '$1'),
      ) as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } }
      const base = join(root, json.compilerOptions?.baseUrl ?? '.')
      return Object.entries(json.compilerOptions?.paths ?? {})
        .filter(([key, targets]) => key.endsWith('/*') && targets[0]?.endsWith('/*'))
        .map(([key, targets]) => [key.slice(0, -1), join(base, targets[0].slice(0, -1))])
    } catch {
      continue
    }
  }
  return existsSync(join(root, 'src')) ? [['@/', join(root, 'src')], ['~/', join(root, 'src')]] : [['@/', root], ['~/', root]]
}

function resolveImport(root: string, from: string, spec: string, aliases: [string, string][]): string | null {
  let base: string | null = null
  if (spec.startsWith('.')) base = resolve(dirname(from), spec)
  else {
    const alias = aliases.find(([prefix]) => spec.startsWith(prefix))
    if (alias) base = join(alias[1], spec.slice(alias[0].length))
  }
  if (!base || !base.startsWith(root)) return null
  for (const candidate of [base, ...CODE_EXT.map((ext) => base + ext), ...CODE_EXT.map((ext) => join(base!, `index${ext}`))]) {
    if (existsSync(candidate) && statSync(candidate).isFile() && CODE_EXT.includes(extname(candidate))) return candidate
  }
  return null
}

const slug = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

/** A section name for an untagged block: its id, else its component's file name, else its first words. */
function nameFor(block: Block, source: string, taken: Set<string>): string {
  const fromFile = basename(block.file, extname(block.file))
  const candidates = [
    block.attrs.id,
    /^(index|page)$/i.test(fromFile) ? '' : fromFile.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/section$/i, ''),
    textOfCode(source.slice(block.openEnd, block.close)).split(/\s+/).slice(0, 3).join(' '),
    'section',
  ]
  const base = candidates.map((value) => slug(value ?? '')).find((value) => value && SECTION_NAME.test(value)) ?? 'section'
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`
  taken.add(name)
  return name
}

/** Local components a file imports, by the name it uses for them. */
function importsOf(root: string, file: string, source: string, aliases: [string, string][]): Map<string, string> {
  const imports = new Map<string, string>()
  for (const match of source.matchAll(/^\s*import\s+([A-Z][\w]*)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s+["']([^"']+)["']/gm)) {
    const target = resolveImport(root, file, match[3], aliases)
    if (!target) continue
    if (match[1]) imports.set(match[1], target)
    for (const named of (match[2] ?? '').split(',')) {
      const local = named.split(/\s+as\s+/).pop()?.trim()
      if (local && /^[A-Z]/.test(local)) imports.set(local, target)
    }
  }
  return imports
}

/**
 * The page's sections in the order a visitor scrolls through them: the page file's own sections and
 * the components it renders, followed into each component where it is used (two levels deep).
 */
function orderedBlocks(root: string, pageFile: string): { block: Block; source: string }[] {
  const aliases = aliasesOf(root)
  const out: { block: Block; source: string }[] = []
  const visit = (file: string, depth: number, trail: Set<string>) => {
    const source = readFileSync(file, 'utf8')
    const blocks = blocksIn(file, source)
    const imports = importsOf(root, file, source, aliases)
    const uses = [...source.matchAll(/<([A-Z][\w]*)\b/g)]
      .map((match) => ({ at: match.index ?? 0, target: imports.get(match[1]) }))
      // A component used inside a section is part of that section's text, not a section of its own.
      .filter((use) => use.target && !blocks.some((block) => block.openStart < use.at && use.at < block.close))
    const items = [
      ...blocks.map((block) => ({ at: block.openStart, block, target: undefined as string | undefined })),
      ...uses.map((use) => ({ at: use.at, block: undefined as Block | undefined, target: use.target })),
    ].sort((a, b) => a.at - b.at)
    for (const item of items) {
      if (item.block) out.push({ block: item.block, source })
      else if (item.target && depth < 2 && !trail.has(item.target)) visit(item.target, depth + 1, new Set([...trail, item.target]))
    }
  }
  visit(pageFile, 0, new Set([pageFile]))
  // A component rendered twice still has one place in the tour.
  const seen = new Set<string>()
  return out.filter(({ block }) => {
    const key = `${block.file}:${block.openStart}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export type TagPlan = { file: string; line: number; name: string; insertAt: number }

/** What tagging would add: data-sts-step="<name>" on each untagged <section> of the page. */
export function planTags(root: string, pageFile: string): TagPlan[] {
  const ordered = orderedBlocks(root, pageFile)
  const taken = new Set(ordered.map(({ block }) => block.attrs['data-sts-step']).filter(Boolean))
  const plans: TagPlan[] = []
  for (const { block, source } of ordered) {
    if (block.attrs['data-sts-step']) continue
    // Right after the tag name: <section data-sts-step="pricing" className=…>
    plans.push({ file: block.file, line: block.line, name: nameFor(block, source, taken), insertAt: block.openStart + 1 + block.tag.length })
  }
  return plans
}

/** Adds the tags (each file is backed up once as <file>.bak-sts-ai). Returns the files changed. */
export function applyTags(plans: TagPlan[]): string[] {
  const byFile = new Map<string, TagPlan[]>()
  for (const plan of plans) byFile.set(plan.file, [...(byFile.get(plan.file) ?? []), plan])
  for (const [file, list] of byFile) {
    let source = readFileSync(file, 'utf8')
    const backup = `${file}.bak-sts-ai`
    if (!existsSync(backup)) copyFileSync(file, backup)
    // From the end, so earlier offsets stay right.
    for (const plan of [...list].sort((a, b) => b.insertAt - a.insertAt)) {
      source = `${source.slice(0, plan.insertAt)} data-sts-step="${plan.name}"${source.slice(plan.insertAt)}`
    }
    writeFileSync(file, source)
  }
  return [...byFile.keys()]
}

/** The JSX a component returns: every `return (…)` block (the markup, not the code around it). */
function returnedMarkup(source: string): string {
  const parts: string[] = []
  const pattern = /\breturn\s*\(/g
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    let depth = 0
    let i = match.index + match[0].length - 1
    for (; i < source.length; i++) {
      if (source[i] === '(') depth++
      else if (source[i] === ')' && --depth === 0) break
    }
    const body = source.slice(match.index + match[0].length, i)
    if (/<[A-Za-z]/.test(body)) parts.push(body)
  }
  // Vue: the <template> block.
  const template = source.match(/<template>([\s\S]*)<\/template>/)
  if (template) parts.push(template[1])
  return parts.join('\n')
}

/** Text of a piece of markup plus the text of the local components it renders (two levels deep). */
function deepText(root: string, file: string, markup: string, aliases: [string, string][], depth: number, seen: Set<string>): string {
  const own = textOfCode(markup)
  if (depth >= 2) return own
  const imports = importsOf(root, file, readFileSync(file, 'utf8'), aliases)
  const parts = [own]
  for (const match of markup.matchAll(/<([A-Z][\w]*)\b/g)) {
    const target = imports.get(match[1])
    if (!target || seen.has(target)) continue
    seen.add(target)
    parts.push(deepText(root, target, returnedMarkup(readFileSync(target, 'utf8')), aliases, depth + 1, seen))
  }
  return tidy(parts.filter(Boolean).join('\n'))
}

/** The tagged sections of a page as written in its code (page file + its components). */
export function sectionsFromCode(root: string, pageFile: string): Section[] {
  const aliases = aliasesOf(root)
  const sections: Section[] = []
  const seen = new Set<string>()
  for (const { block, source } of orderedBlocks(root, pageFile)) {
    const name = block.attrs['data-sts-step']
    if (!name || !SECTION_NAME.test(name) || seen.has(name)) continue
    seen.add(name)
    sections.push({ name, text: deepText(root, block.file, source.slice(block.openEnd, block.close), aliases, 0, new Set([block.file])) })
  }
  return sections
}
