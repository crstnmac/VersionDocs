import { useEffect, useState } from "react"
import type { CommentData } from "@/lib/ipc"
import { isCommentOutdated, parseMarkdownBlocks, type MarkdownBlock } from "@/lib/markdown-blocks"
import { formatTime } from "@/lib/format"
import { Button } from "@/components/ui/button"
import { MessageSquare, Check, Trash2, AlertTriangle } from "lucide-react"
import { commentCreate, commentResolve, commentDelete } from "@/lib/ipc"

export interface CommentDraftAnchor {
  filePath: string
  headingPath: string[]
  blockIndex: number
  blockContent: string
}

interface Props {
  workspaceId: string
  changeId: string
  currentUserEmail: string
  comments: CommentData[]
  documentContent?: string
  draftAnchor?: CommentDraftAnchor | null
  onClearDraft?: () => void
  onUpdate: () => void
}

export function CommentThread({
  workspaceId,
  changeId,
  currentUserEmail,
  comments,
  documentContent = "",
  draftAnchor = null,
  onClearDraft,
  onUpdate,
}: Props) {
  const [newBody, setNewBody] = useState("")
  const [sending, setSending] = useState(false)
  const [outdatedIds, setOutdatedIds] = useState<Set<string>>(new Set())
  const canCollaborate = currentUserEmail.length > 0
  const blocks = parseMarkdownBlocks(documentContent)

  useEffect(() => {
    let cancelled = false
    async function check() {
      const next = new Set<string>()
      for (const comment of comments) {
        if (comment.status === "deleted" || !comment.contentHash) continue
        const outdated = await isCommentOutdated(
          blocks,
          comment.headingPath,
          comment.blockIndex,
          comment.contentHash,
        )
        if (outdated) next.add(comment.id)
      }
      if (!cancelled) setOutdatedIds(next)
    }
    void check()
    return () => {
      cancelled = true
    }
  }, [comments, documentContent])

  const handleSend = async () => {
    if (!newBody.trim()) return
    setSending(true)
    try {
      await commentCreate(
        workspaceId,
        changeId,
        draftAnchor?.filePath ?? "",
        draftAnchor?.headingPath ?? [],
        draftAnchor?.blockIndex ?? 0,
        draftAnchor?.blockContent ?? "",
        newBody,
      )
      setNewBody("")
      onClearDraft?.()
      onUpdate()
    } catch (err) {
      console.error("Failed to create comment:", err)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm font-medium">Comments</span>
        <span className="text-xs text-muted-foreground">
          ({comments.filter((c) => c.status === "open").length})
        </span>
      </div>

      {draftAnchor && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          Commenting on block {draftAnchor.blockIndex + 1}
          {draftAnchor.headingPath.length > 0 && (
            <span className="text-muted-foreground">
              {" "}
              · {draftAnchor.headingPath.join(" / ")}
            </span>
          )}
          <pre className="mt-1 max-h-16 overflow-auto whitespace-pre-wrap text-[11px] text-muted-foreground">
            {draftAnchor.blockContent.slice(0, 240)}
          </pre>
        </div>
      )}

      {comments
        .filter((c) => c.status !== "deleted")
        .map((comment) => (
          <CommentCard
            key={comment.id}
            comment={comment}
            outdated={outdatedIds.has(comment.id)}
            blocks={blocks}
            canDelete={comment.authorEmail === currentUserEmail}
            onResolve={async () => {
              await commentResolve(workspaceId, comment.id)
              onUpdate()
            }}
            onDelete={async () => {
              await commentDelete(workspaceId, comment.id)
              onUpdate()
            }}
          />
        ))}

      {canCollaborate ? (
        <div className="space-y-2">
          <textarea
            className="min-h-[72px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
            placeholder={
              draftAnchor
                ? "Write a comment on the selected block…"
                : "Write a general comment… (click a preview block to anchor)"
            }
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault()
                void handleSend()
              }
            }}
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={sending || !newBody.trim()} onClick={() => void handleSend()}>
              Comment
            </Button>
            {draftAnchor && (
              <Button size="sm" variant="ghost" onClick={() => onClearDraft?.()}>
                Clear anchor
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Sign in to leave comments.</p>
      )}
    </div>
  )
}

function CommentCard({
  comment,
  outdated,
  blocks,
  canDelete,
  onResolve,
  onDelete,
}: {
  comment: CommentData
  outdated: boolean
  blocks: MarkdownBlock[]
  canDelete: boolean
  onResolve: () => Promise<void>
  onDelete: () => Promise<void>
}) {
  const anchorLabel =
    comment.headingPath.length > 0
      ? comment.headingPath.join(" / ")
      : blocks[comment.blockIndex]?.text.slice(0, 48)

  return (
    <div
      className={`space-y-2 rounded-md border border-border p-3 ${
        comment.status === "resolved" ? "opacity-60" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium">{comment.authorEmail}</span>
          <span className="text-xs text-muted-foreground">{formatTime(comment.createdAt)}</span>
          {comment.status === "resolved" && (
            <span className="text-xs text-green-600 dark:text-green-400">Resolved</span>
          )}
          {outdated && (
            <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3" />
              Outdated
            </span>
          )}
        </div>
        <div className="flex gap-1">
          {comment.status === "open" && (
            <Button variant="ghost" size="icon-xs" title="Resolve" onClick={() => void onResolve()}>
              <Check className="h-3.5 w-3.5" />
            </Button>
          )}
          {canDelete && (
            <Button variant="ghost" size="icon-xs" title="Delete" onClick={() => void onDelete()}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
      {(comment.filePath || anchorLabel) && (
        <p className="text-[11px] text-muted-foreground">
          {comment.filePath && <span className="font-mono">{comment.filePath}</span>}
          {anchorLabel && <span> · {anchorLabel}</span>}
        </p>
      )}
      <p className="whitespace-pre-wrap text-sm">{comment.body}</p>
    </div>
  )
}
