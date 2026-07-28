import { describe, expect, it } from "vitest"
import { requestWithSocketIp, SOCKET_IP_HEADER } from "./client-ip.js"

describe("requestWithSocketIp", () => {
  it("overwrites a spoofed header with the socket peer address", () => {
    const request = new Request("http://localhost/api/auth/get-session", {
      headers: { [SOCKET_IP_HEADER]: "203.0.113.99" },
    })

    const secured = requestWithSocketIp(request, "127.0.0.1")

    expect(secured.headers.get(SOCKET_IP_HEADER)).toBe("127.0.0.1")
  })

  it("removes a spoofed header when the socket has no address", () => {
    const request = new Request("http://localhost/api/auth/get-session", {
      headers: { [SOCKET_IP_HEADER]: "203.0.113.99" },
    })

    expect(requestWithSocketIp(request).headers.has(SOCKET_IP_HEADER)).toBe(false)
  })
})
