import { useEffect, useState } from "react"
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  GitBranch,
  RefreshCw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { gitFetch, gitPush, gitSyncStatus, type SyncStatus } from "@/lib/ipc"

interface Props {
  workspaceId: string
  hasRemote: boolean
  onOpenConnect: () => void
  onFetched?: (status: SyncStatus) => void
}

export function SyncStatusBadge({
  workspaceId,
  hasRemote,
  onOpenConnect,
  onFetched,
}: Props) {
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [prompt, setPrompt] = useState<string | null>(null)

  const refresh = async () => {
    if (!hasRemote) {
      setStatus({
        state: "disconnected",
        ahead: 0,
        behind: 0,
        conflicted: false,
        conflictFiles: [],
        remoteLabel: null,
      })
      return
    }
    try {
      const next = await gitSyncStatus(workspaceId)
      setStatus(next)
      if (next.behind > 0) {
        setPrompt(`${next.behind} change${next.behind === 1 ? "" : "s"} on remote — fetch to review`)
      } else if (next.conflicted) {
        setPrompt("Conflicts need resolution before syncing")
      } else {
        setPrompt(null)
      }
    } catch {
      setStatus(null)
    }
  }

  useEffect(() => {
    void refresh()
    const id = window.setInterval(() => void refresh(), 30_000)
    return () => window.clearInterval(id)
  }, [workspaceId, hasRemote])

  if (!hasRemote) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5 border-amber-500 text-xs text-amber-600"
        onClick={onOpenConnect}
      >
        <GitBranch className="h-3.5 w-3.5" />
        Connect Git
      </Button>
    )
  }

  const label = !status
    ? "Sync"
    : status.conflicted
      ? "Conflicts"
      : status.state === "ahead"
        ? `Ahead ${status.ahead}`
        : status.state === "behind"
          ? `Behind ${status.behind}`
          : status.state === "diverged"
            ? `±${status.ahead}/${status.behind}`
            : "Synced"

  return (
    <div className="flex items-center gap-2">
      {prompt && (
        <span className="hidden max-w-[220px] truncate text-[11px] text-amber-600 dark:text-amber-400 lg:inline">
          {prompt}
        </span>
      )}
      <div className="flex items-center rounded-lg border border-border">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 rounded-r-none text-xs"
          disabled={busy}
          onClick={onOpenConnect}
          title="Open Git sync panel"
        >
          {status?.conflicted ? (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
          ) : status?.state === "behind" ? (
            <ArrowDownToLine className="h-3.5 w-3.5" />
          ) : status?.state === "ahead" ? (
            <ArrowUpFromLine className="h-3.5 w-3.5" />
          ) : (
            <GitBranch className="h-3.5 w-3.5" />
          )}
          {label}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="h-8 w-8 rounded-l-none border-l border-border"
          disabled={busy}
          title="Fetch remote"
          onClick={async () => {
            setBusy(true)
            try {
              const next = await gitFetch(workspaceId)
              setStatus(next)
              onFetched?.(next)
              if (next.behind === 0 && next.ahead === 0 && !next.conflicted) {
                setPrompt(null)
              } else if (next.behind > 0) {
                setPrompt(`Fetched — ${next.behind} still only on remote bookmarks`)
              }
            } catch (err) {
              setPrompt(err instanceof Error ? err.message : "Fetch failed")
            } finally {
              setBusy(false)
            }
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="h-8 w-8 rounded-l-none border-l border-border"
          disabled={busy || !status || status.ahead === 0}
          title="Push local changes"
          onClick={async () => {
            setBusy(true)
            try {
              await gitPush(workspaceId)
              await refresh()
            } catch (err) {
              setPrompt(err instanceof Error ? err.message : "Push failed")
            } finally {
              setBusy(false)
            }
          }}
        >
          <ArrowUpFromLine className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  )
}
