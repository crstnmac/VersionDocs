import { useState, useEffect, useCallback, useRef } from "react"
import { GitBranch, Trash2, Plus, ChevronRight, Pencil, Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DiffViewer } from "@/components/workspace/diff-viewer"
import { ReviewPanel } from "@/components/workspace/review-panel"
import { CommentThread } from "@/components/workspace/comment-thread"
import { ListSkeleton, EmptyState } from "@/components/workspace/list-states"
import {
  type ChangeInfo,
  type DiffResult,
  type ChangeReviewData,
  type CommentData,
  changeList,
  changeDescribe,
  changeNew,
  changeAbandon,
  changeMerge,
  changeDiff,
  reviewGet,
  commentList,
} from "@/lib/ipc"
import { formatRelativeTime, formatTime } from "@/lib/format"

interface Props {
  workspaceId: string
  defaultBookmark: string
  currentUserEmail: string
}

export function ChangesView({ workspaceId, defaultBookmark, currentUserEmail }: Props) {
  const [changes, setChanges] = useState<ChangeInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [diff, setDiff] = useState<DiffResult | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [review, setReview] = useState<ChangeReviewData | null>(null)
  const [comments, setComments] = useState<CommentData[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editMessage, setEditMessage] = useState("")
  const [confirmAbandon, setConfirmAbandon] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const expandedRef = useRef<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await changeList(workspaceId)
      setChanges(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load changes")
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => {
    refresh()
  }, [refresh])

  const loadExpanded = useCallback(
    async (changeId: string) => {
      setExpanded(changeId)
      setDiffLoading(true)
      setDiff(null)
      setReview(null)
      setComments([])
      try {
        const [diffResult, reviewResult, commentsResult] = await Promise.all([
          changeDiff(workspaceId, defaultBookmark, changeId),
          reviewGet(workspaceId, changeId),
          commentList(workspaceId, changeId),
        ])
        if (expandedRef.current !== changeId) return
        setDiff(diffResult)
        setReview(reviewResult)
        setComments(commentsResult)
      } catch (err) {
        console.error("Failed to load change details:", err)
      } finally {
        if (expandedRef.current === changeId) setDiffLoading(false)
      }
    },
    [workspaceId, defaultBookmark]
  )

  const handleToggleExpand = useCallback(
    async (changeId: string) => {
      if (expanded === changeId) {
        expandedRef.current = null
        setExpanded(null)
        setDiff(null)
        setReview(null)
        setComments([])
        return
      }
      expandedRef.current = changeId
      loadExpanded(changeId)
    },
    [expanded, loadExpanded]
  )

  const handleDescribe = useCallback(
    async () => {
      if (!editingId) return
      try {
        await changeDescribe(workspaceId, editMessage, editingId)
        setEditingId(null)
        setEditMessage("")
        refresh()
      } catch (err) {
        console.error("Failed to describe change:", err)
      }
    },
    [workspaceId, editMessage, editingId, refresh]
  )

  const handleNew = useCallback(async () => {
    setCreating(true)
    try {
      await changeNew(workspaceId)
      refresh()
    } catch (err) {
      console.error("Failed to create change:", err)
    } finally {
      setCreating(false)
    }
  }, [workspaceId, refresh])

  const handleAbandon = useCallback(
    async (changeId: string) => {
      try {
        await changeAbandon(workspaceId, changeId)
        setConfirmAbandon(null)
        if (expanded === changeId) {
          expandedRef.current = null
          setExpanded(null)
          setDiff(null)
          setReview(null)
          setComments([])
        }
        refresh()
      } catch (err) {
        console.error("Failed to abandon change:", err)
      }
    },
    [workspaceId, expanded, refresh]
  )

  const handleMerge = useCallback(
    async (changeId: string) => {
      try {
        await changeMerge(workspaceId, defaultBookmark, changeId)
        refresh()
      } catch (err) {
        console.error("Failed to merge change:", err)
      }
    },
    [workspaceId, defaultBookmark, refresh]
  )

  const handleReviewUpdate = useCallback(() => {
    if (expanded) loadExpanded(expanded)
  }, [expanded, loadExpanded])

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between gap-4 border-b border-border px-4">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-medium">Changes</h2>
          <span className="text-xs text-muted-foreground">{changes.length}</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={handleNew}
          disabled={creating}
        >
          <Plus className="h-3.5 w-3.5" />
          {creating ? "Creating…" : "New change"}
        </Button>
      </header>

      <div className="flex-1 overflow-auto">
        {loading ? (
          <ListSkeleton />
        ) : error ? (
          <div className="m-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        ) : changes.length === 0 ? (
          <EmptyState
            icon={<GitBranch className="h-7 w-7" />}
            title="No changes yet"
            description="Create a change or edit a document to start working."
            action={
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={handleNew}
                disabled={creating}
              >
                <Plus className="h-3.5 w-3.5" />
                New change
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-border/50">
            {changes.map((c) => {
              const isExpanded = expanded === c.changeId
              const isEditing = editingId === c.changeId
              const canMerge =
                review?.status === "approved" && currentUserEmail === c.authorEmail
              return (
                <div key={c.changeId} className={isExpanded ? "bg-muted/20" : ""}>
                  <div className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/30">
                    {isEditing ? (
                      <>
                        <ChevronRight className="h-4 w-4 shrink-0 rotate-90 text-muted-foreground/50" />
                        <Input
                          className="h-8 flex-1 text-sm"
                          value={editMessage}
                          onChange={(e) => setEditMessage(e.target.value)}
                          placeholder="Describe this change…"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleDescribe()
                            if (e.key === "Escape") setEditingId(null)
                          }}
                        />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Save description"
                          onClick={() => handleDescribe()}
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Cancel"
                          onClick={() => setEditingId(null)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </>
                    ) : (
                      <>
                        <button
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                          onClick={() => handleToggleExpand(c.changeId)}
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
                                c.title ? "" : "italic text-muted-foreground"
                              }`}
                            >
                              {c.title || "No description"}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="font-mono">{c.changeId}</span>
                              <span aria-hidden>·</span>
                              <span className="truncate">{c.authorEmail}</span>
                              <span aria-hidden>·</span>
                              <span className="shrink-0" title={formatTime(c.createdAt)}>
                                {formatRelativeTime(c.createdAt)}
                              </span>
                            </span>
                          </span>
                        </button>

                        {confirmAbandon === c.changeId ? (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="text-xs text-muted-foreground">Abandon?</span>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs text-destructive hover:text-destructive"
                              onClick={() => handleAbandon(c.changeId)}
                            >
                              Abandon
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => setConfirmAbandon(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Describe change"
                              title="Describe"
                              onClick={() => {
                                setEditingId(c.changeId)
                                setEditMessage(c.title)
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Abandon change"
                              title="Abandon"
                              className="text-muted-foreground hover:text-destructive"
                              onClick={() => setConfirmAbandon(c.changeId)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="pl-[26px]">
                      <ReviewPanel
                        workspaceId={workspaceId}
                        changeId={c.changeId}
                        defaultBookmark={defaultBookmark}
                        authorEmail={c.authorEmail}
                        currentUserEmail={currentUserEmail}
                        review={review}
                        onUpdate={handleReviewUpdate}
                      />
                      <div className="flex items-center justify-between px-4 py-2">
                        <span className="text-xs text-muted-foreground">
                          Diff against <span className="font-mono">{defaultBookmark}</span>
                        </span>
                        {canMerge && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1.5 text-xs"
                            onClick={() => handleMerge(c.changeId)}
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            Merge
                          </Button>
                        )}
                      </div>
                      <div className="max-h-96 overflow-auto px-4 pb-3">
                        {diffLoading ? (
                          <div className="py-3 text-sm text-muted-foreground">Loading diff…</div>
                        ) : diff ? (
                          <DiffViewer diff={diff.diff} />
                        ) : null}
                      </div>
                      <CommentThread
                        workspaceId={workspaceId}
                        changeId={c.changeId}
                        currentUserEmail={currentUserEmail}
                        comments={comments}
                        onUpdate={handleReviewUpdate}
                      />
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
