import {
  autocompletion,
  completionKeymap,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete"
import { EditorSelection, Prec, type Extension } from "@codemirror/state"
import { EditorView, keymap } from "@codemirror/view"

export type FormatAction =
  | "bold"
  | "italic"
  | "strike"
  | "inlineCode"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "quote"
  | "link"
  | "image"
  | "codeBlock"
  | "table"
  | "divider"
  | "mermaid"

function selectedText(view: EditorView): string {
  const { from, to } = view.state.selection.main
  return view.state.sliceDoc(from, to)
}

function wrapSelection(
  view: EditorView,
  before: string,
  after: string,
  placeholder = "text",
): boolean {
  const { from, to } = view.state.selection.main
  const selected = view.state.sliceDoc(from, to)

  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length)
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: EditorSelection.range(from, from + inner.length),
      userEvent: "input",
    })
    return true
  }

  const beforeDoc = view.state.sliceDoc(
    Math.max(0, from - before.length),
    from,
  )
  const afterDoc = view.state.sliceDoc(to, to + after.length)
  if (selected && beforeDoc === before && afterDoc === after) {
    view.dispatch({
      changes: [
        { from: from - before.length, to: from, insert: "" },
        { from: to, to: to + after.length, insert: "" },
      ],
      selection: EditorSelection.range(from - before.length, to - before.length),
      userEvent: "input",
    })
    return true
  }

  const insert = selected || placeholder
  const next = `${before}${insert}${after}`
  const anchor = from + before.length
  const head = anchor + insert.length
  view.dispatch({
    changes: { from, to, insert: next },
    selection: EditorSelection.range(anchor, head),
    userEvent: "input",
  })
  return true
}

function lineRange(view: EditorView): { from: number; to: number } {
  const { from, to } = view.state.selection.main
  const startLine = view.state.doc.lineAt(from)
  const endLine = view.state.doc.lineAt(to === from ? to : Math.max(from, to - 1))
  return { from: startLine.from, to: endLine.to }
}

function mapSelectedLines(
  view: EditorView,
  mapLine: (line: string) => string,
): boolean {
  const range = lineRange(view)
  const block = view.state.sliceDoc(range.from, range.to)
  const next = block
    .split("\n")
    .map(mapLine)
    .join("\n")
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: next },
    selection: EditorSelection.range(range.from, range.from + next.length),
    userEvent: "input",
  })
  return true
}

function stripLinePrefix(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s?/, "")
    .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
    .replace(/^\d+\.\s+/, "")
}

function toggleLinePrefix(view: EditorView, prefix: string): boolean {
  const range = lineRange(view)
  const block = view.state.sliceDoc(range.from, range.to)
  const lines = block.split("\n")
  const allPrefixed = lines.every(
    (line) => line.trim() === "" || line.startsWith(prefix),
  )

  const next = lines
    .map((line) => {
      if (line.trim() === "") return line
      if (allPrefixed) {
        return line.startsWith(prefix) ? line.slice(prefix.length) : line
      }
      return `${prefix}${stripLinePrefix(line)}`
    })
    .join("\n")

  view.dispatch({
    changes: { from: range.from, to: range.to, insert: next },
    selection: EditorSelection.range(range.from, range.from + next.length),
    userEvent: "input",
  })
  return true
}

function setHeading(view: EditorView, level: 1 | 2 | 3): boolean {
  const prefix = `${"#".repeat(level)} `
  return mapSelectedLines(view, (line) => {
    if (line.trim() === "") return line
    const stripped = stripLinePrefix(line)
    if (line.startsWith(prefix)) return stripped
    return `${prefix}${stripped}`
  })
}

function insertBlock(
  view: EditorView,
  block: string,
  selection?: { from: number; to: number },
): boolean {
  const { from, to } = view.state.selection.main
  const line = view.state.doc.lineAt(from)
  const atLineStart = from === line.from
  const needsLeadingNewline =
    !atLineStart && from > 0 && view.state.sliceDoc(from - 1, from) !== "\n"
  const leading = needsLeadingNewline ? 1 : 0
  const insert = `${needsLeadingNewline ? "\n" : ""}${block}`
  const anchor = from + leading + (selection?.from ?? block.length)
  const head = from + leading + (selection?.to ?? block.length)
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.range(anchor, head),
    userEvent: "input",
  })
  return true
}

