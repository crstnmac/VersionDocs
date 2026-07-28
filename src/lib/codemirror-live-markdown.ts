import { syntaxTree, LanguageDescription, defaultHighlightStyle, syntaxHighlighting, type Language } from "@codemirror/language"
import { languages } from "@codemirror/language-data"
import { highlightTree } from "@lezer/highlight"
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view"
import { EditorState, EditorSelection, StateEffect, StateField, type Range } from "@codemirror/state"
import { Strikethrough, Table, TaskList } from "@lezer/markdown"
import { markdown } from "@codemirror/lang-markdown"
import type { SyntaxNode } from "@lezer/common"

let mermaidPromise: Promise<typeof import("mermaid")["default"]> | null = null
let mermaidId = 0

const languageCache = new Map<string, Language | null>()
const languageLoading = new Set<string>()
const languageLoadedEffect = StateEffect.define<string>()
const livePreviewViews = new Set<EditorView>()

function notifyLanguageLoaded(name: string) {
  for (const view of livePreviewViews) {
    view.dispatch({ effects: languageLoadedEffect.of(name) })
  }
}

function resolveLanguage(alias: string): Language | null {
  const key = alias.trim().toLowerCase()
  if (!key || key === "mermaid") return null
  if (languageCache.has(key)) return languageCache.get(key) ?? null

  const desc = LanguageDescription.matchLanguageName(languages, key, true)
  if (!desc) {
    languageCache.set(key, null)
    return null
  }

  // Support may already be present after a previous load of the same description.
  for (const [cachedKey, lang] of languageCache) {
    if (lang && desc.alias.includes(cachedKey)) {
      languageCache.set(key, lang)
      return lang
    }
  }

  if (!languageLoading.has(desc.name)) {
    languageLoading.add(desc.name)
    void desc.load().then((support) => {
      const language = support.language
      languageCache.set(key, language)
      for (const name of [desc.name, ...(desc.alias ?? [])]) {
        languageCache.set(name.toLowerCase(), language)
      }
      languageLoading.delete(desc.name)
      notifyLanguageLoaded(key)
    }).catch(() => {
      languageCache.set(key, null)
      languageLoading.delete(desc.name)
    })
  }
  return null
}

function preloadCommonLanguages() {
  for (const alias of [
    "javascript",
    "typescript",
    "tsx",
    "jsx",
    "python",
    "rust",
    "go",
    "json",
    "css",
    "html",
    "sql",
    "yaml",
    "shell",
    "bash",
    "java",
    "c",
    "cpp",
    "markdown",
    "toml",
  ]) {
    resolveLanguage(alias)
  }
}

preloadCommonLanguages()

function highlightCodeRanges(
  code: string,
  absoluteFrom: number,
  language: Language,
): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = []
  try {
    const tree = language.parser.parse(code)
    highlightTree(tree, defaultHighlightStyle, (from, to, style) => {
      if (from >= to || !style) return
      ranges.push(
        Decoration.mark({ class: style }).range(absoluteFrom + from, absoluteFrom + to),
      )
    })
  } catch {
    // Ignore parse failures; keep plain codeblock styling.
  }
  return ranges
}

function getMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then(({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        theme: "default",
        securityLevel: "strict",
      })
      return mermaid
    })
  }
  return mermaidPromise
}

async function renderMermaidInto(source: string, host: HTMLElement) {
  const renderHost = document.createElement("div")
  renderHost.style.position = "absolute"
  renderHost.style.left = "-99999px"
  renderHost.style.top = "0"
  renderHost.style.width = `${Math.max(host.clientWidth, 320)}px`
  document.body.appendChild(renderHost)
  try {
    const mermaid = await getMermaid()
    const id = `cm-mermaid-${++mermaidId}`
    const { svg } = await mermaid.render(id, source.trim(), renderHost)
    if (!host.isConnected) return
    host.innerHTML = svg
    host.classList.add("cm-md-mermaid-ready")
    // Lock painted height so CM's height map matches what you click.
    const height = Math.ceil(host.getBoundingClientRect().height)
    if (height > 0) host.style.height = `${height}px`
    EditorView.findFromDOM(host)?.requestMeasure()
  } catch (error: unknown) {
    if (!host.isConnected) return
    const message = error instanceof Error ? error.message : "Mermaid render failed"
    host.textContent = message
    host.classList.add("cm-md-mermaid-error")
    host.style.height = ""
    EditorView.findFromDOM(host)?.requestMeasure()
  } finally {
    renderHost.remove()
  }
}

