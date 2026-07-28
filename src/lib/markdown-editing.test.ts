import { describe, expect, it } from "vitest"
import { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { runFormatAction } from "@/lib/markdown-editing"

function createView(doc: string, from: number, to = from) {
  const parent = document.createElement("div")
  document.body.appendChild(parent)
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: from, head: to },
    }),
    parent,
  })
  return view
}

describe("runFormatAction", () => {
  it("wraps selection in bold markers", () => {
    const view = createView("hello world", 0, 5)
    runFormatAction(view, "bold")
    expect(view.state.doc.toString()).toBe("**hello** world")
    view.destroy()
  })

  it("toggles bold markers off when already wrapped", () => {
    const view = createView("**hello** world", 0, 9)
    runFormatAction(view, "bold")
    expect(view.state.doc.toString()).toBe("hello world")
    view.destroy()
  })

  it("prefixes lines as a bullet list", () => {
    const view = createView("one\ntwo", 0, 7)
    runFormatAction(view, "bulletList")
    expect(view.state.doc.toString()).toBe("- one\n- two")
    view.destroy()
  })

  it("sets a heading level", () => {
    const view = createView("Title", 0, 5)
    runFormatAction(view, "heading2")
    expect(view.state.doc.toString()).toBe("## Title")
    view.destroy()
  })

  it("inserts a link around the selection", () => {
    const view = createView("docs", 0, 4)
    runFormatAction(view, "link")
    expect(view.state.doc.toString()).toBe("[docs](url)")
    view.destroy()
  })
})
