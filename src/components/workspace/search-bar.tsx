import { useState, useCallback, useRef, useEffect } from "react"
import { Search, File } from "lucide-react"
import { Input } from "@/components/ui/input"
import { type SearchResult, documentSearch } from "@/lib/ipc"

interface Props {
  workspaceId: string
  onSelectFile: (path: string) => void
}

export function SearchBar({ workspaceId, onSelectFile }: Props) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<SearchResult[]>([])
  const [open, setOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const containerRef = useRef<HTMLDivElement>(null)

  const doSearch = useCallback(
    async (q: string) => {
      if (!q.trim()) {
        setResults([])
        setOpen(false)
        return
      }
      setSearching(true)
      setOpen(true)
      try {
        const r = await documentSearch(workspaceId, q)
        setResults(r.slice(0, 20))
      } catch {
        setResults([])
      } finally {
        setSearching(false)
      }
    },
    [workspaceId]
  )

  const handleChange = useCallback(
    (value: string) => {
      setQuery(value)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => doSearch(value), 200)
    },
    [doSearch]
  )

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  return (
    <div className="relative" ref={containerRef}>
      <div className="flex items-center gap-1">
        <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <Input
          className="h-7 text-xs border-0 bg-transparent focus-visible:ring-0 px-0 w-40"
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          placeholder="Search docs…"
          onFocus={() => query && results.length > 0 && setOpen(true)}
        />
      </div>
      {open && (
        <div className="absolute top-full left-0 mt-1 w-80 bg-popover border border-border rounded-md shadow-lg z-50 max-h-80 overflow-auto">
          {searching ? (
            <div className="p-3 text-xs text-muted-foreground">Searching…</div>
          ) : results.length === 0 ? (
            <div className="p-3 text-xs text-muted-foreground">No results</div>
          ) : (
            results.map((r) => (
              <button
                key={r.filePath}
                className="flex items-start gap-2 w-full text-left p-3 hover:bg-muted transition-colors border-b border-border last:border-0"
                onClick={() => {
                  onSelectFile(r.filePath)
                  setOpen(false)
                  setQuery("")
                  setResults([])
                }}
              >
                <File className="h-4 w-4 shrink-0 text-muted-foreground mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium truncate">{r.fileName}</div>
                  <div className="text-xs text-muted-foreground truncate mt-0.5">
                    {r.snippet}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
