import { useMemo, useState } from "react"
import {
  BookMarked,
  Clock,
  FlaskConical,
  FolderGit2,
  Plus,
  Search,
  Trash2,
} from "lucide-react"
import { useWorkspaces } from "@/hooks/use-workspaces"
import { useToast } from "@/components/toast-provider"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { formatRelativeTime } from "@/lib/format"
import { workspacePickRepoPath, type WorkspaceSummary } from "@/lib/ipc"

interface Props {
  onSelect: (workspace: WorkspaceSummary) => void
}

const AVATAR_STYLES = [
  "bg-blue-500/10 text-blue-700 dark:bg-blue-400/10 dark:text-blue-300",
  "bg-violet-500/10 text-violet-700 dark:bg-violet-400/10 dark:text-violet-300",
  "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300",
  "bg-amber-500/10 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300",
  "bg-rose-500/10 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300",
  "bg-cyan-500/10 text-cyan-700 dark:bg-cyan-400/10 dark:text-cyan-300",
]

function workspaceInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  return words
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("")
}

function avatarStyle(id: string): string {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return AVATAR_STYLES[Math.abs(hash) % AVATAR_STYLES.length]
}

function shortenPath(path: string): string {
  const parts = path.split("/").filter(Boolean)
  if (parts.length <= 3) return path
  return `…/${parts.slice(-2).join("/")}`
}

function WorkspaceGridSkeleton() {
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Card key={i} className="h-full gap-4 py-4">
          <CardHeader className="flex flex-row items-start gap-3">
            <div className="size-10 shrink-0 animate-pulse rounded-lg bg-muted" />
            <div className="min-w-0 flex-1 space-y-2 pt-1">
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
              <div className="h-3 w-20 animate-pulse rounded bg-muted/70" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="h-3 w-full animate-pulse rounded bg-muted/70" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-muted/70" />
            </div>
          </CardContent>
          <CardFooter className="mt-auto justify-between border-t pt-3">
            <div className="h-3 w-28 animate-pulse rounded bg-muted/60" />
            <div className="h-3 w-16 animate-pulse rounded bg-muted/60" />
          </CardFooter>
        </Card>
      ))}
    </div>
  )
}

