import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { MarkdownPreview } from "@/components/workspace/markdown-preview"
import {
  buildRenderedDiffSegments,
  projectMarkdownDiff,
  type RenderedDiffSegment,
} from "@/lib/markdown-diff"

interface Props {
  diff: string
}

type RowType = "context" | "add" | "del" | "hunk"

interface DiffRow {
  type: RowType
  oldNo: number | null
  newNo: number | null
  text: string
}

interface DiffFile {
  name: string
  rows: DiffRow[]
  additions: number
  deletions: number
}

const HUNK_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = []
  let current: DiffFile | null = null
  let oldNo = 0
  let newNo = 0

  const ensureFile = () => {
    if (!current) {
      current = { name: "", rows: [], additions: 0, deletions: 0 }
      files.push(current)
    }
    return current
  }

  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git")) {
      const match = line.match(/ b\/(.+)$/)
      current = {
        name: match ? match[1] : line.replace(/^diff --git /, ""),
        rows: [],
        additions: 0,
        deletions: 0,
      }
      files.push(current)
      continue
    }

    if (
      line.startsWith("index ") ||
      line.startsWith("old mode") ||
      line.startsWith("new mode") ||
      line.startsWith("new file") ||
      line.startsWith("deleted file") ||
      line.startsWith("similarity ") ||
      line.startsWith("rename ") ||
      line.startsWith("--- ") ||
      line.startsWith("\\ No newline")
    ) {
      continue
    }

    if (line.startsWith("+++ ")) {
      const file = ensureFile()
      if (!file.name) {
        file.name = line.replace(/^\+\+\+ b\//, "").replace(/^\+\+\+ /, "")
      }
      continue
    }

    if (line.startsWith("@@")) {
      const file = ensureFile()
      const match = line.match(HUNK_RE)
      if (match) {
        oldNo = parseInt(match[1], 10)
        newNo = parseInt(match[2], 10)
      }
      file.rows.push({ type: "hunk", oldNo: null, newNo: null, text: line })
      continue
    }

    const file = ensureFile()
    if (line.startsWith("+")) {
      file.rows.push({ type: "add", oldNo: null, newNo, text: line.slice(1) })
      newNo += 1
      file.additions += 1
    } else if (line.startsWith("-")) {
      file.rows.push({ type: "del", oldNo, newNo: null, text: line.slice(1) })
      oldNo += 1
      file.deletions += 1
    } else {
      const text = line.startsWith(" ") ? line.slice(1) : line
      file.rows.push({ type: "context", oldNo, newNo, text })
      oldNo += 1
      newNo += 1
    }
  }

  return files.filter((file) => file.rows.length > 0)
}

function SegmentList({
  segments,
  emptyLabel,
}: {
  segments: RenderedDiffSegment[]
  emptyLabel: string
}) {
  if (segments.length === 0) {
    return (
      <p className="p-4 text-sm text-muted-foreground italic">{emptyLabel}</p>
    )
  }
  return (
    <div className="space-y-2 p-3">
      {segments.map((segment, index) => {
        const tone =
          segment.kind === "add"
            ? "border-green-500/40 bg-green-500/10"
            : segment.kind === "del"
              ? "border-red-500/40 bg-red-500/10"
              : "border-transparent"
        return (
          <div
            key={`${segment.kind}-${index}`}
            className={`rounded-md border px-2 py-1 ${tone}`}
          >
            <MarkdownPreview content={segment.text} />
          </div>
        )
      })}
    </div>
  )
}

