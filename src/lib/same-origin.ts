/**
 * Whether the browser sent this request from our own site. Compares with the Host header, not request.url: outside
 * Vercel, request.url carries the address `next start` listens on (localhost:3000).
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  return origin !== null && URL.canParse(origin) && new URL(origin).host === (request.headers.get('host') ?? new URL(request.url).host)
}
