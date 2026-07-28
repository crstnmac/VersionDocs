import { useState, useEffect } from "react"
import { BookMarked, Loader2, LogOut, WifiOff } from "lucide-react"
import { AuthForm } from "@/components/auth-form"
import { Button } from "@/components/ui/button"
import { WorkspaceDashboard } from "@/components/workspace/workspace-dashboard"
import { WorkspaceEditor } from "@/components/workspace/workspace-editor"
import { clearStoredToken, signOut, useSession } from "@/lib/auth-client"
import { authorInitial } from "@/lib/format"
import type { WorkspaceSummary } from "@/lib/ipc"

type View =
  | { type: "loading" }
  | { type: "auth" }
  | { type: "dashboard" }
  | { type: "editor"; workspace: WorkspaceSummary }

function App() {
  const { data: session, isPending } = useSession()
  const [view, setView] = useState<View>({ type: "loading" })

  useEffect(() => {
    if (!isPending && view.type === "loading") {
      setView(session ? { type: "dashboard" } : { type: "auth" })
    }
  }, [isPending, session, view.type])

  if (isPending && view.type === "loading") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
        <span className="text-sm">Checking collaboration session…</span>
        <Button variant="outline" onClick={() => setView({ type: "dashboard" })}>
          Continue offline
        </Button>
      </div>
    )
  }

  if (!session && view.type === "auth") {
    return <AuthForm onContinueOffline={() => setView({ type: "dashboard" })} />
  }

  if (view.type === "editor") {
    return (
      <WorkspaceEditor
        workspace={view.workspace}
        currentUserEmail={session?.user.email ?? ""}
        onBack={() => setView({ type: "dashboard" })}
      />
    )
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-8">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BookMarked className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              VersionDocs
            </span>
          </div>
          {session ? (
            <div className="flex items-center gap-3">
              <span
                className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-medium"
                title={session.user.email}
              >
                {authorInitial(session.user.email)}
              </span>
              <span className="hidden text-sm text-muted-foreground sm:inline">
                {session.user.email}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await signOut()
                  await clearStoredToken()
                }}
              >
                <LogOut />
                Sign out
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                <WifiOff className="size-3" />
                Offline
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setView({ type: "auth" })}
              >
                Enable collaboration
              </Button>
            </div>
          )}
        </div>
      </header>
      <WorkspaceDashboard
        onSelect={(ws) => setView({ type: "editor", workspace: ws })}
      />
    </div>
  )
}

export default App
