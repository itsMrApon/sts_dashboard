// Applies the Prisma migrations to every region's database: the US one (DATABASE_URL) first, then
// Europe and Asia (DATABASE_URL_EU, DATABASE_URL_ASIA) when they are set. Runs at container start.
//
// A failed migration stops the start, so scripts/deploy.sh puts the previous version back. The one
// exception is a Europe or Asia database that cannot be reached at all: the site still starts for
// everyone else, instead of one provider outage taking all regions down.
import { spawnSync } from 'node:child_process'

const REGIONS = [
  { name: 'us', env: 'DATABASE_URL' },
  { name: 'eu', env: 'DATABASE_URL_EU' },
  { name: 'asia', env: 'DATABASE_URL_ASIA' },
]
const REACH_ATTEMPTS = 3
// P1001 can't reach, P1002 timed out, P1008 operation timed out, P1017 connection closed.
const UNREACHABLE = /\bP10(01|02|08|17)\b/

const log = (message) => console.log(`[migrate] ${message}`)

/** Host, port and database, without the login: what tells two databases apart (and is safe to print). */
function target(url) {
  const { hostname, port, pathname } = new URL(url)
  return `${hostname.replace('-pooler.', '.')}:${port || 5432}${pathname}`
}

const databases = REGIONS.flatMap(({ name, env }) => {
  const url = process.env[env]?.trim()
  return url ? [{ name, env, url }] : []
})
if (databases[0]?.name !== 'us') {
  console.error('[migrate] DATABASE_URL is not set')
  process.exit(1)
}

const seen = new Map()
for (const { env, url } of databases) {
  let where
  try {
    where = target(url)
  } catch {
    console.error(`[migrate] ${env} is not a valid database address`)
    process.exit(1)
  }
  if (seen.has(where)) {
    console.error(`[migrate] ${env} and ${seen.get(where)} point at the same database; each region needs its own`)
    process.exit(1)
  }
  seen.set(where, env)
}

for (const { name, url } of databases) {
  for (let attempt = 1; ; attempt++) {
    log(`${name}: applying migrations`)
    const run = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8' })
    const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim()
    console.log(output)
    if (run.status === 0) break
    const unreachable = UNREACHABLE.test(output)
    if (unreachable && attempt < REACH_ATTEMPTS) {
      // A free Neon database that was asleep can need a moment.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000)
      continue
    }
    if (unreachable && name !== 'us') {
      console.error(`[migrate] ${name}: NOT REACHABLE, its migrations were not applied. Accounts in this region will not work until it is back and the app is restarted.`)
      break
    }
    console.error(`[migrate] ${name}: failed`)
    process.exit(1)
  }
}
log(`done: ${databases.map(({ name }) => name).join(', ')}`)