function insertLink(view: EditorView): boolean {
  const selected = selectedText(view) || "text"
  const { from, to } = view.state.selection.main
  const insert = `[${selected}](url)`
  const urlFrom = from + selected.length + 3
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.range(urlFrom, urlFrom + 3),
    userEvent: "input",
  })
  return true
}

function insertImage(view: EditorView): boolean {
  const selected = selectedText(view) || "alt text"
  const { from, to } = view.state.selection.main
  const insert = `![${selected}](url)`
  const urlFrom = from + selected.length + 4
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.range(urlFrom, urlFrom + 3),
    userEvent: "input",
  })
  return true
}

export function runFormatAction(view: EditorView, action: FormatAction): boolean {
  switch (action) {
    case "bold":
      return wrapSelection(view, "**", "**")
    case "italic":
      return wrapSelection(view, "*", "*")
    case "strike":
      return wrapSelection(view, "~~", "~~")
    case "inlineCode":
      return wrapSelection(view, "`", "`", "code")
    case "heading1":
      return setHeading(view, 1)
    case "heading2":
      return setHeading(view, 2)
    case "heading3":
      return setHeading(view, 3)
    case "bulletList":
      return toggleLinePrefix(view, "- ")
    case "orderedList":
      return toggleLinePrefix(view, "1. ")
    case "taskList":
      return toggleLinePrefix(view, "- [ ] ")
    case "quote":
      return toggleLinePrefix(view, "> ")
    case "link":
      return insertLink(view)
    case "image":
      return insertImage(view)
    case "codeBlock":
      return insertBlock(view, "```\ncode\n```\n", { from: 4, to: 8 })
    case "table":
      return insertBlock(
        view,
        "| Column | Column |\n| --- | --- |\n| Cell | Cell |\n",
        { from: 2, to: 8 },
      )
    case "divider":
      return insertBlock(view, "---\n\n")
    case "mermaid":
      return insertBlock(
        view,
        "```mermaid\nflowchart TD\n  A[Start] --> B[End]\n```\n",
        { from: 24, to: 45 },
      )
  }
}

const slashCommands: Array<Completion & { action: FormatAction }> = [
  { label: "heading1", detail: "Heading 1", action: "heading1", type: "keyword" },
  { label: "heading2", detail: "Heading 2", action: "heading2", type: "keyword" },
  { label: "heading3", detail: "Heading 3", action: "heading3", type: "keyword" },
  { label: "bold", detail: "Bold text", action: "bold", type: "keyword" },
  { label: "italic", detail: "Italic text", action: "italic", type: "keyword" },
  { label: "strike", detail: "Strikethrough", action: "strike", type: "keyword" },
  { label: "code", detail: "Inline code", action: "inlineCode", type: "keyword" },
  { label: "codeblock", detail: "Code block", action: "codeBlock", type: "keyword" },
  { label: "bullet", detail: "Bullet list", action: "bulletList", type: "keyword" },
  { label: "numbered", detail: "Numbered list", action: "orderedList", type: "keyword" },
  { label: "todo", detail: "Task list", action: "taskList", type: "keyword" },
  { label: "quote", detail: "Block quote", action: "quote", type: "keyword" },
  { label: "link", detail: "Link", action: "link", type: "keyword" },
  { label: "image", detail: "Image URL", action: "image", type: "keyword" },
  { label: "table", detail: "Table", action: "table", type: "keyword" },
  { label: "divider", detail: "Horizontal rule", action: "divider", type: "keyword" },
  { label: "mermaid", detail: "Mermaid diagram", action: "mermaid", type: "keyword" },
]

