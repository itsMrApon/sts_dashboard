import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { bold, cyan, dim, green, red, type Ask } from './ui.js'

/**
 * `sts-ai openreply`: OpenReply (open-source Instagram comment-to-DM, MIT) on the creator's own
 * Docker, ready to connect to their sts-ai Brain. It clones the repo, writes `.env` (new secrets
 * only where there are none, so a re-run never breaks saved Instagram tokens), moves the web port
 * off 3000, starts Postgres, Redis, web, worker and cron, and waits for /api/health.
 *
 * OpenReply's own API is read-only, so campaigns are written by the creator's AI agent from the
 * Brain and made in the OpenReply dashboard; sts-ai reads them back with /openreply.
 */

export const OPENREPLY_REPO = 'https://github.com/diwennee/openreply'
export const OPENREPLY_PORT = 3040
const COMPOSE_FILES = ['-f', 'docker-compose.yml', '-f', 'docker-compose.app.yml']
const HEALTH_WAIT_MS = 4 * 60 * 1000

/** Values in OpenReply's .env.example that mean "not set yet". */
const PLACEHOLDERS = new Set([
  '',
  'replace-with-a-strong-random-secret',
  'replace-with-a-webhook-verify-token',
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  're_...',
  'OpenReply <login@example.com>',
  'http://localhost:3000',
])

export type OpenReplyOptions = {
  dir: string
  port: number
  publicUrl?: string
  email?: string
  /** Connect the creator's AI agent to the Brain too (skipped with --no-brain). */
  brain: boolean
  write: boolean
  stsBaseUrl: string
  /** What the Brain step will change, for the plan (null when it is skipped). */
  brainPlan: string[] | null
  /** Logs in to sts-ai if needed and gives the AI agent the sts-ai MCP server. */
  connectBrain: () => Promise<void>
}

type EnvFile = { lines: string[] }

function readEnv(path: string): EnvFile {
  return { lines: existsSync(path) ? readFileSync(path, 'utf8').split('\n') : [] }
}

function envValue(env: EnvFile, key: string): string | null {
  const line = env.lines.find((l) => l.startsWith(`${key}=`))
  return line === undefined ? null : line.slice(key.length + 1).trim().replace(/^"(.*)"$/, '$1')
}

const isUnset = (value: string | null) => value === null || PLACEHOLDERS.has(value)

/** Sets KEY=value in place (also over a commented `# KEY=` example line), or adds it at the end. */
function setEnv(env: EnvFile, key: string, value: string) {
  const line = `${key}=${value}`
  const at = env.lines.findIndex((l) => l.startsWith(`${key}=`))
  if (at >= 0) {
    env.lines[at] = line
    return
  }
  const commented = env.lines.findIndex((l) => new RegExp(`^#\\s*${key}=`).test(l))
  if (commented >= 0) env.lines[commented] = line
  else env.lines.push(line)
}

const randomHex = () => randomBytes(32).toString('hex')

/** True when the command exits 0 within 20 s (a stopped Docker Desktop can hang `docker info`). */
function runs(command: string, args: string[]): boolean {
  const result = spawnSync(command, args, { stdio: 'ignore', timeout: 20_000 })
  return !result.error && result.status === 0
}

/** Docker (running), Compose v2 and git, or a clear way to get them. */
function checkTools() {
  if (!runs('git', ['--version'])) throw new Error('git is not installed. Install it (https://git-scm.com/downloads), then run this again.')
  if (!runs('docker', ['--version'])) {
    throw new Error('Docker is not installed. Install Docker Desktop (https://docs.docker.com/get-docker/), start it, then run this again.')
  }
  if (!runs('docker', ['info', '--format', '{{.ServerVersion}}'])) {
    throw new Error('Docker is installed but not running. Start Docker Desktop (or the Docker service), then run this again.')
  }
  if (!runs('docker', ['compose', 'version'])) {
    throw new Error('Docker Compose v2 is missing (`docker compose`). Update Docker Desktop, or install the compose plugin, then run this again.')
  }
}