class HorizontalRuleWidget extends WidgetType {
  toDOM() {
    // No vertical margins — they break posAtCoords after scroll for block widgets.
    const wrap = document.createElement("div")
    wrap.className = "cm-md-hr-wrap"
    const hr = document.createElement("hr")
    hr.className = "cm-md-hr"
    wrap.appendChild(hr)
    return wrap
  }
  ignoreEvent() {
    return true
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly alt: string,
    readonly src: string,
  ) {
    super()
  }
  eq(other: WidgetType) {
    return (
      other instanceof ImageWidget &&
      this.alt === other.alt &&
      this.src === other.src
    )
  }
  toDOM() {
    const wrap = document.createElement("span")
    wrap.className = "cm-md-image"
    wrap.title = this.src
    wrap.textContent = this.alt ? `Image: ${this.alt}` : `Image: ${this.src}`
    return wrap
  }
  ignoreEvent() {
    return true
  }
}

class MermaidWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
    readonly to: number,
  ) {
    super()
  }
  eq(other: WidgetType) {
    return (
      other instanceof MermaidWidget &&
      this.source === other.source &&
      this.from === other.from &&
      this.to === other.to
    )
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div")
    wrap.className = "cm-md-mermaid"
    wrap.title = "Click to edit diagram"
    wrap.textContent = "Rendering diagram…"
    wrap.addEventListener("mousedown", (event) => {
      event.preventDefault()
      const pos = Math.min(this.from + 1, Math.max(this.from, this.to - 1))
      view.dispatch({
        selection: EditorSelection.cursor(pos),
      })
      view.focus()
    })
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => {
        EditorView.findFromDOM(wrap)?.requestMeasure()
      })
      observer.observe(wrap)
      ;(wrap as HTMLElement & { _cmRo?: ResizeObserver })._cmRo = observer
    }
    void renderMermaidInto(this.source, wrap)
    return wrap
  }
  destroy(dom: HTMLElement) {
    const wrap = dom as HTMLElement & { _cmRo?: ResizeObserver }
    wrap._cmRo?.disconnect()
    delete wrap._cmRo
  }
  ignoreEvent() {
    return true
  }
  coordsAt(dom: HTMLElement, _pos: number, _side: number) {
    return dom.getBoundingClientRect()
  }
  get estimatedHeight() {
    return -1
  }
}

function parseMarkdownTable(
  state: EditorState,
  table: SyntaxNode,
): { headers: string[]; rows: string[][] } {
  const headers: string[] = []
  const rows: string[][] = []
  const header = table.getChild("TableHeader")
  if (header) {
    for (const cell of header.getChildren("TableCell")) {
      headers.push(state.sliceDoc(cell.from, cell.to).trim())
    }
  }
  for (const row of table.getChildren("TableRow")) {
    rows.push(
      row.getChildren("TableCell").map((cell) => state.sliceDoc(cell.from, cell.to).trim()),
    )
  }
  return { headers, rows }
}

class TableWidget extends WidgetType {
  constructor(
    readonly headers: string[],
    readonly rows: string[][],
    readonly from: number,
    readonly to: number,
  ) {
    super()
  }
  eq(other: WidgetType) {
    return (
      other instanceof TableWidget &&
      this.from === other.from &&
      this.to === other.to &&
      this.headers.length === other.headers.length &&
      this.rows.length === other.rows.length &&
      this.headers.every((h, i) => h === other.headers[i]) &&
      this.rows.every((row, i) => row.every((cell, j) => cell === other.rows[i][j]))
    )
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div")
    wrap.className = "cm-md-table-wrap"
    wrap.title = "Click to edit table"

    const table = document.createElement("table")
    table.className = "cm-md-table"

    if (this.headers.length) {
      const thead = document.createElement("thead")
      const tr = document.createElement("tr")
      for (const header of this.headers) {
        const th = document.createElement("th")
        th.textContent = header
        tr.appendChild(th)
      }
      thead.appendChild(tr)
      table.appendChild(thead)
    }

    const tbody = document.createElement("tbody")
    for (const row of this.rows) {
      const tr = document.createElement("tr")
      for (const cell of row) {
        const td = document.createElement("td")
        td.textContent = cell
        tr.appendChild(td)
      }
      tbody.appendChild(tr)
    }
    table.appendChild(tbody)
    wrap.appendChild(table)

    wrap.addEventListener("mousedown", (event) => {
      event.preventDefault()
      const pos = Math.min(this.from + 1, Math.max(this.from, this.to - 1))
      view.dispatch({
        selection: EditorSelection.cursor(pos),
      })
      view.focus()
    })
    return wrap
  }
  ignoreEvent() {
    return true
  }
  coordsAt(dom: HTMLElement, _pos: number, _side: number) {
    return dom.getBoundingClientRect()
  }
  get estimatedHeight() {
    return 28 + this.rows.length * 28 + (this.headers.length ? 32 : 0)
  }
}

