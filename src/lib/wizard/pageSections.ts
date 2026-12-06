import 'server-only'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { Parser } from 'htmlparser2'

/**
 * Reads one page of the creator's connected website and pulls out its tour sections: every element
 * tagged `data-sts-step="<name>"` and the text inside it, in page order. The Tour assistant writes
 * each section's script from this. Read here on the server (not sent by visitors' browsers, which
 * anyone could fake). Pages drawn only in the browser (no server rendering) have no sections in
 * their HTML; those keep the section names the SDK reported.
 */

export type PageSection = { name: string; text: string }
export type PageReadResult = { ok: true; url: string; sections: PageSection[] } | { ok: false; error: string }

const TIMEOUT_MS = 10_000
const MAX_BYTES = 2_000_000
const MAX_REDIRECTS = 3
const SECTION_TEXT_MAX = 1_500
const SECTIONS_MAX = 50
const SECTION_NAME = /^[\w-]{1,60}$/u
const SKIP_TEXT_IN = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe'])
// Tags that end a line of text, so words from two blocks don't run together.
const BLOCK = new Set(['p', 'div', 'section', 'article', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'tr', 'td', 'th', 'header', 'footer', 'button', 'a', 'span', 'label'])
// Void elements never get a close tag, so they are never pushed on the stack.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  const lower = address.toLowerCase()
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower.startsWith('::ffff:')
}

/**
 * A live site may only be read at a public address (never the server's own network). Localhost is
 * allowed only outside production, for testing against a dev server.
 */
async function allowedTarget(url: URL): Promise<string | null> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'Only http and https pages can be read.'
  const local = url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  if (local) return process.env.NODE_ENV === 'production' ? 'Localhost pages cannot be read on the live server.' : null
  try {
    const addresses = await lookup(url.hostname, { all: true })
    if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) return 'That address is not a public website.'
  } catch {
    return `Could not find ${url.hostname}.`
  }
  return null
}

async function fetchPage(start: URL): Promise<{ ok: true; url: string; html: string } | { ok: false; error: string }> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const refused = await allowedTarget(url)
    if (refused) return { ok: false, error: refused }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await fetch(url, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'sts-ai-tour-reader/1.0', Accept: 'text/html' },
        cache: 'no-store',
      })
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get('location')
        if (!next) return { ok: false, error: `The page redirected without an address (${response.status}).` }
        url = new URL(next, url)
        continue
      }
      if (!response.ok) return { ok: false, error: `The page answered ${response.status}.` }
      if (!(response.headers.get('content-type') ?? '').includes('html')) return { ok: false, error: 'That address is not an HTML page.' }
      const reader = response.body?.getReader()
      if (!reader) return { ok: false, error: 'The page was empty.' }
      const chunks: Uint8Array[] = []
      let size = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > MAX_BYTES) {
          await reader.cancel()
          break
        }
        chunks.push(value)
      }
      return { ok: true, url: url.toString(), html: Buffer.concat(chunks).toString('utf8') }
    } catch (error) {
      return { ok: false, error: controller.signal.aborted ? 'The page took too long to answer.' : error instanceof Error ? error.message : 'The page could not be read.' }
    } finally {
      clearTimeout(timer)
    }
  }
  return { ok: false, error: 'The page redirected too many times.' }
}

/** Every `data-sts-step` section in the HTML with its visible text (Bangla and all scripts kept as is). */
export function sectionsFromHtml(html: string): PageSection[] {
  const order: string[] = []
  const texts = new Map<string, string>()
  // One entry per open element: the section it starts (if any) and whether its text is skipped.
  const stack: { section: string | null; skip: boolean; tag: string }[] = []
  const openSections = () => stack.filter((entry) => entry.section).map((entry) => entry.section!)
  const skipping = () => stack.some((entry) => entry.skip)
  const append = (value: string) => {
    // Text belongs to the innermost open section only, so a page-wide wrapper doesn't swallow all.
    const name = openSections().at(-1)
    if (!name || skipping()) return
    const current = texts.get(name) ?? ''
    if (current.length < SECTION_TEXT_MAX * 2) texts.set(name, current + value)
  }

  const parser = new Parser(
    {
      onopentag(tag, attributes) {
        const raw = attributes['data-sts-step']
        const section = raw && SECTION_NAME.test(raw) ? raw : null
        if (section && !texts.has(section) && order.length < SECTIONS_MAX) {
          order.push(section)
          texts.set(section, '')
        }
        if (BLOCK.has(tag)) append('\n')
        // Image descriptions help, file-like labels ("shape", "port-img") are noise.
        if (tag === 'img' && attributes.alt && /\s/u.test(attributes.alt.trim())) append(` ${attributes.alt} `)
        if (VOID.has(tag)) return
        stack.push({ section: section && texts.has(section) ? section : null, skip: SKIP_TEXT_IN.has(tag) || 'hidden' in attributes || attributes['aria-hidden'] === 'true', tag })
      },
      ontext(text) {
        append(text)
      },
      onclosetag(tag) {
        if (VOID.has(tag)) return
        if (BLOCK.has(tag)) append('\n')
        // Close up to the matching tag (HTML in the wild is not always well nested).
        const index = stack.map((entry) => entry.tag).lastIndexOf(tag)
        if (index !== -1) stack.length = index
      },
    },
    { decodeEntities: true },
  )
  parser.write(html)
  parser.end()

  return order.map((name) => ({
    name,
    text: (texts.get(name) ?? '')
      .split('\n')
      .map((line) => line.replace(/[ \t ]+/gu, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, SECTION_TEXT_MAX),
  }))
}

/** Reads `path` on the connected website `origin` and returns its tour sections with their text. */
export async function readPageSections(origin: string, path: string): Promise<PageReadResult> {
  let url: URL
  try {
    url = new URL(path, origin)
  } catch {
    return { ok: false, error: 'That page address is not valid.' }
  }
  const page = await fetchPage(url)
  if (!page.ok) return page
  return { ok: true, url: page.url, sections: sectionsFromHtml(page.html) }
}