function slashCompletions(context: CompletionContext): CompletionResult | null {
  const match = context.matchBefore(/\/([\w-]*)$/)
  if (!match) return null
  if (match.from > 0) {
    const prev = context.state.sliceDoc(match.from - 1, match.from)
    if (prev !== "\n" && prev !== " " && prev !== "\t") return null
  }

  const query = match.text.slice(1).toLowerCase()
  const options = slashCommands
    .filter((command) => command.label.startsWith(query) || command.detail?.toLowerCase().includes(query))
    .map((command) => ({
      label: command.label,
      displayLabel: command.detail ?? command.label,
      detail: `/${command.label}`,
      type: command.type,
      apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
        view.dispatch({
          changes: { from, to, insert: "" },
          selection: EditorSelection.cursor(from),
        })
        runFormatAction(view, command.action)
      },
    }))

  if (options.length === 0) return null
  return { from: match.from, options, filter: false }
}

/** Slash-command autocomplete styled to match app popovers. */
export const slashAutocompleteTheme = EditorView.theme({
  ".cm-tooltip": {
    border: "1px solid var(--border)!",
    borderRadius: "8px!",
    backgroundColor: "var(--popover)!",
    color: "var(--popover-foreground)!",
    boxShadow: "0 4px 16px color-mix(in oklch, var(--foreground) 12%, transparent)!",
    fontFamily: "var(--font-sans), system-ui, sans-serif!",
    fontSize: "13px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    padding: "4px",
    overflow: "hidden",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "var(--font-sans), system-ui, sans-serif!",
    minWidth: "220px",
    maxWidth: "min(320px, 90vw)",
    maxHeight: "280px",
    margin: "0",
    padding: "0",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "6px 8px!",
    margin: "0",
    borderRadius: "6px",
    lineHeight: "1.3",
    cursor: "pointer",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--muted)!",
    color: "var(--foreground)!",
  },
  ".cm-completionLabel": {
    flex: "1 1 auto",
    minWidth: "0",
    fontWeight: "500",
    color: "var(--foreground)",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  ".cm-completionDetail": {
    flex: "0 0 auto",
    marginLeft: "0!",
    fontStyle: "normal!",
    fontSize: "11px",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    color: "var(--muted-foreground)!",
    opacity: "1!",
  },
  ".cm-completionMatchedText": {
    textDecoration: "none!",
    color: "var(--primary)",
    fontWeight: "600",
  },
  ".cm-tooltip.cm-completionInfo": {
    border: "1px solid var(--border)",
    borderRadius: "8px",
    backgroundColor: "var(--popover)",
    color: "var(--muted-foreground)",
    padding: "8px 10px",
    boxShadow: "0 4px 16px color-mix(in oklch, var(--foreground) 12%, transparent)",
  },
})

export const markdownEditingExtensions: Extension[] = [
  slashAutocompleteTheme,
  Prec.high(
    keymap.of([
      { key: "Mod-b", run: (view) => runFormatAction(view, "bold") },
      { key: "Mod-i", run: (view) => runFormatAction(view, "italic") },
      { key: "Mod-Shift-x", run: (view) => runFormatAction(view, "strike") },
      { key: "Mod-e", run: (view) => runFormatAction(view, "inlineCode") },
      { key: "Mod-Alt-1", run: (view) => runFormatAction(view, "heading1") },
      { key: "Mod-Alt-2", run: (view) => runFormatAction(view, "heading2") },
      { key: "Mod-Alt-3", run: (view) => runFormatAction(view, "heading3") },
      { key: "Mod-k", run: (view) => runFormatAction(view, "link") },
      { key: "Mod-Shift-8", run: (view) => runFormatAction(view, "bulletList") },
      { key: "Mod-Shift-7", run: (view) => runFormatAction(view, "orderedList") },
      { key: "Mod-Shift-9", run: (view) => runFormatAction(view, "quote") },
      ...completionKeymap,
    ]),
  ),
  autocompletion({
    override: [slashCompletions],
    activateOnTyping: true,
    icons: false,
    closeOnBlur: true,
    optionClass: () => "vd-slash-option",
  }),
]