function activeLineRange(state: EditorState): { from: number; to: number } {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  return { from: line.from, to: line.to }
}

function lineOverlaps(
  nodeFrom: number,
  nodeTo: number,
  lineFrom: number,
  lineTo: number,
) {
  return nodeFrom < lineTo && nodeTo > lineFrom
}

/** Block replace ranges must end at the start of the following line (include the newline). */
function wholeLinesRange(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number } {
  const startLine = state.doc.lineAt(from)
  const endLine = state.doc.lineAt(Math.max(from, to > from ? to - 1 : to))
  const end =
    endLine.number < state.doc.lines
      ? state.doc.line(endLine.number + 1).from
      : state.doc.length
  return { from: startLine.from, to: end }
}

function hideMarks(node: SyntaxNode, types: string[]): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = []
  for (const type of types) {
    for (const mark of node.getChildren(type)) {
      if (mark.from < mark.to) {
        ranges.push(Decoration.replace({}).range(mark.from, mark.to))
      }
    }
  }
  return ranges
}

function buildDecorations(state: EditorState): DecorationSet {
  const active = activeLineRange(state)
  const ranges: Range<Decoration>[] = []

  syntaxTree(state).iterate({
    enter(node) {
      const onActiveLine = lineOverlaps(node.from, node.to, active.from, active.to)
      const name = node.name
      const syntax = node.node

      if (name.startsWith("ATXHeading")) {
        const level = Number(name.replace("ATXHeading", "")) || 1
        // Line decorations keep font-size on `.cm-line` so active-line
        // highlight / click mapping stay aligned (inline marks do not).
        const line = state.doc.lineAt(node.from)
        ranges.push(
          Decoration.line({
            class: `cm-md-heading cm-md-h${level}`,
          }).range(line.from),
        )
        if (!onActiveLine) {
          for (const mark of syntax.getChildren("HeaderMark")) {
            let end = mark.to
            if (end < node.to && state.sliceDoc(end, end + 1) === " ") {
              end += 1
            }
            if (mark.from < end) {
              ranges.push(Decoration.replace({}).range(mark.from, end))
            }
          }
        }
        return false
      }

      if (name === "StrongEmphasis" || name === "Emphasis" || name === "Strikethrough") {
        const cls =
          name === "StrongEmphasis"
            ? "cm-md-bold"
            : name === "Emphasis"
              ? "cm-md-italic"
              : "cm-md-strike"
        const markType = name === "Strikethrough" ? "StrikethroughMark" : "EmphasisMark"
        const marks = syntax.getChildren(markType)
        if (marks.length >= 2) {
          const contentFrom = marks[0].to
          const contentTo = marks[marks.length - 1].from
          if (contentFrom < contentTo) {
            ranges.push(Decoration.mark({ class: cls }).range(contentFrom, contentTo))
          }
          if (!onActiveLine) {
            ranges.push(...hideMarks(syntax, [markType]))
          }
        } else {
          ranges.push(Decoration.mark({ class: cls }).range(node.from, node.to))
          if (!onActiveLine) {
            ranges.push(...hideMarks(syntax, [markType]))
          }
        }
        return false
      }

      if (name === "InlineCode") {
        const marks = syntax.getChildren("CodeMark")
        if (marks.length >= 2) {
          const contentFrom = marks[0].to
          const contentTo = marks[marks.length - 1].from
          if (contentFrom < contentTo) {
            ranges.push(
              Decoration.mark({ class: "cm-md-code" }).range(contentFrom, contentTo),
            )
          }
          if (!onActiveLine) {
            ranges.push(...hideMarks(syntax, ["CodeMark"]))
          }
        }
        return false
      }

      if (name === "Blockquote") {
        ranges.push(Decoration.mark({ class: "cm-md-quote" }).range(node.from, node.to))
        if (!onActiveLine) {
          syntax.cursor().iterate((child) => {
            if (child.name === "QuoteMark" && child.from < child.to) {
              ranges.push(Decoration.replace({}).range(child.from, child.to))
            }
          })
        }
        return
      }

      if (name === "Link") {
        const marks = syntax.getChildren("LinkMark")
        if (!onActiveLine && marks.length >= 2) {
          ranges.push(Decoration.replace({}).range(marks[0].from, marks[0].to))
          const closeLabel = marks[1]
          if (closeLabel) {
            ranges.push(Decoration.replace({}).range(closeLabel.from, node.to))
          }
          if (marks[0].to < (closeLabel?.from ?? node.to)) {
            ranges.push(
              Decoration.mark({ class: "cm-md-link" }).range(
                marks[0].to,
                closeLabel?.from ?? node.to,
              ),
            )
          }
        } else {
          ranges.push(Decoration.mark({ class: "cm-md-link" }).range(node.from, node.to))
        }
        return false
      }

      if (name === "Image") {
        if (!onActiveLine) {
          const urlNode = syntax.getChild("URL")
          const raw = state.sliceDoc(node.from, node.to)
          const alt = raw.match(/^!\[([^\]]*)\]/)?.[1] ?? ""
          const src = urlNode ? state.sliceDoc(urlNode.from, urlNode.to) : ""
          ranges.push(
            Decoration.replace({
              widget: new ImageWidget(alt, src),
            }).range(node.from, node.to),
          )
        }
        return false
      }

      if (name === "HorizontalRule") {
        if (!onActiveLine) {
          const { from, to } = wholeLinesRange(state, node.from, node.to)
          ranges.push(
            Decoration.replace({
              widget: new HorizontalRuleWidget(),
              block: true,
            }).range(from, to),
          )
        }
        return false
      }

      if (name === "Table") {
        if (!onActiveLine) {
          const { headers, rows } = parseMarkdownTable(state, syntax)
          if (headers.length || rows.length) {
            const { from, to } = wholeLinesRange(state, node.from, node.to)
            ranges.push(
              Decoration.replace({
                widget: new TableWidget(headers, rows, from, to),
                block: true,
              }).range(from, to),
            )
          }
        }
        return false
      }

      if (name === "FencedCode") {
        const infoNode = syntax.getChild("CodeInfo")
        const lang = infoNode
          ? state.sliceDoc(infoNode.from, infoNode.to).trim().toLowerCase()
          : ""
        const codeNode = syntax.getChild("CodeText")
        const source = codeNode ? state.sliceDoc(codeNode.from, codeNode.to) : ""

        if (lang === "mermaid" && !onActiveLine && source.trim()) {
          const { from, to } = wholeLinesRange(state, node.from, node.to)
          ranges.push(
            Decoration.replace({
              widget: new MermaidWidget(source, from, to),
              block: true,
            }).range(from, to),
          )
          return false
        }

        const blockLines = wholeLinesRange(state, node.from, node.to)
        for (
          let pos = blockLines.from;
          pos < blockLines.to;
        ) {
          const line = state.doc.lineAt(pos)
          ranges.push(
            Decoration.line({ class: "cm-md-codeblock-line" }).range(line.from),
          )
          pos = line.to + 1
          if (line.to >= state.doc.length) break
        }

        ranges.push(
          Decoration.mark({ class: "cm-md-codeblock" }).range(node.from, node.to),
        )

        if (codeNode && lang) {
          const language = resolveLanguage(lang)
          if (language) {
            ranges.push(
              ...highlightCodeRanges(
                state.sliceDoc(codeNode.from, codeNode.to),
                codeNode.from,
                language,
              ),
            )
          }
        }

        if (!onActiveLine) {
          for (const mark of syntax.getChildren("CodeMark")) {
            const line = state.doc.lineAt(mark.from)
            if (
              mark.from === line.from ||
              state.sliceDoc(line.from, mark.from).trim() === ""
            ) {
              ranges.push(Decoration.replace({}).range(mark.from, mark.to))
            }
          }
          if (infoNode && infoNode.from < infoNode.to) {
            ranges.push(Decoration.replace({}).range(infoNode.from, infoNode.to))
          }
        } else if (infoNode && infoNode.from < infoNode.to) {
          ranges.push(
            Decoration.mark({ class: "cm-md-codeinfo" }).range(infoNode.from, infoNode.to),
          )
        }
        return false
      }

      if (name === "ListMark" && !onActiveLine) {
        ranges.push(Decoration.mark({ class: "cm-md-listmark" }).range(node.from, node.to))
      }
    },
  })

  return Decoration.set(ranges, true)
}

