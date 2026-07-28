import { extractToc, type TocEntry } from "@/lib/markdown-blocks"

interface Props {
  content: string
  onJump: (from: number) => void
}

export function DocumentOutline({ content, onJump }: Props) {
  const entries: TocEntry[] = extractToc(content)
  if (entries.length === 0) {
    return (
      <div className="px-3 py-4 text-xs text-muted-foreground">
        Headings will appear here as an outline.
      </div>
    )
  }

  return (
    <nav className="space-y-0.5 p-2" aria-label="Document outline">
      {entries.map((entry) => (
        <button
          key={`${entry.from}-${entry.text}`}
          type="button"
          className="block w-full truncate rounded px-2 py-1 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          style={{ paddingLeft: `${(entry.level - 1) * 10 + 8}px` }}
          onClick={() => onJump(entry.from)}
          title={entry.text}
        >
          {entry.text}
        </button>
      ))}
    </nav>
  )
}
