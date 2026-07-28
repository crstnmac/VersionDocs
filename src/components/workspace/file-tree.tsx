import { useState, useCallback, useRef, useEffect } from "react"
import { invoke } from "@tauri-apps/api/core"
import type { FileNode } from "@/lib/ipc"
import { useToast } from "@/components/toast-provider"
import {
  File, FileText, FileCode, FileJson, FileCog, FilePlus, FolderPlus,
  Folder, FolderOpen, ChevronRight, Trash2, PenLine, ChevronLeft,
} from "lucide-react"

function findNode(nodes: FileNode[], path: string): FileNode | null {
  for (const node of nodes) {
    if (node.path === path) return node
    if (node.children.length > 0) {
      const found = findNode(node.children, path)
      if (found) return found
    }
  }
  return null
}

function getFileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase()
  switch (ext) {
    case "md": case "markdown": case "txt": return { Icon: FileText, color: "text-blue-400" }
    case "js": case "ts": case "tsx": case "jsx": case "py": case "rs":
    case "go": case "sh": case "bash": return { Icon: FileCode, color: "text-amber-400" }
    case "json": return { Icon: FileJson, color: "text-yellow-400" }
    case "yml": case "yaml": case "toml": case "cfg": case "ini": return { Icon: FileCog, color: "text-slate-400" }
    default: return { Icon: File, color: "text-muted-foreground" }
  }
}

interface ContextMenu { x: number; y: number; path: string; isDir: boolean }
interface InlineEdit { path: string; name: string; isDir: boolean }

interface Props {
  workspaceId: string
  files: FileNode[]
  selectedPath: string | null
  onSelect: (path: string) => void
  onRefresh: () => void
}

const ROW_H = 22
const INDENT = 16

