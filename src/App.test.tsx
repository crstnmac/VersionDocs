import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth-client", () => ({
  clearStoredToken: vi.fn(),
  signOut: vi.fn(),
  useSession: () => ({ data: null, isPending: false }),
}))

vi.mock("@/components/workspace/workspace-dashboard", () => ({
  WorkspaceDashboard: () => <div>Local workspaces</div>,
}))

import App from "@/App"

describe("offline startup", () => {
  it("opens local workspaces without signing in", () => {
    render(<App />)

    fireEvent.click(screen.getByRole("button", { name: "Continue offline" }))
    expect(screen.getByText("Local workspaces")).toBeVisible()
  })
})
