import { hostname } from 'node:os'
import { VERSION } from './version.js'

export type Client = 'claude' | 'antigravity' | 'codex' | 'cursor'
/** Who the login is for: an AI agent, or this CLI on its own (`website`, `assistant`, `init --no-agent`). */
export type LoginClient = Client | 'terminal'

const HEADERS = { 'Content-Type': 'application/json', 'User-Agent': `sts-ai-cli/${VERSION}` }
const TIMEOUT_MS = 20_000
const TOOL_TIMEOUT_MS = 180_000

async function post<T>(url: string, body: unknown, token?: string, timeoutMs = TIMEOUT_MS): Promise<{ status: number; data: T | null }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: token ? { ...HEADERS, Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' } : HEADERS,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const text = await res.text()
  let data: T | null = null
  try {
    data = text ? (JSON.parse(text) as T) : null
  } catch {
    data = null
  }
  return { status: res.status, data }
}

export type LoginStart = {
  deviceCode: string
  userCode: string
  verificationUrl: string
  interval: number
  expiresAt: string
  mcpUrl: string
}

export async function startLogin(baseUrl: string, client: LoginClient): Promise<LoginStart> {
  const { status, data } = await post<LoginStart & { error?: string }>(`${baseUrl}/api/cli/login/start`, {
    client,
    deviceName: hostname().replace(/\.local$/, '').slice(0, 100),
  })
  if (status !== 200 || !data?.deviceCode) throw new Error(data?.error || `sts-ai answered ${status}. Is ${baseUrl} right?`)
  return data
}

export type PollResult =
  | { status: 'pending' | 'slow_down' | 'denied' | 'expired' | 'invalid' }
  | { status: 'approved'; token: string; userName: string | null; businessName: string | null }

export async function pollLogin(baseUrl: string, deviceCode: string): Promise<PollResult> {
  const { data } = await post<PollResult>(`${baseUrl}/api/cli/login/poll`, { deviceCode })
  return data ?? { status: 'pending' }
}

export async function revokeToken(baseUrl: string, token: string): Promise<boolean> {
  const { status } = await post(`${baseUrl}/api/cli/logout`, {}, token)
  return status === 200
}

type RpcReply = { result?: { content?: { type: string; text?: string }[]; isError?: boolean }; error?: { message: string } }

/**
 * Checks the token against the MCP endpoint and returns the business brain's first lines.
 * null = the token was refused (revoked or wrong server).
 */
export async function readBrainHeadline(mcpUrl: string, token: string): Promise<string | null> {
  const init = await post<RpcReply>(
    mcpUrl,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'sts-ai-cli', version: VERSION } },
    },
    token,
  )
  if (init.status === 401) return null
  if (init.status !== 200) throw new Error(`The MCP server answered ${init.status}.`)
  const call = await post<RpcReply>(mcpUrl, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_business_brain', arguments: {} } }, token)
  if (call.status === 401) return null
  const text = call.data?.result?.content?.find((c) => c.type === 'text')?.text ?? ''
  if (call.data?.result?.isError) return `(${text})`
  return text.split('\n')[0]?.replace(/^#\s*/, '') || '(business brain is empty)'
}

export type SiteSetup =
  | { status: 'ok'; siteKey: string; allowedOrigins: string[]; businessName: string; replaced: boolean }
  | { status: 'exists'; allowedOrigins: string[] }

/**
 * Makes the website's site key and allows its addresses (POST /api/cli/site). When a key is
 * already live, answers `exists` unless `replace` is set: a new key stops the old one working.
 */
export async function setupSite(baseUrl: string, token: string, input: { origins: string[]; replace: boolean }): Promise<SiteSetup> {
  const { status, data } = await post<{ siteKey?: string; allowedOrigins?: string[]; businessName?: string; replaced?: boolean; code?: string; error?: string }>(
    `${baseUrl}/api/cli/site`,
    input,
    token,
  )
  if (status === 409) return { status: 'exists', allowedOrigins: data?.allowedOrigins ?? [] }
  if (status !== 200 || !data?.siteKey) throw new Error(data?.error || `sts-ai answered ${status} while setting up the website.`)
  return { status: 'ok', siteKey: data.siteKey, allowedOrigins: data.allowedOrigins ?? [], businessName: data.businessName ?? '', replaced: Boolean(data.replaced) }
}

async function send<T>(method: 'PATCH' | 'GET', url: string, token: string, body?: unknown): Promise<{ status: number; data: T | null }> {
  const res = await fetch(url, {
    method,
    headers: { ...HEADERS, Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const text = await res.text()
  try {
    return { status: res.status, data: text ? (JSON.parse(text) as T) : null }
  } catch {
    return { status: res.status, data: null }
  }
}

/** Adds website addresses to the live key without making a new key (PATCH /api/cli/site). */
export async function addSiteOrigins(baseUrl: string, token: string, origins: string[]): Promise<{ allowedOrigins: string[]; added: string[] }> {
  const { status, data } = await send<{ allowedOrigins?: string[]; added?: string[]; error?: string }>('PATCH', `${baseUrl}/api/cli/site`, token, { origins })
  if (status !== 200) throw new Error(data?.error || `sts-ai answered ${status} while adding the website addresses.`)
  return { allowedOrigins: data?.allowedOrigins ?? [], added: data?.added ?? [] }
}

/** The website key status: is a key live, and on which addresses. */
export async function siteStatus(baseUrl: string, token: string): Promise<{ configured: boolean; allowedOrigins: string[] }> {
  const { status, data } = await send<{ configured?: boolean; allowedOrigins?: string[]; error?: string }>('GET', `${baseUrl}/api/cli/site`, token)
  if (status !== 200) throw new Error(data?.error || `sts-ai answered ${status}.`)
  return { configured: Boolean(data?.configured), allowedOrigins: data?.allowedOrigins ?? [] }
}

type ToolReply = {
  result?: { content?: { type: string; text?: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> }
  error?: { message: string }
}

export type ToolResult = { text: string; structured: Record<string, unknown> | null }

/**
 * Calls one sts-ai tool over MCP: the same tools the creator's AI agent uses, so the terminal and
 * Claude Code / Antigravity always do the same thing. Throws the tool's own message when it fails.
 */
export async function callTool(mcpUrl: string, token: string, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const call = await post<ToolReply>(
    mcpUrl,
    { jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name, arguments: args } },
    token,
    // Writing and recording a tour page takes a while (the AI writes, then the voice records).
    TOOL_TIMEOUT_MS,
  )
  if (call.status === 401) throw new Error('The saved login was disconnected. Run: npx @sts-ai/cli init --relogin')
  if (call.status !== 200) throw new Error(`sts-ai answered ${call.status}.`)
  if (call.data?.error) throw new Error(call.data.error.message)
  const text = call.data?.result?.content?.find((c) => c.type === 'text')?.text ?? ''
  if (call.data?.result?.isError) throw new Error(text.replace(/^It failed: /, '') || `${name} failed.`)
  return { text, structured: call.data?.result?.structuredContent ?? null }
}