export function FileTree({ workspaceId, files, selectedPath, onSelect, onRefresh }: Props) {
  const [creating, setCreating] = useState<{ parent: string; isDir: boolean } | null>(null)
  const [newName, setNewName] = useState("")
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null)
  const [renaming, setRenaming] = useState<InlineEdit | null>(null)
  const [collapseKey, setCollapseKey] = useState(0)
  const [expandFor, setExpandFor] = useState<string | null>(null)
  const [autoExpand, setAutoExpand] = useState<Record<string, boolean>>({})
  const newNameRef = useRef<HTMLInputElement>(null)
  const treeContainerRef = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(false)
  const [activePath, setActivePath] = useState<string | null>(null)
  const { addToast } = useToast()

  useEffect(() => { if (creating || renaming) newNameRef.current?.focus() }, [creating, renaming])
  useEffect(() => {
    const handler = () => setContextMenu(null)
    document.addEventListener("click", handler)
    return () => document.removeEventListener("click", handler)
  }, [])
  useEffect(() => {
    if (!selectedPath) { setAutoExpand({}); return }
    const expands: Record<string, boolean> = {}
    const parts = selectedPath.split("/")
    for (let i = 0; i < parts.length; i++) {
      const ancestor = parts.slice(0, i + 1).join("/")
      expands[ancestor] = true
    }
    setAutoExpand((prev) => {
      const changed = Object.keys(expands).some((k) => !prev[k])
      return changed ? expands : prev
    })
  }, [selectedPath])

  const handleCreate = useCallback(async () => {
    if (!creating || !newName.trim()) return
    const fullPath = creating.parent ? `${creating.parent}/${newName}` : newName
    try {
      await invoke("document_create", { workspaceId, filePath: fullPath })
      onRefresh()
      onSelect(fullPath)
      addToast("success", `Created ${creating.isDir ? "folder" : "file"} "${newName}"`)
    } catch (err) { addToast("error", err instanceof Error ? err.message : String(err)) }
    finally { setCreating(null); setNewName("") }
  }, [creating, newName, workspaceId, onRefresh, onSelect, addToast])

  const handleDelete = useCallback(async (path: string) => {
    try { await invoke("document_delete", { workspaceId, filePath: path }); onRefresh() }
    catch (err) { addToast("error", err instanceof Error ? err.message : String(err)) }
  }, [workspaceId, onRefresh, addToast])

  const handleRenameSave = useCallback(async () => {
    if (!renaming || !renaming.name.trim()) { setRenaming(null); return }
    const dir = renaming.path.split("/").slice(0, -1).join("/")
    const newPath = dir ? `${dir}/${renaming.name}` : renaming.name
    try {
      await invoke("document_rename", { workspaceId, oldPath: renaming.path, newPath })
      onRefresh()
      if (selectedPath === renaming.path) onSelect(newPath)
    } catch (err) { addToast("error", err instanceof Error ? err.message : String(err)) }
    finally { setRenaming(null) }
  }, [renaming, workspaceId, onRefresh, selectedPath, onSelect, addToast])

  const handleContextMenu = useCallback((e: React.MouseEvent, path: string, isDir: boolean) => {
    e.preventDefault(); e.stopPropagation()
    if (isDir) {
      setExpandFor(path)
    } else {
      onSelect(path)
    }
    setContextMenu({ x: e.clientX, y: e.clientY, path, isDir })
  }, [onSelect])

  const startCreate = useCallback((parent: string, isDir: boolean) => {
    setCreating({ parent, isDir })
    setNewName("")
    if (parent) setExpandFor(parent)
  }, [])

  const resolveCreateParent = useCallback((): string => {
    if (!activePath) return ""
    const node = findNode(files, activePath)
    if (!node) return ""
    return node.type === "directory" ? activePath : activePath.split("/").slice(0, -1).join("/")
  }, [activePath, files])

  const ctx = contextMenu

  return (
    <div
      className="flex flex-col h-full border-r border-border select-none outline-none"
      ref={treeContainerRef}
      onMouseDown={() => setFocused(true)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false) }}>
      <div className="flex items-center justify-between px-3 h-9 border-b border-border shrink-0">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Explorer</span>
        <div className="flex gap-0.5">
          <button className="h-7 w-7 flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            title="New file" onClick={() => startCreate(resolveCreateParent(), false)}>
            <FilePlus className="h-4 w-4" />
          </button>
          <button className="h-7 w-7 flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            title="New folder" onClick={() => startCreate(resolveCreateParent(), true)}>
            <FolderPlus className="h-4 w-4" />
          </button>
          <button className="h-7 w-7 flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            title="Collapse all" onClick={() => setCollapseKey((k) => k + 1)}>
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto tree-scroll">
        <div className="py-1">
          {files.length === 0 && !creating ? (
            <p className="text-xs text-muted-foreground px-5 py-4">No files in this workspace</p>
          ) : (
            <>
              {creating && creating.parent === "" && (
                <InlineInput depth={0} isDir={creating.isDir} value={newName}
                  onChange={setNewName} onDone={handleCreate}
                  onCancel={() => { setCreating(null); setNewName("") }} inputRef={newNameRef} />
              )}
              <TreeNodes
                nodes={files} selectedPath={selectedPath} onSelect={onSelect}
                onDelete={handleDelete} onContextMenu={handleContextMenu}
                collapseKey={collapseKey} depth={0} focused={focused}
                autoExpand={autoExpand} activePath={activePath} setActivePath={setActivePath}
                creating={creating} setCreating={setCreating}
                newName={newName} setNewName={setNewName}
                handleCreate={handleCreate} newNameRef={newNameRef}
                renaming={renaming} setRenaming={setRenaming}
                handleRenameSave={handleRenameSave} expandFor={expandFor}
              />
            </>
          )}
        </div>
      </div>

      {ctx && (
        <div className="fixed z-50 bg-popover border border-border rounded-md shadow-lg py-1 w-44 text-xs"
          style={{ left: ctx.x, top: ctx.y }} onClick={(e) => e.stopPropagation()}>
          {ctx.isDir && (<>
            <button className="flex items-center gap-2 w-full px-3 py-1.5 hover:bg-muted text-left"
              onClick={() => { startCreate(ctx.path, false); setContextMenu(null) }}>
              <FilePlus className="h-3.5 w-3.5 text-muted-foreground" /> New File
            </button>
            <button className="flex items-center gap-2 w-full px-3 py-1.5 hover:bg-muted text-left"
              onClick={() => { startCreate(ctx.path, true); setContextMenu(null) }}>
              <FolderPlus className="h-3.5 w-3.5 text-muted-foreground" /> New Folder
            </button>
            <div className="border-t border-border my-1" />
          </>)}
          <button className="flex items-center gap-2 w-full px-3 py-1.5 hover:bg-muted text-left"
            onClick={() => {
              const parts = ctx.path.split("/")
              setRenaming({ path: ctx.path, name: parts[parts.length - 1], isDir: ctx.isDir })
              setContextMenu(null)
            }}>
            <PenLine className="h-3.5 w-3.5 text-muted-foreground" /> Rename
          </button>
          <button className="flex items-center gap-2 w-full px-3 py-1.5 hover:bg-muted text-destructive text-left"
            onClick={() => { handleDelete(ctx.path); setContextMenu(null) }}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      )}
    </div>
  )
}

