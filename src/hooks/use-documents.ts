import { useState, useCallback, useRef, useEffect } from "react"
import { invoke } from "@tauri-apps/api/core"
import {
  documentRecoveryDiscard,
  documentRecoveryGet,
  documentSave,
  type RecoveryBufferData,
} from "@/lib/ipc"

export function useDocumentContent(workspaceId: string, filePath: string | null) {
  const [content, setContent] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [recovery, setRecovery] = useState<RecoveryBufferData | null>(null)

  const contentRef = useRef("")
  const dirtyRef = useRef(false)
  const filePathRef = useRef<string | null>(filePath)

  contentRef.current = content
  dirtyRef.current = dirty

  useEffect(() => {
    const oldPath = filePathRef.current
    if (oldPath && oldPath !== filePath && dirtyRef.current) {
      invoke("document_write", {
        workspaceId,
        filePath: oldPath,
        content: contentRef.current,
      }).catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to save before switching files")
      })
    }
    filePathRef.current = filePath
  }, [filePath, workspaceId])

  const load = useCallback(async () => {
    if (!filePath) {
      setContent("")
      return
    }
    setLoading(true)
    setError(null)
    try {
      const text = await invoke<string>("document_read", {
        workspaceId,
        filePath,
      })
      setContent(text)
      setDirty(false)
      const pendingRecovery = await documentRecoveryGet(workspaceId, filePath)
      setRecovery(
        pendingRecovery && pendingRecovery.content !== text ? pendingRecovery : null,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load file")
    } finally {
      setLoading(false)
    }
  }, [workspaceId, filePath])

  const save = useCallback(
    async (newContent: string, generation = 0) => {
      if (!filePath) return
      try {
        setError(null)
        await documentSave(workspaceId, filePath, newContent, generation)
        setDirty(false)
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save")
        throw err
      }
    },
    [workspaceId, filePath]
  )

  const setContentAndDirty = useCallback((value: string) => {
    setContent(value)
    setDirty(true)
  }, [])

  const restoreRecovery = useCallback(() => {
    if (!recovery) return
    setContent(recovery.content)
    setDirty(true)
    setRecovery(null)
  }, [recovery])

  const discardRecovery = useCallback(async () => {
    if (!filePath) return
    await documentRecoveryDiscard(workspaceId, filePath)
    setRecovery(null)
  }, [filePath, workspaceId])

  return {
    content,
    loading,
    error,
    dirty,
    recovery,
    load,
    save,
    setContent: setContentAndDirty,
    restoreRecovery,
    discardRecovery,
  }
}