function httpsOrigin(value: string): string | null {
  const raw = value.trim()
  if (!raw) return null
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    return url.protocol === 'https:' || local ? url.origin : null
  } catch {
    return null
  }
}

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

type Mailer = { kind: 'resend'; key: string; from: string } | { kind: 'smtp'; url: string; from: string } | { kind: 'keep' } | { kind: 'later' }

/** How OpenReply emails its sign-in links (it has no passwords). Keys come from the terminal or env, never flags. */
async function pickMailer(env: EnvFile, publicUrl: string, ask: Ask | null): Promise<Mailer> {
  const hasResend = !isUnset(envValue(env, 'RESEND_API_KEY'))
  const hasSmtp = !isUnset(envValue(env, 'EMAIL_SERVER'))
  if (hasResend || hasSmtp) return { kind: 'keep' }
  const defaultFrom = `OpenReply <login@${new URL(publicUrl).hostname}>`
  if (!ask) {
    const key = process.env.OPENREPLY_RESEND_API_KEY?.trim()
    const url = process.env.OPENREPLY_EMAIL_SERVER?.trim()
    const from = process.env.OPENREPLY_EMAIL_FROM?.trim() || defaultFrom
    if (url) return { kind: 'smtp', url, from }
    if (key) return { kind: 'resend', key, from }
    return { kind: 'later' }
  }
  const choice = await ask.choose(
    'OpenReply signs you in with an emailed link. How should it send that email?',
    [
      { value: 'resend', label: 'A Resend API key (resend.com, free tier)' },
      { value: 'smtp', label: 'My own SMTP server (smtps://user:password@host:465)' },
      { value: 'later', label: 'Later: I will set RESEND_API_KEY or EMAIL_SERVER in .env myself' },
    ],
    'resend',
  )
  if (choice === 'later') return { kind: 'later' }
  const secret = await ask.secret(choice === 'resend' ? 'Resend API key (re_…, hidden)' : 'SMTP address (hidden)')
  if (!secret) return { kind: 'later' }
  const from = await ask.text('Send sign-in emails from (a sender your mail service allows)', defaultFrom)
  return choice === 'resend' ? { kind: 'resend', key: secret, from } : { kind: 'smtp', url: secret, from }
}

async function waitForHealth(port: number): Promise<{ up: boolean; status: string | null }> {
  const deadline = Date.now() + HEALTH_WAIT_MS
  let up = false
  let status: string | null = null
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://localhost:${port}/api/health`, { signal: AbortSignal.timeout(5000) })
      up = true
      const body = (await res.json().catch(() => null)) as { status?: unknown } | null
      status = typeof body?.status === 'string' ? body.status : null
      // "degraded" right after start is the worker's first heartbeat still to come: give it a moment.
      if (status === 'ok') break
    } catch {
      // not answering yet
    }
    await new Promise((r) => setTimeout(r, 3000))
  }
  return { up, status }
}