function IndentGuides({ depth, showLast }: { depth: number; showLast: boolean }) {
  if (depth <= 0) return null
  return (
    <>
      {Array.from({ length: depth - 1 }).map((_, i) => (
        <span key={i} className="absolute top-0 bottom-0 border-l border-border/40"
          style={{ left: 8 + i * INDENT, width: 1 }} />
      ))}
      {showLast && (
        <span className="absolute top-0 bottom-0 border-l border-border/40"
          style={{ left: 8 + (depth - 1) * INDENT, width: 1 }} />
      )}
    </>
  )
}

function InlineInput({ depth, isDir, value, onChange, onDone, onCancel, inputRef }: {
  depth: number; isDir: boolean; value: string
  onChange: (v: string) => void; onDone: () => void; onCancel: () => void
  inputRef: React.RefObject<HTMLInputElement | null>
}) {
  const px = 8 + depth * INDENT
  return (
    <div className="flex items-center h-[22px] relative" style={{ paddingLeft: px }}>
      <IndentGuides depth={depth} showLast />
      <span className="w-4 shrink-0 flex justify-center relative z-10">
        {isDir
          ? <Folder className="h-4 w-4 shrink-0 text-amber-500" />
          : <File className="h-4 w-4 shrink-0 text-muted-foreground" />}
      </span>
      <input ref={inputRef}
        className="flex-1 h-full bg-transparent border-0 outline-none text-[13px] text-foreground placeholder:text-muted-foreground px-1"
        value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={isDir ? "folder-name" : "file.md"}
        onKeyDown={(e) => { if (e.key === "Enter") onDone(); if (e.key === "Escape") onCancel() }}
        onBlur={() => { if (value.trim()) onDone(); else onCancel() }} />
    </div>
  )
}

interface TreeNodesProps {
  nodes: FileNode[]
  selectedPath: string | null; onSelect: (path: string) => void
  onDelete: (path: string) => void
  onContextMenu: (e: React.MouseEvent, path: string, isDir: boolean) => void
  collapseKey: number; depth: number; focused: boolean; autoExpand: Record<string, boolean>
  activePath: string | null; setActivePath: (v: string | null) => void
  creating: { parent: string; isDir: boolean } | null; setCreating: (v: { parent: string; isDir: boolean } | null) => void
  newName: string; setNewName: (v: string) => void
  handleCreate: () => void; newNameRef: React.RefObject<HTMLInputElement | null>
  renaming: InlineEdit | null; setRenaming: (v: InlineEdit | null) => void
  handleRenameSave: () => void; expandFor: string | null
}

