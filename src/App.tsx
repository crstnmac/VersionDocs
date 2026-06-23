import { AuthForm } from "@/components/auth-form"
import { Button } from "@/components/ui/button"
import { clearStoredToken, signOut, useSession } from "@/lib/auth-client"

function App() {
  const { data: session, isPending } = useSession()

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    )
  }

  if (!session) {
    return <AuthForm />
  }

  async function handleSignOut() {
    await signOut()
    await clearStoredToken()
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8">
      <h1 className="text-2xl font-semibold tracking-tight">VersionDocs</h1>
      <p className="text-muted-foreground">
        Signed in as {session.user.email}
      </p>
      <Button variant="outline" onClick={handleSignOut}>
        Sign out
      </Button>
    </main>
  )
}

export default App