export async function installOpenReply(options: OpenReplyOptions, ask: Ask | null) {
  const dir = resolve(options.dir)
  const port = options.port
  console.log(`\n${bold('OpenReply')} ${dim('Instagram comment-to-DM on your own Docker, written from your sts-ai Brain')}`)

  checkTools()
  console.log(`  ${green('✓')} Docker, Compose and git are ready.`)

  const already = existsSync(join(dir, 'docker-compose.app.yml'))
  if (!already && existsSync(dir) && readdirSync(dir).length > 0) {
    throw new Error(`${dir} is not empty and is not an OpenReply folder. Pick another with --dir.`)
  }
  const envPath = join(dir, '.env')
  const existingEnv = readEnv(envPath)

  // The public address: Meta's webhook and sts-ai both reach OpenReply through it.
  let publicUrl = options.publicUrl ? httpsOrigin(options.publicUrl) : null
  if (options.publicUrl && !publicUrl) throw new Error(`--public-url must be an https address: ${options.publicUrl}`)
  const savedUrl = envValue(existingEnv, 'NEXTAUTH_URL')
  if (!publicUrl && ask) {
    console.log(dim('\n  Meta (for Instagram) and sts-ai both need to reach OpenReply over https, for example a Cloudflare Tunnel'))
    console.log(dim(`  or a domain pointed at http://localhost:${port}. Enter localhost only to look around first.`))
    while (!publicUrl) {
      publicUrl = httpsOrigin(await ask.text('Public https address for OpenReply', isUnset(savedUrl) ? '' : (savedUrl ?? '')))
      if (!publicUrl) console.log(`  ${red('✗')} That isn't an https address.`)
    }
  }
  if (!publicUrl && !isUnset(savedUrl)) publicUrl = httpsOrigin(savedUrl ?? '')
  if (!publicUrl) throw new Error('Pass --public-url https://openreply.your-domain.com (Meta and sts-ai reach OpenReply there).')

  let email = options.email?.trim() ?? ''
  if (email && !looksLikeEmail(email)) throw new Error(`Not an email address: ${email}`)
  const savedEmails = envValue(existingEnv, 'ALLOWED_EMAILS')
  if (!email && ask) {
    while (!looksLikeEmail(email)) {
      email = await ask.text('Your email (the only one allowed to sign in)', savedEmails ?? '')
      if (!looksLikeEmail(email)) console.log(`  ${red('✗')} That isn't an email address.`)
    }
  }
  if (!email && !savedEmails) throw new Error('Pass --email you@example.com (only that address can sign in to OpenReply).')

  const mailer = await pickMailer(existingEnv, publicUrl, ask)

  const steps = [
    already ? `use the OpenReply already in ${dir}` : `download OpenReply into ${dir} (${OPENREPLY_REPO})`,
    `serve it on http://localhost:${port} (port moved off 3000, which sts-ai and most dev servers use)`,
    `write ${join(dir, '.env')}: address ${publicUrl}, sign-in for ${email || savedEmails}, new secrets only where none are set`,
    ...(options.brainPlan ?? []),
    'build and start Postgres, Redis, web, worker and cron with Docker Compose (the first build takes a few minutes)',
  ]
  console.log('\nThis will:')
  for (const line of steps) console.log(`  • ${line}`)
  if (!options.write) {
    if (!ask) {
      console.log(`\nNothing was changed. Run again with ${bold('--write')} to do it.\n`)
      return
    }
    if (!(await ask.yes('\n  Go ahead?', true))) {
      console.log('\n  Nothing was changed.\n')
      return
    }
  }

  // 1. The code.
  if (!already) {
    console.log(dim(`\n  Downloading OpenReply…`))
    const clone = spawnSync('git', ['clone', '--depth', '1', OPENREPLY_REPO, dir], { stdio: 'inherit' })
    if (clone.status !== 0) throw new Error(`Could not download OpenReply. Try: git clone ${OPENREPLY_REPO} ${dir}`)
  }

  // 2. The web port.
  const composePath = join(dir, 'docker-compose.app.yml')
  const compose = readFileSync(composePath, 'utf8')
  const moved = compose.replace(/"\d+:3000"/, `"${port}:3000"`)
  if (moved !== compose) writeFileSync(composePath, moved)
  else if (!compose.includes(`"${port}:3000"`)) console.log(`  ${red('!')} Could not find the web port in docker-compose.app.yml; set it to "${port}:3000" yourself.`)
  console.log(`  ${green('✓')} Web port set to ${port}.`)

  // 3. Settings. Secrets are only made where there are none: a new ENCRYPTION_KEY would lock
  // OpenReply out of the Instagram tokens it already saved.
  if (!existsSync(envPath)) copyFileSync(join(dir, '.env.example'), envPath)
  const env = readEnv(envPath)
  setEnv(env, 'NEXTAUTH_URL', publicUrl)
  for (const key of ['NEXTAUTH_SECRET', 'CRON_SECRET', 'ENCRYPTION_KEY', 'WEBHOOK_VERIFY_TOKEN']) {
    if (isUnset(envValue(env, key))) setEnv(env, key, randomHex())
  }
  if (email) {
    const allowed = (envValue(env, 'ALLOWED_EMAILS') ?? '').split(',').map((e) => e.trim()).filter(Boolean)
    if (!allowed.some((e) => e.toLowerCase() === email.toLowerCase())) allowed.push(email)
    setEnv(env, 'ALLOWED_EMAILS', allowed.join(','))
  }
  if (mailer.kind === 'resend') {
    setEnv(env, 'RESEND_API_KEY', mailer.key)
    setEnv(env, 'EMAIL_FROM', mailer.from)
  } else if (mailer.kind === 'smtp') {
    setEnv(env, 'EMAIL_SERVER', mailer.url)
    setEnv(env, 'EMAIL_FROM', mailer.from)
  }
  writeFileSync(envPath, env.lines.join('\n'), { mode: 0o600 })
  chmodSync(envPath, 0o600)
  console.log(`  ${green('✓')} Settings saved in .env ${dim('(readable only by you; secrets are not shown)')}.`)

  // 4. The Brain, before the long build, so the browser approval isn't waiting behind it.
  if (options.brain) await options.connectBrain()

  // 5. Start it.
  console.log(dim('\n  Building and starting OpenReply with Docker Compose…\n'))
  const up = spawnSync('docker', ['compose', ...COMPOSE_FILES, 'up', '-d', '--build'], { cwd: dir, stdio: 'inherit' })
  if (up.status !== 0) {
    throw new Error(`Docker Compose failed. Fix the error above, then run: cd ${dir} && docker compose ${COMPOSE_FILES.join(' ')} up -d --build`)
  }
  if (process.stdout.isTTY) process.stdout.write(`\n  Waiting for OpenReply on http://localhost:${port}…`)
  const health = await waitForHealth(port)
  if (process.stdout.isTTY) process.stdout.write('\r\x1b[2K')
  if (!health.up) {
    console.log(`  ${red('✗')} OpenReply did not answer yet. See: cd ${dir} && docker compose ${COMPOSE_FILES.join(' ')} logs web`)
  } else if (health.status === 'ok') {
    console.log(`  ${green('✓')} OpenReply is running on http://localhost:${port} (database, Redis and worker healthy).`)
  } else {
    console.log(`  ${green('✓')} OpenReply answers on http://localhost:${port}. ${dim('The worker is still starting; /api/health turns ok once it reports in.')}`)
  }

  const partnerPage = `${options.stsBaseUrl}/integrations/partners?kind=openreply`
  console.log(`\n${bold('Next')}`)
  console.log(`  1. Point ${cyan(publicUrl)} at ${cyan(`http://localhost:${port}`)} (Cloudflare Tunnel, or your domain), then sign in there with ${bold(email || 'your email')}.`)
  if (mailer.kind === 'later') console.log(`     ${red('!')} Set RESEND_API_KEY (or EMAIL_SERVER) and EMAIL_FROM in ${envPath} first, then run this again: sign-in links are emailed.`)
  console.log(`  2. In OpenReply → Settings, connect Instagram: Zernio (no Meta app), or your own Meta app with`)
  console.log(`     webhook ${cyan(`${publicUrl}/api/webhook`)}, redirect ${cyan(`${publicUrl}/api/instagram/callback`)}, verify token WEBHOOK_VERIFY_TOKEN in .env.`)
  console.log(`  3. In OpenReply → API & MCP, make a service key. In ${cyan(partnerPage)} paste`)
  console.log(`     ${cyan(`${publicUrl}/api/mcp`)} and the key (Bearer), then Connect. Chat with ${bold('/openreply')}.`)
  console.log(`  4. Ask your AI agent: ${cyan('"Read my sts-ai business brain and offers, and write an OpenReply comment-to-DM campaign for each offer."')}`)
  console.log(dim(`     OpenReply's API is read-only, so the campaigns are made in its dashboard (Campaigns → New).`))
  console.log('')
}
