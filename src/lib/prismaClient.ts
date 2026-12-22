import { Prisma, type PrismaClient } from '@prisma/client'
import { clientForRegion, HOME_REGION } from '@/lib/db/regionClients'
import { currentRegion, knownRegion } from '@/lib/db/regionContext'

/**
 * `prismaClient` is the database of the region this request or job works in (src/lib/db/regionContext).
 * When the region is known it hands out that region's real Prisma client. When it is not known yet
 * (the first query of a signed-in request), the query waits for the lookup and then runs there.
 */

/** A query whose region is still being looked up. Lazy like Prisma's own: it runs when awaited, once. */
class DeferredQuery implements PromiseLike<unknown> {
  readonly [Symbol.toStringTag] = 'PrismaPromise'
  private running?: Promise<unknown>

  constructor(readonly on: (client: PrismaClient) => PromiseLike<unknown>) {}

  private run(): Promise<unknown> {
    return (this.running ??= currentRegion().then((region) => this.on(clientForRegion(region))))
  }
  then<A = unknown, B = never>(ok?: ((value: unknown) => A | PromiseLike<A>) | null, fail?: ((reason: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, fail)
  }
  catch<B = never>(fail?: ((reason: unknown) => B | PromiseLike<B>) | null) {
    return this.run().catch(fail)
  }
  finally(done?: (() => void) | null) {
    return this.run().finally(done)
  }
}

type AnyFunction = (...args: unknown[]) => PromiseLike<unknown>

/** `prismaClient.lead` before the region is known: every method on it is deferred. */
function deferredModel(model: string) {
  return new Proxy({} as Record<string, unknown>, {
    get(_, method) {
      if (typeof method !== 'string' || method === 'then') return undefined
      return (...args: unknown[]) =>
        new DeferredQuery((client) => (client as unknown as Record<string, Record<string, AnyFunction>>)[model]![method]!(...args))
    },
  })
}

const MODELS = new Set(Object.values(Prisma.ModelName).map((name) => name.charAt(0).toLowerCase() + name.slice(1)))
const RAW_QUERIES = new Set(['$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe'])

async function transaction(work: unknown, ...options: unknown[]): Promise<unknown> {
  const client = clientForRegion(await currentRegion())
  const run = client.$transaction.bind(client) as unknown as AnyFunction
  // Prisma only takes its own promises in a list, so deferred ones are made on the client here.
  const ready = Array.isArray(work) ? work.map((query) => (query instanceof DeferredQuery ? query.on(client) : query)) : work
  return run(ready, ...options)
}

export const prismaClient = new Proxy({} as PrismaClient, {
  get(_, property) {
    if (property === 'then') return undefined
    const region = knownRegion()
    if (!region && typeof property === 'string') {
      if (MODELS.has(property)) return deferredModel(property)
      if (property === '$transaction') return transaction
      if (RAW_QUERIES.has(property)) {
        return (...args: unknown[]) =>
          new DeferredQuery((client) => (client as unknown as Record<string, AnyFunction>)[property]!(...args))
      }
      throw new Error(`prismaClient.${property} needs a region: use clientForRegion()`)
    }
    const client = clientForRegion(region ?? HOME_REGION)
    // A list can hold queries made before the region was known.
    if (property === '$transaction') return transaction
    const value = Reflect.get(client, property, client) as unknown
    return typeof value === 'function' ? value.bind(client) : value
  },
})

/** The US database, whatever region is active: the account directory and platform-wide settings. */
export const homeDb = new Proxy({} as PrismaClient, {
  get(_, property) {
    if (property === 'then') return undefined
    const client = clientForRegion(HOME_REGION)
    const value = Reflect.get(client, property, client) as unknown
    return typeof value === 'function' ? value.bind(client) : value
  },
})