// Block widgets (mermaid, HR, tables) must come from a StateField — ViewPlugin forbids them.
const liveMarkdownField = StateField.define<DecorationSet>({
  create(state) {
    return buildDecorations(state)
  },
  update(decorations, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      tr.effects.some((effect) => effect.is(languageLoadedEffect))
    ) {
      return buildDecorations(tr.state)
    }
    return decorations
  },
  provide: (field) => EditorView.decorations.from(field),
})

export function markdownLanguageSupport() {
  return markdown({
    extensions: [Strikethrough, Table, TaskList],
  })
}

export const liveMarkdownPreview = [
  liveMarkdownField,
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  ViewPlugin.fromClass(
    class {
      private readonly view: EditorView
      constructor(view: EditorView) {
        this.view = view
        livePreviewViews.add(view)
      }
      destroy() {
        livePreviewViews.delete(this.view)
      }
    },
  ),
  EditorView.baseTheme({
    ".cm-md-bold": { fontWeight: "700" },
    ".cm-md-italic": { fontStyle: "italic" },
    ".cm-md-strike": { textDecoration: "line-through" },
    ".cm-md-code": {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      backgroundColor: "color-mix(in oklch, var(--muted) 80%, transparent)",
      borderRadius: "4px",
      padding: "0 3px",
      fontSize: "0.92em",
    },
    ".cm-md-codeblock": {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    },
    ".cm-line.cm-md-codeblock-line": {
      backgroundColor: "color-mix(in oklch, var(--muted) 45%, transparent)",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: "0.92em",
      lineHeight: "1.55",
    },
    ".cm-md-codeinfo": {
      color: "var(--muted-foreground)",
      fontSize: "0.85em",
      fontWeight: "600",
    },
    ".cm-md-quote": {
      color: "var(--muted-foreground)",
      borderLeft: "3px solid var(--border)",
      paddingLeft: "8px",
    },
    ".cm-md-link": { color: "var(--primary)", textDecoration: "underline" },
    ".cm-md-listmark": { color: "var(--muted-foreground)", fontWeight: "600" },
    ".cm-line.cm-md-heading": {
      fontWeight: "700",
      fontFamily: "var(--font-sans), system-ui, sans-serif",
    },
    ".cm-line.cm-md-h1": { fontSize: "1.6em", lineHeight: "1.35" },
    ".cm-line.cm-md-h2": { fontSize: "1.35em", lineHeight: "1.4" },
    ".cm-line.cm-md-h3": { fontSize: "1.2em", lineHeight: "1.45" },
    ".cm-line.cm-md-h4": { fontSize: "1.1em", lineHeight: "1.5" },
    ".cm-line.cm-md-h5": { fontSize: "1.05em" },
    ".cm-line.cm-md-h6": { fontSize: "1em", color: "var(--muted-foreground)" },
    ".cm-md-hr-wrap": {
      boxSizing: "border-box",
      padding: "12px 0",
    },
    ".cm-md-hr": {
      border: "none",
      borderTop: "1px solid var(--border)",
      margin: "0",
      display: "block",
      width: "100%",
    },
    ".cm-md-image": {
      display: "inline-block",
      padding: "2px 8px",
      borderRadius: "6px",
      background: "var(--muted)",
      color: "var(--muted-foreground)",
      fontSize: "12px",
      fontFamily: "var(--font-sans), system-ui, sans-serif",
    },
    ".cm-md-mermaid": {
      display: "block",
      boxSizing: "border-box",
      margin: "0",
      padding: "16px 12px",
      borderRadius: "8px",
      border: "1px solid var(--border)",
      background: "var(--background)",
      textAlign: "center",
      overflow: "hidden",
      fontFamily: "var(--font-sans), system-ui, sans-serif",
      fontSize: "12px",
      color: "var(--muted-foreground)",
    },
    ".cm-md-mermaid.cm-md-mermaid-ready": {
      color: "inherit",
    },
    ".cm-md-mermaid.cm-md-mermaid-error": {
      color: "var(--destructive)",
      textAlign: "left",
      whiteSpace: "pre-wrap",
    },
    ".cm-md-mermaid svg": {
      maxWidth: "100%",
      height: "auto",
    },
    ".cm-md-table-wrap": {
      display: "block",
      boxSizing: "border-box",
      margin: "0",
      padding: "8px 0",
      overflow: "auto",
      fontFamily: "var(--font-sans), system-ui, sans-serif",
    },
    ".cm-md-table": {
      width: "100%",
      borderCollapse: "collapse",
      fontSize: "0.92em",
      lineHeight: "1.45",
    },
    ".cm-md-table th, .cm-md-table td": {
      border: "1px solid var(--border)",
      padding: "6px 10px",
      textAlign: "left",
      verticalAlign: "top",
    },
    ".cm-md-table th": {
      background: "color-mix(in oklch, var(--muted) 70%, transparent)",
      fontWeight: "600",
    },
    ".cm-md-table tr:nth-child(even) td": {
      background: "color-mix(in oklch, var(--muted) 35%, transparent)",
    },
  }),
]
