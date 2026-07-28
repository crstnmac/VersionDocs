import {
  Bold,
  Code,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Quote,
  Strikethrough,
  Table,
  Workflow,
} from "lucide-react"
import type { EditorView } from "@codemirror/view"
import { Button } from "@/components/ui/button"
import { type FormatAction, runFormatAction } from "@/lib/markdown-editing"
import { cn } from "@/lib/utils"

interface Tool {
  action: FormatAction
  label: string
  shortcut?: string
  icon: typeof Bold
}

const tools: Array<Tool | "sep"> = [
  { action: "bold", label: "Bold", shortcut: "⌘B", icon: Bold },
  { action: "italic", label: "Italic", shortcut: "⌘I", icon: Italic },
  { action: "strike", label: "Strikethrough", shortcut: "⌘⇧X", icon: Strikethrough },
  { action: "inlineCode", label: "Inline code", shortcut: "⌘E", icon: Code },
  "sep",
  { action: "heading1", label: "Heading 1", shortcut: "⌘⌥1", icon: Heading1 },
  { action: "heading2", label: "Heading 2", shortcut: "⌘⌥2", icon: Heading2 },
  { action: "heading3", label: "Heading 3", shortcut: "⌘⌥3", icon: Heading3 },
  "sep",
  { action: "bulletList", label: "Bullet list", shortcut: "⌘⇧8", icon: List },
  { action: "orderedList", label: "Numbered list", shortcut: "⌘⇧7", icon: ListOrdered },
  { action: "taskList", label: "Task list", icon: ListTodo },
  { action: "quote", label: "Quote", shortcut: "⌘⇧9", icon: Quote },
  "sep",
  { action: "link", label: "Link", shortcut: "⌘K", icon: Link },
  { action: "image", label: "Image URL", icon: Image },
  { action: "codeBlock", label: "Code block", icon: Code2 },
  { action: "table", label: "Table", icon: Table },
  { action: "divider", label: "Divider", icon: Minus },
  { action: "mermaid", label: "Mermaid diagram", icon: Workflow },
]

interface Props {
  view: EditorView | null
  className?: string
}

export function EditorToolbar({ view, className }: Props) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-0.5 border-b border-border/60 bg-background/80 px-2 py-1",
        className,
      )}
      role="toolbar"
      aria-label="Markdown formatting"
    >
      {tools.map((tool, index) => {
        if (tool === "sep") {
          return (
            <div
              key={`sep-${index}`}
              className="mx-1 h-4 w-px bg-border/70"
              aria-hidden
            />
          )
        }

        const Icon = tool.icon
        return (
          <Button
            key={tool.action}
            type="button"
            variant="ghost"
            size="icon-xs"
            className="rounded-md text-muted-foreground hover:text-foreground"
            disabled={!view}
            title={tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label}
            aria-label={tool.label}
            onMouseDown={(event) => {
              // Keep editor focus so selection isn't lost.
              event.preventDefault()
            }}
            onClick={() => {
              if (!view) return
              runFormatAction(view, tool.action)
              view.focus()
            }}
          >
            <Icon />
          </Button>
        )
      })}
      <span className="ml-auto hidden px-1 text-[11px] text-muted-foreground sm:inline">
        Type <kbd className="rounded border border-border/70 px-1">/</kbd> for commands
      </span>
    </div>
  )
}
