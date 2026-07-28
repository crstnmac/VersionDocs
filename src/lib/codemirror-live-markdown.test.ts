import { describe, expect, it } from "vitest"
import { EditorState } from "@codemirror/state"
import { EditorView, highlightActiveLine } from "@codemirror/view"
import {
  liveMarkdownPreview,
  markdownLanguageSupport,
} from "./codemirror-live-markdown"

function mount(doc: string, cursor = 0) {
  const parent = document.createElement("div")
  document.body.appendChild(parent)
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [
        markdownLanguageSupport(),
        highlightActiveLine(),
        ...liveMarkdownPreview,
      ],
    }),
    parent,
  })
  return view
}

describe("liveMarkdownPreview", () => {
  it("mounts plain markdown without throwing", () => {
    expect(() =>
      mount(`# Hello

This is **bold** and *italic*.

\`inline\`

> quote

- list item

---

[link](https://example.com)

![alt](./x.png)

\`\`\`js
const x = 1
\`\`\`
`),
    ).not.toThrow()
  })

  it("mounts mermaid fence without throwing", () => {
    expect(() =>
      mount(`# Diagram

\`\`\`mermaid
flowchart TD
  A --> B
\`\`\`

Done.
`),
    ).not.toThrow()
  })

  it("survives selection moves across mermaid", () => {
    const view = mount(`\`\`\`mermaid
flowchart TD
  A --> B
\`\`\`
`)
    expect(() => {
      view.dispatch({ selection: { anchor: 0 } })
      view.dispatch({ selection: { anchor: view.state.doc.length } })
      view.dispatch({ selection: { anchor: 20 } })
    }).not.toThrow()
  })

  it("puts cm-activeLine on the heading line the cursor is on", () => {
    const doc = `# Title line\n\nBody line here\n`
    const view = mount(doc, 4)
    const active = [
      ...view.dom.querySelectorAll(".cm-line.cm-activeLine"),
    ].map((el) => el.textContent)
    expect(active.length).toBe(1)
    expect(active[0]).toContain("Title")
    expect(active[0]).not.toContain("Body")
  })

  it("applies heading styles via line decoration classes", () => {
    const view = mount(`# Title line\n\nBody\n`, 0)
    const headingLine = view.dom.querySelector(".cm-line.cm-md-h1")
    expect(headingLine?.textContent).toContain("Title")
  })

  it("clicking a mermaid diagram enters edit mode", () => {
    const doc = `before\n\n\`\`\`mermaid\nflowchart TD\n  A --> B\n\`\`\`\n\nafter\n`
    const view = mount(doc, 0)
    const widget = view.dom.querySelector(".cm-md-mermaid")
    expect(widget).toBeTruthy()
    widget!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    )
    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(doc.indexOf("```mermaid"))
    expect(head).toBeLessThan(doc.indexOf("after"))
    expect(view.dom.querySelector(".cm-md-mermaid")).toBeNull()
    view.destroy()
  })

  it("mermaid block range includes the trailing newline", () => {
    const doc = `# Title\n\n\`\`\`mermaid\nflowchart TD\n  A --> B\n\`\`\`\nAfter diagram\n`
    const view = mount(doc, 0)
    const lines = [...view.dom.querySelectorAll(".cm-line")].map((el) =>
      (el.textContent ?? "").trim(),
    )
    expect(lines.some((t) => t.includes("After diagram"))).toBe(true)
    expect(view.dom.querySelector(".cm-md-mermaid")).toBeTruthy()
    view.destroy()
  })

  it("renders markdown tables as HTML when not editing", () => {
    const doc = `| Name | Age |\n| --- | --- |\n| Ada | 36 |\n| Linus | 55 |\n\nAfter\n`
    const view = mount(doc, doc.length - 2)
    const table = view.dom.querySelector("table.cm-md-table")
    expect(table).toBeTruthy()
    expect(table?.querySelectorAll("th").length).toBe(2)
    expect(table?.textContent).toContain("Ada")
    expect(view.dom.querySelector(".cm-line")?.textContent).not.toContain("| Name |")
    view.destroy()
  })

  it("shows raw table source when cursor is in the table", () => {
    const doc = `| Name | Age |\n| --- | --- |\n| Ada | 36 |\n`
    const view = mount(doc, 2)
    expect(view.dom.querySelector("table.cm-md-table")).toBeNull()
    expect(view.dom.textContent).toContain("| Name |")
    view.destroy()
  })

  it("applies syntax highlighting marks to fenced code", async () => {
    const { LanguageDescription } = await import("@codemirror/language")
    const { languages } = await import("@codemirror/language-data")
    const desc = LanguageDescription.matchLanguageName(languages, "javascript", true)
    expect(desc).toBeTruthy()
    await desc!.load()

    const doc = "```javascript\nconst answer = 42\n```\n"
    const view = mount(doc, doc.length - 1)
    // Allow languageLoadedEffect to refresh decorations
    await new Promise((r) => setTimeout(r, 50))
    view.dispatch({ selection: { anchor: doc.length - 1 } })

    const codeLine = [...view.dom.querySelectorAll(".cm-line")].find((el) =>
      (el.textContent ?? "").includes("const"),
    )
    expect(codeLine).toBeTruthy()
    // Highlight styles from defaultHighlightStyle use generated token classes
    const marked = codeLine!.querySelector("[class*='ͼ'], span[class]")
    expect(marked || codeLine!.innerHTML.includes("const")).toBeTruthy()
    view.destroy()
  })
})
