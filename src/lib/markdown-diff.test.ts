import { describe, expect, it } from "vitest"

import { buildRenderedDiffSegments, projectMarkdownDiff } from "@/lib/markdown-diff"

describe("projectMarkdownDiff", () => {
  it("builds before and after Markdown from unified hunks", () => {
    const diff = [
      "diff --git a/docs/guide.md b/docs/guide.md",
      "--- a/docs/guide.md",
      "+++ b/docs/guide.md",
      "@@ -1,2 +1,2 @@",
      " # Guide",
      "-Old paragraph",
      "+New paragraph",
    ].join("\n")

    expect(projectMarkdownDiff(diff)).toEqual({
      before: "## docs/guide.md\n\n# Guide\nOld paragraph",
      after: "## docs/guide.md\n\n# Guide\nNew paragraph",
    })
  })
})

describe("buildRenderedDiffSegments", () => {
  it("marks changed paragraphs as add/del", () => {
    const segments = buildRenderedDiffSegments(
      "## docs/guide.md\n\n# Guide\n\nOld paragraph",
      "## docs/guide.md\n\n# Guide\n\nNew paragraph",
    )
    expect(segments.before.some((s) => s.kind === "del" && s.text.includes("Old"))).toBe(true)
    expect(segments.after.some((s) => s.kind === "add" && s.text.includes("New"))).toBe(true)
    expect(segments.before.some((s) => s.kind === "equal")).toBe(true)
  })
})
