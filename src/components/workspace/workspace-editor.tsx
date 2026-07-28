import { useState, useEffect, useCallback, type ReactNode } from "react"
import {
  ArrowLeft,
  FileText,
  GitBranch,
  History,
  Settings,
  AlertTriangle,
  CheckCircle2,
  Circle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { FileTree } from "@/components/workspace/file-tree"
import { MarkdownEditor } from "@/components/workspace/markdown-editor"
import { ChangesView } from "@/components/workspace/changes-view"
import { HistoryView } from "@/components/workspace/history-view"
import { GitSyncPanel } from "@/components/workspace/git-sync-panel"
import { NotificationCenter } from "@/components/workspace/notification-center"
import { WorkspaceSettings } from "@/components/workspace/workspace-settings"
import { SearchBar } from "@/components/workspace/search-bar"
import { SyncStatusBadge } from "@/components/workspace/sync-status-badge"
import { CommentThread, type CommentDraftAnchor } from "@/components/workspace/comment-thread"
import { EmptyState } from "@/components/workspace/list-states"
import { useDocumentContent } from "@/hooks/use-documents"
import { useAutosave } from "@/hooks/use-autosave"
import { parseMarkdownBlocks } from "@/lib/markdown-blocks"
import {
  type FileNode,
  type DocumentMeta,
  type SyncStatus,
  type CommentData,
  documentTree,
  workspaceGet,
  changeCurrent,
  commentList,
  documentMetaList,
  documentMetaSet,
  gitSyncStatus,
} from "@/lib/ipc"
import type { WorkspaceSummary } from "@/lib/ipc"

type Tab = "documents" | "changes" | "history" | "settings"

interface Props {
  workspace: WorkspaceSummary
  currentUserEmail: string
  onBack: () => void
}

const tabs: { key: Tab; label: string; icon: typeof FileText }[] = [
  { key: "documents", label: "Documents", icon: FileText },
  { key: "changes", label: "Changes", icon: GitBranch },
  { key: "history", label: "History", icon: History },
  { key: "settings", label: "Settings", icon: Settings },
]

const STALE_DAYS = 90

function isStale(meta: DocumentMeta | undefined): boolean {
  if (!meta?.lastReviewedAt) return true
  const then = Date.parse(meta.lastReviewedAt)
  if (Number.isNaN(then)) return true
  return Date.now() - then > STALE_DAYS * 24 * 60 * 60 * 1000
}

export function WorkspaceEditor({ workspace, currentUserEmail, onBack }: Props) {
  const [tab, setTab] = useState<Tab>("documents")
  const [files, setFiles] = useState<FileNode[]>([])
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [showComments, setShowComments] = useState(false)
  const [defaultBookmark, setDefaultBookmark] = useState("main")
  const [gitRemoteUrl, setGitRemoteUrl] = useState<string | null>(null)
  const [showSyncPanel, setShowSyncPanel] = useState(false)
  const [notificationRefresh, setNotificationRefresh] = useState(0)
  const [conflicts, setConflicts] = useState<SyncStatus["conflictFiles"]>([])
  const [currentChangeId, setCurrentChangeId] = useState<string | null>(null)
  const [comments, setComments] = useState<CommentData[]>([])
  const [draftAnchor, setDraftAnchor] = useState<CommentDraftAnchor | null>(null)
  const [docMeta, setDocMeta] = useState<DocumentMeta[]>([])

  const {
    content,
    load,
    save,
    setContent: setEditorContent,
    error: saveError,
    dirty,
    recovery,
    restoreRecovery,
    discardRecovery,
  } = useDocumentContent(workspace.id, selectedPath)

  const autosaveDocument = useCallback(
    async (value: string, generation: number) => {
      await save(value, generation)
    },
    [save],
  )
  const autosave = useAutosave({
    content,
    enabled: Boolean(selectedPath) && dirty,
    save: autosaveDocument,
  })

  const refreshFiles = useCallback(async () => {
    if (tab !== "documents") return
    try {
      const tree = await documentTree(workspace.id)
      setFiles(tree)
    } catch (err) {
      console.error("Failed to load file tree:", err)
    }
  }, [workspace.id, tab])

  const refreshMeta = useCallback(async () => {
    try {
      setDocMeta(await documentMetaList(workspace.id))
    } catch {
      setDocMeta([])
    }
  }, [workspace.id])

  const refreshConflicts = useCallback(async () => {
    if (!gitRemoteUrl) {
      setConflicts([])
      return
    }
    try {
      const status = await gitSyncStatus(workspace.id)
      setConflicts(status.conflictFiles)
    } catch {
      setConflicts([])
    }
  }, [workspace.id, gitRemoteUrl])

  const refreshComments = useCallback(async () => {
    try {
      const changeLine = await changeCurrent(workspace.id)
      const changeId = changeLine.split("\x00")[0] || changeLine.trim()
      setCurrentChangeId(changeId || null)
      if (!changeId) {
        setComments([])
        return
      }
      setComments(await commentList(workspace.id, changeId))
    } catch {
      setCurrentChangeId(null)
      setComments([])
    }
  }, [workspace.id])

  useEffect(() => {
    refreshFiles()
  }, [refreshFiles])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    refreshMeta()
    refreshComments()
  }, [refreshMeta, refreshComments])

  useEffect(() => {
    workspaceGet(workspace.id)
      .then((detail) => {
        if (detail.defaultBookmark) setDefaultBookmark(detail.defaultBookmark)
        setGitRemoteUrl(detail.gitRemoteUrl)
      })
      .catch(() => {})
  }, [workspace.id])

  useEffect(() => {
    void refreshConflicts()
  }, [refreshConflicts])

  const handleSyncRefresh = useCallback(() => {
    workspaceGet(workspace.id)
      .then((detail) => setGitRemoteUrl(detail.gitRemoteUrl))
      .catch(() => {})
    setNotificationRefresh((value) => value + 1)
    void refreshConflicts()
  }, [workspace.id, refreshConflicts])

  const handleSelect = useCallback(
    async (path: string) => {
      if (path === selectedPath) return
      await autosave.flush()
      setSelectedPath(path)
      setDraftAnchor(null)
      setTab("documents")
    },
    [autosave, selectedPath],
  )

  const handleSave = useCallback(() => {
    save(content)
  }, [save, content])

  const selectedMeta = docMeta.find((m) => m.path === selectedPath)
  const stale = selectedPath ? isStale(selectedMeta) : false
  const fileCount = countFiles(files)
  const showOnboarding = tab === "documents" && fileCount === 0 && !selectedPath

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-12 shrink-0 items-center gap-4 border-b border-border px-4 py-2">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5"
          onClick={async () => {
            await autosave.flush()
            onBack()
          }}
        >
          <ArrowLeft className="h-4 w-4" />
          Workspaces
        </Button>
        <div className="flex-1 truncate text-sm font-medium">{workspace.name}</div>
        {selectedPath && (
          <span
            className={`text-xs ${
              autosave.state === "save_failed" ? "text-destructive" : "text-muted-foreground"
            }`}
            role="status"
            aria-live="polite"
          >
            {autosave.state === "saving"
              ? "Saving…"
              : autosave.state === "save_failed"
                ? "Save failed"
                : dirty
                  ? "Unsaved"
                  : "Saved"}
          </span>
        )}
        <SearchBar workspaceId={workspace.id} onSelectFile={handleSelect} />
        <NotificationCenter workspaceId={workspace.id} refreshKey={notificationRefresh} />
        <SyncStatusBadge
          workspaceId={workspace.id}
          hasRemote={Boolean(gitRemoteUrl)}
          onOpenConnect={() => setShowSyncPanel(true)}
          onFetched={(status) => {
            setConflicts(status.conflictFiles)
            setNotificationRefresh((v) => v + 1)
            if (status.behind > 0) {
              // toast-like prompt already in badge
            }
          }}
        />
        {tab === "documents" && selectedPath && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5"
            onClick={() => {
              setShowComments((prev) => {
                const next = !prev
                if (next && selectedPath && !draftAnchor) {
                  const blocks = parseMarkdownBlocks(content)
                  const block = blocks[0]
                  if (block) {
                    setDraftAnchor({
                      filePath: selectedPath,
                      headingPath: block.headingPath,
                      blockIndex: block.index,
                      blockContent: block.text,
                    })
                  }
                }
                return next
              })
            }}
          >
            Comments
          </Button>
        )}
      </header>

      {conflicts.length > 0 && (
        <div className="flex items-start gap-3 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="flex-1">
            <p className="font-medium text-amber-800 dark:text-amber-200">
              {conflicts.length} conflicted file{conflicts.length === 1 ? "" : "s"}
            </p>
            <p className="text-muted-foreground">
              Resolve markers in{" "}
              {conflicts
                .slice(0, 3)
                .map((f) => f.path)
                .join(", ")}
              {conflicts.length > 3 ? "…" : ""} then continue editing / syncing.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => handleSelect(conflicts[0].path)}
          >
            Open first
          </Button>
        </div>
      )}

      <div className="flex gap-1 border-b border-border px-4">
        {tabs.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.key}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                tab === t.key
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => setTab(t.key)}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      <div className="flex flex-1 overflow-hidden">
        {tab === "documents" && (
          <>
            <div className="w-56 shrink-0 border-r border-border/50">
              <FileTree
                workspaceId={workspace.id}
                files={files}
                selectedPath={selectedPath}
                onSelect={handleSelect}
                onRefresh={refreshFiles}
              />
            </div>
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {showOnboarding ? (
                <OnboardingChecklist
                  hasRemote={Boolean(gitRemoteUrl)}
                  onConnectGit={() => setShowSyncPanel(true)}
                  onGoChanges={() => setTab("changes")}
                />
              ) : (
                <>
                  <div
                    className={`flex h-full min-h-0 flex-col overflow-hidden ${
                      showComments ? "w-[72%]" : "w-full"
                    }`}
                  >
                    {selectedPath ? (
                      <>
                        <DocOwnershipBar
                          ownerEmail={selectedMeta?.ownerEmail ?? null}
                          stale={stale}
                          lastReviewedAt={selectedMeta?.lastReviewedAt ?? null}
                          currentUserEmail={currentUserEmail}
                          onClaim={async () => {
                            if (!selectedPath) return
                            await documentMetaSet(
                              workspace.id,
                              selectedPath,
                              currentUserEmail || null,
                              new Date().toISOString(),
                            )
                            await refreshMeta()
                          }}
                          onMarkReviewed={async () => {
                            if (!selectedPath) return
                            await documentMetaSet(
                              workspace.id,
                              selectedPath,
                              selectedMeta?.ownerEmail ?? (currentUserEmail || null),
                              new Date().toISOString(),
                            )
                            await refreshMeta()
                          }}
                        />
                        {saveError && (
                          <div className="border-b border-border/50 bg-destructive/10 px-4 py-2 text-xs text-destructive">
                            Save failed: {saveError}
                          </div>
                        )}
                        {recovery && (
                          <div className="flex items-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs">
                            <span className="flex-1">
                              A newer unsaved recovery copy is available from{" "}
                              {new Date(recovery.updatedAt).toLocaleString()}.
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={restoreRecovery}
                            >
                              Restore
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => void discardRecovery()}
                            >
                              Discard
                            </Button>
                          </div>
                        )}
                        <div className="min-h-0 flex-1 overflow-hidden">
                          <MarkdownEditor
                            workspaceId={workspace.id}
                            value={content}
                            onChange={setEditorContent}
                            onSave={handleSave}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                        Select a file to start editing
                      </div>
                    )}
                  </div>
                  {showComments && selectedPath && currentChangeId && (
                    <div className="h-full min-h-0 w-[28%] overflow-auto border-l border-border">
                      <CommentThread
                        workspaceId={workspace.id}
                        changeId={currentChangeId}
                        currentUserEmail={currentUserEmail}
                        comments={comments}
                        documentContent={content}
                        draftAnchor={draftAnchor}
                        onClearDraft={() => setDraftAnchor(null)}
                        onUpdate={() => void refreshComments()}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
        {tab === "changes" && (
          <div className="flex-1">
            <ChangesView
              workspaceId={workspace.id}
              defaultBookmark={defaultBookmark}
              currentUserEmail={currentUserEmail}
            />
          </div>
        )}
        {tab === "history" && (
          <div className="flex-1">
            <HistoryView workspaceId={workspace.id} defaultBookmark={defaultBookmark} />
          </div>
        )}
        {tab === "settings" && (
          <div className="flex-1 overflow-auto">
            <WorkspaceSettings workspaceId={workspace.id} />
          </div>
        )}
      </div>
      <GitSyncPanel
        open={showSyncPanel}
        onOpenChange={setShowSyncPanel}
        workspaceId={workspace.id}
        onConnected={handleSyncRefresh}
      />
    </div>
  )
}

function countFiles(nodes: FileNode[]): number {
  let count = 0
  for (const node of nodes) {
    if (node.type === "file") count += 1
    else count += countFiles(node.children)
  }
  return count
}

function DocOwnershipBar({
  ownerEmail,
  stale,
  lastReviewedAt,
  currentUserEmail,
  onClaim,
  onMarkReviewed,
}: {
  ownerEmail: string | null
  stale: boolean
  lastReviewedAt: string | null
  currentUserEmail: string
  onClaim: () => Promise<void>
  onMarkReviewed: () => Promise<void>
}) {
  return (
    <div className="flex items-center gap-3 border-b border-border/50 px-3 py-1.5 text-[11px]">
      <span className="text-muted-foreground">
        Owner:{" "}
        <span className="text-foreground">{ownerEmail || "Unassigned"}</span>
      </span>
      <span
        className={
          stale ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
        }
      >
        {stale
          ? "Stale · no review in 90 days"
          : `Reviewed ${lastReviewedAt ? new Date(lastReviewedAt).toLocaleDateString() : "—"}`}
      </span>
      <div className="ml-auto flex gap-1">
        {currentUserEmail && (
          <Button size="xs" variant="ghost" className="h-6 text-[11px]" onClick={() => void onClaim()}>
            Claim
          </Button>
        )}
        <Button
          size="xs"
          variant="ghost"
          className="h-6 text-[11px]"
          onClick={() => void onMarkReviewed()}
        >
          Mark reviewed
        </Button>
      </div>
    </div>
  )
}

function OnboardingChecklist({
  hasRemote,
  onConnectGit,
  onGoChanges,
}: {
  hasRemote: boolean
  onConnectGit: () => void
  onGoChanges: () => void
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="w-full max-w-md space-y-4">
        <EmptyState
          icon={<FileText className="h-8 w-8" />}
          title="Start your docs workflow"
          description="Create a Markdown file in the tree, then connect Git and open a review when you’re ready to collaborate."
        />
        <ol className="space-y-2 rounded-lg border border-border p-4 text-sm">
          <ChecklistItem
            done={false}
            label="Create your first Markdown file from the file tree"
          />
          <ChecklistItem
            done={hasRemote}
            label="Connect a Git remote to sync with your team"
            action={
              !hasRemote ? (
                <Button size="sm" className="h-7 text-xs" onClick={onConnectGit}>
                  Connect Git
                </Button>
              ) : undefined
            }
          />
          <ChecklistItem
            done={false}
            label="Describe a change and request review"
            action={
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onGoChanges}>
                Open Changes
              </Button>
            }
          />
        </ol>
      </div>
    </div>
  )
}

function ChecklistItem({
  done,
  label,
  action,
}: {
  done: boolean
  label: string
  action?: ReactNode
}) {
  return (
    <li className="flex items-center gap-2">
      {done ? (
        <CheckCircle2 className="h-4 w-4 text-green-600" />
      ) : (
        <Circle className="h-4 w-4 text-muted-foreground" />
      )}
      <span className="flex-1 text-xs">{label}</span>
      {action}
    </li>
  )
}
