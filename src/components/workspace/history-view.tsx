import { useState, useEffect, useCallback } from "react"
import { RotateCcw, ChevronRight, History } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DiffViewer } from "@/components/workspace/diff-viewer"
import { ListSkeleton, EmptyState } from "@/components/workspace/list-states"
import {
  type ChangeInfo,
  type DiffResult,
  historyList,
  changeDiff,
  documentRestore,
} from "@/lib/ipc"
import { formatRelativeTime, formatTime } from "@/lib/format"

interface Props {
  workspaceId: string
  defaultBookmark: string
}

export function HistoryView({ workspaceId, defaultBookmark }: Props) {
  const [entries, setEntries] = useState<ChangeInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [diff, setDiff] = useState<DiffResult | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await historyList(workspaceId)
      setEntries(list.slice(0, 50))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load history")
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => {
    refresh()
  }, [refresh])

  const handleToggleExpand = useCallback(
    async (changeId: string) => {
      if (expanded === changeId) {
        setExpanded(null)
        setDiff(null)
        return
      }
      setExpanded(changeId)
      setDiffLoading(true)
      setDiff(null)
      try {
        const result = await changeDiff(workspaceId, defaultBookmark, changeId)
        setDiff(result)
      } catch (err) {
        console.error("Failed to load diff:", err)
      } finally {
        setDiffLoading(false)
      }
    },
    [workspaceId, defaultBookmark, expanded]
  )

  const handleRestore = useCallback(
    async (changeId: string) => {
      setRestoring(changeId)
      try {
        await documentRestore(workspaceId, changeId)
        setConfirmRestore(null)
        refresh()
      } catch (err) {
        console.error("Failed to restore:", err)
      } finally {
        setRestoring(null)
      }
    },
    [workspaceId, refresh]
  )

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-4">
        <h2 className="text-sm font-medium">History</h2>
        {entries.length > 0 && (
          <span className="text-xs text-muted-foreground">{entries.length}</span>
        )}
      </header>

      <div className="flex-1 overflow-auto">
        {loading ? (
          <ListSkeleton />
        ) : error ? (
          <div className="m-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        ) : entries.length === 0 ? (
          <EmptyState
            icon={<History className="h-7 w-7" />}
            title="No history yet"
            description="Merged changes will appear here once you merge a change."
          />
        ) : (
          <div className="divide-y divide-border/50">
            {entries.map((entry) => {
              const isExpanded = expanded === entry.changeId
              const isRestoring = restoring === entry.changeId
              return (
                <div key={entry.changeId} className={isExpanded ? "bg-muted/20" : ""}>
                  <div className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/30">
                    <button
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      onClick={() => handleToggleExpand(entry.changeId)}
                      aria-expanded={isExpanded}
                    >
                      <ChevronRight
                        className={`h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform ${
                          isExpanded ? "rotate-90" : ""
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block truncate text-sm ${
                            entry.title ? "" : "italic text-muted-foreground"
                          }`}
                        >
                          {entry.title || "No description"}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="font-mono">{entry.changeId}</span>
                          <span aria-hidden>·</span>
                          <span className="truncate">{entry.authorEmail}</span>
                          <span aria-hidden>·</span>
                          <span className="shrink-0" title={formatTime(entry.createdAt)}>
                            {formatRelativeTime(entry.createdAt)}
                          </span>
                        </span>
                      </span>
                    </button>

                    {confirmRestore === entry.changeId ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">Restore this version?</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => handleRestore(entry.changeId)}
                          disabled={isRestoring}
                        >
                          {isRestoring ? "Restoring…" : "Restore"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => setConfirmRestore(null)}
                          disabled={isRestoring}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Restore this version"
                        title="Restore"
                        className="shrink-0 text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                        onClick={() => setConfirmRestore(entry.changeId)}
                        disabled={isRestoring}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="max-h-96 overflow-auto px-4 pb-3 pl-[26px]">
                      {diffLoading ? (
                        <div className="py-3 text-sm text-muted-foreground">Loading diff…</div>
                      ) : diff ? (
                        <DiffViewer diff={diff.diff} />
                      ) : null}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
