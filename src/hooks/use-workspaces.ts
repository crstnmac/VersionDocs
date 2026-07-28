import { useState, useEffect, useCallback } from "react"
import {
  type WorkspaceSummary,
  workspaceList,
  workspaceCreate,
  workspaceCreateDemo,
  workspaceDelete,
  workspaceImport,
} from "@/lib/ipc"

export function useWorkspaces() {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await workspaceList()
      setWorkspaces(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load workspaces")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const create = useCallback(
    async (name: string, description: string) => {
      const ws = await workspaceCreate(name, description)
      setWorkspaces((prev) => [...prev, ws])
      return ws
    },
    []
  )

  const remove = useCallback(async (id: string) => {
    await workspaceDelete(id)
    setWorkspaces((prev) => prev.filter((w) => w.id !== id))
  }, [])

  const importRepository = useCallback(
    async (repoPath: string, name: string, description: string) => {
      const workspace = await workspaceImport(repoPath, name, description)
      setWorkspaces((previous) => [...previous, workspace])
      return workspace
    },
    [],
  )

  const createDemo = useCallback(async () => {
    const workspace = await workspaceCreateDemo()
    setWorkspaces((prev) => [...prev, workspace])
    return workspace
  }, [])

  return {
    workspaces,
    loading,
    error,
    refresh,
    create,
    createDemo,
    importRepository,
    remove,
  }
}
