/**
 * The address visitors reached this server at, for links we hand back to browsers.
 * Self-hosted behind a proxy/tunnel, `request.url` carries the container's own address
 * (e.g. https://localhost:3000), so read the host the proxy forwarded instead.
 */
export function publicOrigin(request: Request): string {
  const fallback = new URL(request.url)
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    request.headers.get('host')?.trim() ||
    fallback.host
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : fallback.protocol.replace(':', '')
  return `${proto}://${host}`
}
