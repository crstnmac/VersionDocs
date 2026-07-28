export const SOCKET_IP_HEADER = "x-versiondocs-socket-ip"

export function requestWithSocketIp(request: Request, address?: string): Request {
  const headers = new Headers(request.headers)
  headers.delete(SOCKET_IP_HEADER)
  if (address?.trim()) headers.set(SOCKET_IP_HEADER, address.trim())
  return new Request(request, { headers })
}
