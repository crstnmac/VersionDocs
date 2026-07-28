import { describe, expect, it } from "vitest"
import { extractToc, parseMarkdownBlocks } from "@/lib/markdown-blocks"

describe("parseMarkdownBlocks", () => {
  it("tracks heading paths for paragraphs", () => {
    const blocks = parseMarkdownBlocks("# Title\n\nHello\n\n## Section\n\nWorld")
    expect(blocks[0]?.kind).toBe("heading")
    expect(blocks[1]?.headingPath).toEqual(["Title"])
    expect(blocks[1]?.text).toContain("Hello")
    expect(blocks[3]?.headingPath).toEqual(["Title", "Section"])
  })
})

describe("extractToc", () => {
  it("returns heading outline entries", () => {
    const toc = extractToc("# A\n\n## B\n\ntext")
    expect(toc.map((e) => e.text)).toEqual(["A", "B"])
    expect(toc[1]?.level).toBe(2)
  })
})