function TreeNodes({
  nodes, selectedPath, onSelect, onDelete, onContextMenu,
  collapseKey, depth, focused, autoExpand, activePath, setActivePath,
  creating, setCreating, newName, setNewName, handleCreate, newNameRef,
  renaming, setRenaming, handleRenameSave, expandFor,
}: TreeNodesProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  useEffect(() => { setExpanded({}) }, [collapseKey])

  const handleKeyDown = (e: React.KeyboardEvent, node: FileNode) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      node.type === "directory"
        ? setExpanded((p) => ({ ...p, [node.path]: !p[node.path] }))
        : onSelect(node.path)
    }
    if (e.key === "ArrowRight") {
      if (node.type === "directory" && !expanded[node.path]) {
        setExpanded((p) => ({ ...p, [node.path]: true }))
      } else if (node.type === "file") {
        onSelect(node.path)
      }
    }
    if (e.key === "ArrowLeft" && node.type === "directory" && expanded[node.path]) {
      setExpanded((p) => ({ ...p, [node.path]: false }))
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const container = (e.target as HTMLElement).closest(".tree-scroll") as HTMLElement
      if (!container) return
      const rows = Array.from(container.querySelectorAll('[role="treeitem"]')) as HTMLElement[]
      const idx = rows.indexOf(e.target as HTMLElement)
      const nextIdx = e.key === "ArrowDown" ? idx + 1 : idx - 1
      if (nextIdx >= 0 && nextIdx < rows.length) {
        rows[nextIdx].focus()
      }
    }
  }

  return nodes.map((node) => {
    const isDir = node.type === "directory"
    const isOpen = expanded[node.path] ?? (expandFor === node.path || autoExpand[node.path] ? true : false)
    const isSelected = selectedPath === node.path || activePath === node.path
    const px = 8 + depth * INDENT

    if (isDir && renaming && renaming.path === node.path) {
      return (
        <div key={node.path}>
          <InlineInput depth={depth} isDir value={renaming.name}
            onChange={(v) => setRenaming({ ...renaming, name: v })}
            onDone={handleRenameSave} onCancel={() => handleRenameSave()}
            inputRef={newNameRef} />
        </div>
      )
    }

    if (!isDir && renaming && renaming.path === node.path) {
      return (
        <div key={node.path}>
          <InlineInput depth={depth} isDir={false} value={renaming.name}
            onChange={(v) => setRenaming({ ...renaming, name: v })}
            onDone={handleRenameSave} onCancel={() => handleRenameSave()}
            inputRef={newNameRef} />
        </div>
      )
    }

    if (isDir) {
      const showCreate = creating && creating.parent === node.path && isOpen
      return (
        <div key={node.path}>
          <div
            role="treeitem"
            tabIndex={0}
            aria-expanded={isOpen}
            aria-selected={isSelected}
            ref={(el) => { if (el) rowRefs.current.set(node.path, el) }}
            className={`flex items-center outline-none cursor-pointer relative text-[13px] leading-[22px] ${
              isSelected
                ? "bg-[--vscode-list-activeSelectionBackground] text-[--vscode-list-activeSelectionForeground]"
                : "text-[--vscode-foreground] hover:bg-[--vscode-list-hoverBackground]"
            }`}
            style={{ height: ROW_H, paddingLeft: px }}
            onKeyDown={(e) => handleKeyDown(e, node)}
            onClick={() => {
              setActivePath(node.path)
              setExpanded((p) => ({ ...p, [node.path]: !p[node.path] }))
            }}
            onContextMenu={(e) => onContextMenu(e, node.path, true)}>
            {isSelected && (
              <span className={`absolute left-0 top-0 bottom-0 w-[3px] ${focused ? "bg-primary" : "bg-muted-foreground/30"}`} />
            )}
            <IndentGuides depth={depth} showLast />
            <span className="w-4 h-full shrink-0 flex items-center justify-center relative z-10">
              <ChevronRight className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${isOpen ? "rotate-90" : ""}`} />
            </span>
            <span className="ml-0.5 flex items-center gap-1.5 min-w-0">
              {isOpen
                ? <FolderOpen className="h-4 w-4 shrink-0 text-amber-500" />
                : <Folder className="h-4 w-4 shrink-0 text-amber-500" />}
              <span className="truncate">{node.name}</span>
            </span>
          </div>
          {isOpen && (
            <>
              {showCreate && (
                <InlineInput depth={depth + 1} isDir={creating!.isDir} value={newName}
                  onChange={setNewName} onDone={handleCreate}
                  onCancel={() => { setCreating(null); setNewName("") }} inputRef={newNameRef} />
              )}
              {node.children.length > 0 && (
                <TreeNodes
                  nodes={node.children} selectedPath={selectedPath} onSelect={onSelect}
                  onDelete={onDelete} onContextMenu={onContextMenu}
                  collapseKey={collapseKey} depth={depth + 1} focused={focused}
                  autoExpand={autoExpand} activePath={activePath} setActivePath={setActivePath}
                  creating={creating} setCreating={setCreating}
                  newName={newName} setNewName={setNewName}
                  handleCreate={handleCreate} newNameRef={newNameRef}
                  renaming={renaming} setRenaming={setRenaming}
                  handleRenameSave={handleRenameSave} expandFor={expandFor}
                />
              )}
            </>
          )}
        </div>
      )
    }

    const { Icon: FileIcon, color } = getFileIcon(node.name)
    return (
      <div key={node.path} className="group relative">
        <div
          role="treeitem"
          tabIndex={0}
          aria-selected={isSelected}
          ref={(el) => { if (el) rowRefs.current.set(node.path, el) }}
          className={`flex items-center outline-none cursor-pointer relative text-[13px] leading-[22px] ${
            isSelected
              ? "bg-[--vscode-list-activeSelectionBackground] text-[--vscode-list-activeSelectionForeground]"
              : "text-[--vscode-foreground] hover:bg-[--vscode-list-hoverBackground]"
          }`}
          style={{ height: ROW_H, paddingLeft: px }}
          onKeyDown={(e) => handleKeyDown(e, node)}
          onClick={() => {
            setActivePath(node.path)
            onSelect(node.path)
          }}
          onContextMenu={(e) => onContextMenu(e, node.path, false)}>
          {isSelected && (
            <span className={`absolute left-0 top-0 bottom-0 w-[3px] ${focused ? "bg-primary" : "bg-muted-foreground/30"}`} />
          )}
          <IndentGuides depth={depth} showLast />
          <span className="w-4 shrink-0 relative z-10" />
          <span className="flex items-center gap-1.5 min-w-0 mr-6">
            <FileIcon className={`h-4 w-4 shrink-0 ${color}`} />
            <span className="truncate">{node.name}</span>
          </span>
        </div>
        <button
          className="absolute right-0.5 top-0 h-[22px] w-5 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive rounded bg-transparent border-0 cursor-pointer"
          onClick={(e) => { e.stopPropagation(); onDelete(node.path) }}
          title="Delete">
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    )
  })
}