export function DiffViewer({ diff }: Props) {
  const [mode, setMode] = useState<"diff" | "rendered">("rendered")
  const files = useMemo(() => parseUnifiedDiff(diff), [diff])
  const projected = useMemo(() => projectMarkdownDiff(diff), [diff])
  const segments = useMemo(
    () => buildRenderedDiffSegments(projected.before, projected.after),
    [projected],
  )
  const hasRenderedMarkdown = Boolean(projected.before || projected.after)
  const isEmpty = files.length === 0

  return (
    <div className="overflow-auto">
      <div className="sticky top-0 z-10 flex gap-1 border-b border-border bg-background p-2">
        <Button
          variant={mode === "rendered" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 text-xs"
          onClick={() => setMode("rendered")}
          disabled={!hasRenderedMarkdown}
        >
          Rendered
        </Button>
        <Button
          variant={mode === "diff" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 text-xs"
          onClick={() => setMode("diff")}
        >
          Raw
        </Button>
      </div>

      {mode === "rendered" && hasRenderedMarkdown ? (
        <div className="grid min-h-80 grid-cols-2 divide-x divide-border">
          <section aria-label="Before">
            <div className="border-b border-border px-4 py-2 text-xs font-medium text-red-700 dark:text-red-300">
              Before
            </div>
            <SegmentList segments={segments.before} emptyLabel="No prior Markdown" />
          </section>
          <section aria-label="After">
            <div className="border-b border-border px-4 py-2 text-xs font-medium text-green-700 dark:text-green-300">
              After
            </div>
            <SegmentList segments={segments.after} emptyLabel="No new Markdown" />
          </section>
        </div>
      ) : isEmpty ? (
        <div className="flex items-center justify-center p-8 text-sm text-muted-foreground">
          No changes to display
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-3">
          {files.map((file, index) => (
            <DiffFileBlock key={`${file.name}-${index}`} file={file} />
          ))}
        </div>
      )}
    </div>
  )
}

function DiffFileBlock({ file }: { file: DiffFile }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/50 px-3 py-1.5">
        <span className="truncate font-mono text-xs font-medium" title={file.name}>
          {file.name || "(unknown file)"}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
          <span className="text-green-600 dark:text-green-400">+{file.additions}</span>
          <span className="text-red-600 dark:text-red-400">&minus;{file.deletions}</span>
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-mono text-xs leading-5">
          <tbody>
            {file.rows.map((row, i) => (
              <DiffLine key={i} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function DiffLine({ row }: { row: DiffRow }) {
  if (row.type === "hunk") {
    return (
      <tr className="select-none">
        <td
          colSpan={3}
          className="bg-blue-500/10 px-3 py-0.5 text-blue-700 dark:text-blue-300"
        >
          {row.text}
        </td>
      </tr>
    )
  }

  const rowBg =
    row.type === "add"
      ? "bg-green-500/10"
      : row.type === "del"
        ? "bg-red-500/10"
        : ""
  const gutterBg =
    row.type === "add"
      ? "bg-green-500/15 text-green-700/80 dark:text-green-300/80"
      : row.type === "del"
        ? "bg-red-500/15 text-red-700/80 dark:text-red-300/80"
        : "text-muted-foreground/60"
  const textColor =
    row.type === "add"
      ? "text-green-900 dark:text-green-100"
      : row.type === "del"
        ? "text-red-900 dark:text-red-100"
        : "text-foreground/90"
  const sign = row.type === "add" ? "+" : row.type === "del" ? "-" : ""

  return (
    <tr className={rowBg}>
      <td
        className={`w-[1%] min-w-[2.5rem] select-none whitespace-nowrap px-2 text-right align-top tabular-nums ${gutterBg}`}
      >
        {row.oldNo ?? ""}
      </td>
      <td
        className={`w-[1%] min-w-[2.5rem] select-none whitespace-nowrap border-r border-border/40 px-2 text-right align-top tabular-nums ${gutterBg}`}
      >
        {row.newNo ?? ""}
      </td>
      <td className={`whitespace-pre-wrap break-words py-0 pl-2 pr-3 align-top ${textColor}`}>
        <span
          className="mr-1 inline-block w-2 select-none text-center text-muted-foreground"
          aria-hidden
        >
          {sign}
        </span>
        {row.text || " "}
      </td>
    </tr>
  )
}
