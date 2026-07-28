import { useState, useCallback, useEffect } from "react"
import { Link2, Upload, Download, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { gitConnect, gitPush, gitFetch, workspaceGet } from "@/lib/ipc"
import { useToast } from "@/components/toast-provider"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
  onConnected: () => void
}

export function GitSyncPanel({ open, onOpenChange, workspaceId, onConnected }: Props) {
  const [remoteUrl, setRemoteUrl] = useState("")
  const [connecting, setConnecting] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connectedUrl, setConnectedUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const { addToast } = useToast()

  const refreshStatus = useCallback(async () => {
    try {
      const detail = await workspaceGet(workspaceId)
      setConnectedUrl(detail.gitRemoteUrl)
    } catch {
      setConnectedUrl(null)
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => {
    if (open) refreshStatus()
  }, [open, refreshStatus])

  const handleConnect = useCallback(async () => {
    setError(null)
    setConnecting(true)
    try {
      await gitConnect(workspaceId, remoteUrl)
      setConnectedUrl(remoteUrl)
      setRemoteUrl("")
      onConnected()
      addToast("success", "Connected to remote")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect")
      addToast("error", "Failed to connect to remote")
    } finally {
      setConnecting(false)
    }
  }, [workspaceId, remoteUrl, onConnected, addToast])

  const handlePush = useCallback(async () => {
    setError(null)
    setPushing(true)
    try {
      await gitPush(workspaceId)
      addToast("success", "Pushed successfully")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Push failed")
      addToast("error", "Push failed")
    } finally {
      setPushing(false)
    }
  }, [workspaceId, addToast])

  const handleFetch = useCallback(async () => {
    setError(null)
    setFetching(true)
    try {
      const status = await gitFetch(workspaceId)
      if (status.behind > 0) {
        addToast(
          "success",
          `Fetched — ${status.behind} change${status.behind === 1 ? "" : "s"} still ahead on remote`,
        )
      } else if (status.conflicted) {
        addToast("error", "Fetched with conflicts — resolve before merging")
      } else {
        addToast("success", "Fetched — up to date")
      }
      onConnected()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fetch failed")
      addToast("error", "Fetch failed")
    } finally {
      setFetching(false)
    }
  }, [workspaceId, onConnected, addToast])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Git Sync</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-4 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
              Loading…
            </div>
          ) : (
            <>
              {connectedUrl ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Link2 className="h-4 w-4 text-green-600 dark:text-green-400" />
                    <span className="text-muted-foreground">{connectedUrl}</span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      className="h-8 text-xs gap-1.5 flex-1"
                      onClick={handlePush}
                      disabled={pushing}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {pushing ? "Pushing…" : "Push"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1.5 flex-1"
                      onClick={handleFetch}
                      disabled={fetching}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {fetching ? "Fetching…" : "Fetch"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Connect a Git remote to sync your documentation and review artifacts with your team.
                  </p>
                  <div className="flex flex-col gap-2">
                    <Input
                      className="h-8 text-xs"
                      value={remoteUrl}
                      onChange={(e) => setRemoteUrl(e.target.value)}
                      placeholder="git@github.com:org/repo.git"
                    />
                    <Button
                      size="sm"
                      className="h-8 text-xs gap-1.5"
                      onClick={handleConnect}
                      disabled={connecting || !remoteUrl.trim()}
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {connecting ? "Connecting…" : "Connect"}
                    </Button>
                  </div>
                </div>
              )}

              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