function WorkspaceCard({
  workspace,
  onSelect,
  onRemove,
}: {
  workspace: WorkspaceSummary
  onSelect: (workspace: WorkspaceSummary) => void
  onRemove: (workspace: WorkspaceSummary) => void
}) {
  return (
    <Card
      role="button"
      tabIndex={0}
      className="group h-full cursor-pointer gap-4 py-4 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onSelect(workspace)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onSelect(workspace)
        }
      }}
    >
      <CardHeader className="flex flex-row items-start gap-3">
        <div
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-semibold",
            avatarStyle(workspace.id),
          )}
        >
          {workspaceInitials(workspace.name)}
        </div>
        <div className="min-w-0 flex-1 space-y-1 pt-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <CardTitle className="min-w-0 truncate leading-snug">
              {workspace.name}
            </CardTitle>
            {workspace.isDemo && (
              <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                Demo
              </span>
            )}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${workspace.name}`}
          className="-mr-1.5 -mt-1.5 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={(event) => {
            event.stopPropagation()
            onRemove(workspace)
          }}
        >
          <Trash2 />
        </Button>
      </CardHeader>

      <CardContent className="flex-1">
        <CardDescription className="line-clamp-2 min-h-10 leading-relaxed">
          {workspace.description.trim() || "No description"}
        </CardDescription>
      </CardContent>

      <CardFooter className="mt-auto justify-between gap-3 border-t pt-3 text-xs text-muted-foreground">
        <span
          className="flex min-w-0 items-center gap-1.5"
          title={workspace.repoPath}
        >
          <FolderGit2 className="size-3.5 shrink-0" />
          <span className="truncate font-mono">
            {shortenPath(workspace.repoPath)}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
          <Clock className="size-3.5" />
          {formatRelativeTime(workspace.createdAt)}
        </span>
      </CardFooter>
    </Card>
  )
}

export function WorkspaceDashboard({ onSelect }: Props) {
  const { workspaces, loading, error, create, createDemo, importRepository, remove } = useWorkspaces()
  const { addToast } = useToast()
  const [showCreate, setShowCreate] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [creating, setCreating] = useState(false)
  const [creatingDemo, setCreatingDemo] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [repoPath, setRepoPath] = useState("")
  const [pendingDelete, setPendingDelete] = useState<WorkspaceSummary | null>(null)
  const [removing, setRemoving] = useState(false)
  const [filter, setFilter] = useState("")

  const visibleWorkspaces = useMemo(() => {
    const sorted = [...workspaces].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )
    const query = filter.trim().toLowerCase()
    if (!query) return sorted
    return sorted.filter(
      (ws) =>
        ws.name.toLowerCase().includes(query) ||
        ws.description.toLowerCase().includes(query) ||
        ws.repoPath.toLowerCase().includes(query),
    )
  }, [workspaces, filter])

  async function handleCreate() {
    setCreateError(null)
    setCreating(true)
    try {
      const ws = await create(name, description)
      setShowCreate(false)
      setName("")
      setDescription("")
      onSelect(ws)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create")
    } finally {
      setCreating(false)
    }
  }

  async function handlePickRepoPath() {
    setCreateError(null)
    try {
      const selected = await workspacePickRepoPath()
      if (!selected) return
      setRepoPath(selected)
      if (!name.trim()) {
        const parts = selected.split(/[/\\]/).filter(Boolean)
        const folder = parts[parts.length - 1] ?? ""
        if (folder) setName(folder)
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to open folder picker")
    }
  }

  async function handleImport() {
    setCreateError(null)
    setCreating(true)
    try {
      const workspace = await importRepository(repoPath, name, description)
      setShowImport(false)
      setRepoPath("")
      setName("")
      setDescription("")
      onSelect(workspace)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to import repository")
    } finally {
      setCreating(false)
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return
    setRemoving(true)
    try {
      await remove(pendingDelete.id)
      setPendingDelete(null)
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Failed to remove workspace")
    } finally {
      setRemoving(false)
    }
  }

  async function handleCreateDemo() {
    setCreateError(null)
    setCreatingDemo(true)
    try {
      const workspace = await createDemo()
      addToast("success", "Demo workspace created")
      onSelect(workspace)
    } catch (err) {
      const message = typeof err === "string" ? err : err instanceof Error ? err.message : "Failed to create demo workspace"
      setCreateError(message)
      addToast("error", message)
    } finally {
      setCreatingDemo(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-8 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Workspaces</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Local-first docs with reviewable, Git-grade history.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={handleCreateDemo} disabled={creatingDemo}>
            <FlaskConical />
            {creatingDemo ? "Creating demo…" : "Demo workspace"}
          </Button>
          <Button variant="outline" onClick={() => setShowImport(true)}>
            <FolderGit2 />
            Import repository
          </Button>
          <Button onClick={() => setShowCreate(true)}>
            <Plus />
            New workspace
          </Button>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-md bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {!loading && workspaces.length > 0 && (
        <div className="relative mt-6 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter workspaces…"
            className="pl-9"
            aria-label="Filter workspaces"
          />
        </div>
      )}

      {loading ? (
        <WorkspaceGridSkeleton />
      ) : workspaces.length === 0 ? (
        <section className="flex flex-1 flex-col items-center justify-center py-12">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <BookMarked className="size-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold tracking-tight">
            Start documenting
          </h2>
          <p className="mt-1 max-w-md text-center text-sm text-muted-foreground">
            Every workspace is a local Git-compatible repository. Write Markdown,
            get reviewable history, and sync with your team when you're ready.
          </p>
          <div className="mt-8 grid w-full max-w-3xl gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="group flex flex-col items-start gap-2 rounded-lg border border-border bg-card p-5 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Plus className="size-4" />
              </span>
              <span className="text-sm font-medium">Create a workspace</span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                A fresh local repo with the VersionDocs folder structure.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowImport(true)}
              className="group flex flex-col items-start gap-2 rounded-lg border border-border bg-card p-5 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <FolderGit2 className="size-4" />
              </span>
              <span className="text-sm font-medium">Import a repository</span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                Bring an existing Git repo of Markdown docs under review.
              </span>
            </button>
            <button
              type="button"
              onClick={handleCreateDemo}
              disabled={creatingDemo}
              className="group flex flex-col items-start gap-2 rounded-lg border border-border bg-card p-5 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <FlaskConical className="size-4" />
              </span>
              <span className="text-sm font-medium">
                {creatingDemo ? "Creating demo…" : "Try the demo"}
              </span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                Explore a sample workspace with reviews, comments, and history.
              </span>
            </button>
          </div>
        </section>
      ) : visibleWorkspaces.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
          <p className="text-sm font-medium">No matches for “{filter.trim()}”</p>
          <p className="text-xs text-muted-foreground">
            Try a different name, description, or path.
          </p>
          <Button variant="outline" size="sm" onClick={() => setFilter("")}>
            Clear filter
          </Button>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleWorkspaces.map((ws) => (
            <WorkspaceCard
              key={ws.id}
              workspace={ws}
              onSelect={onSelect}
              onRemove={setPendingDelete}
            />
          ))}
        </div>
      )}

      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Workspace</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="ws-name">Name</Label>
              <Input
                id="ws-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Platform team docs"
                autoFocus
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="ws-desc">Description (optional)</Label>
              <Input
                id="ws-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="RFCs, ADRs, and runbooks for the platform team"
              />
            </div>
            {createError && (
              <p className="text-sm text-destructive">{createError}</p>
            )}
            <Button onClick={handleCreate} disabled={creating || !name.trim()}>
              {creating ? "Creating…" : "Create"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showImport} onOpenChange={setShowImport}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import Git Repository</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="repo-path">Repository path</Label>
              <div className="flex gap-2">
                <Input
                  id="repo-path"
                  value={repoPath}
                  onChange={(event) => setRepoPath(event.target.value)}
                  placeholder="/Users/you/Development/team-docs"
                  autoFocus
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePickRepoPath}
                  disabled={creating}
                >
                  Browse…
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="import-name">Workspace name</Label>
              <Input
                id="import-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Team Docs"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="import-description">Description (optional)</Label>
              <Input
                id="import-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            {createError && <p className="text-sm text-destructive">{createError}</p>}
            <Button
              onClick={handleImport}
              disabled={creating || !repoPath.trim() || !name.trim()}
            >
              {creating ? "Importing…" : "Import Repository"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !removing) setPendingDelete(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove workspace</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Remove “{pendingDelete?.name}” from VersionDocs? The repository
              files will stay on disk.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setPendingDelete(null)}
                disabled={removing}
              >
                Cancel
              </Button>
              <Button
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={handleConfirmDelete}
                disabled={removing}
              >
                {removing ? "Removing…" : "Remove"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
