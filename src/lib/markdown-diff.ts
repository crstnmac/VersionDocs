export interface MarkdownDiffProjection {
  before: string
  after: string
}

export type RenderedDiffSegmentKind = "equal" | "add" | "del"

export interface RenderedDiffSegment {
  kind: RenderedDiffSegmentKind
  text: string
}

export function projectMarkdownDiff(diff: string): MarkdownDiffProjection {
  const before: string[] = []
  const after: string[] = []
  let filePath = ""
  let markdownFile = false
  let inHunk = false
  let headingAdded = false

  for (const line of diff.split("\n")) {
    if (line.startsWith("diff ")) {
      inHunk = false
      headingAdded = false
      continue
    }
    if (line.startsWith("+++ ")) {
      filePath = line
        .slice(4)
        .replace(/^b\//, "")
        .trim()
      markdownFile = /\.(md|markdown)$/i.test(filePath)
      continue
    }
    if (line.startsWith("@@")) {
      inHunk = markdownFile
      if (inHunk && !headingAdded) {
        if (before.length > 0) before.push("", "---", "")
        if (after.length > 0) after.push("", "---", "")
        before.push(`## ${filePath}`, "")
        after.push(`## ${filePath}`, "")
        headingAdded = true
      }
      continue
    }
    if (!inHunk || line.startsWith("\\ No newline")) continue

    if (line.startsWith("+")) {
      after.push(line.slice(1))
    } else if (line.startsWith("-")) {
      before.push(line.slice(1))
    } else if (line.startsWith(" ")) {
      const content = line.slice(1)
      before.push(content)
      after.push(content)
    }
  }

  return {
    before: before.join("\n").trimEnd(),
    after: after.join("\n").trimEnd(),
  }
}

function splitBlocks(markdown: string): string[] {
  return markdown
    .split(/\n{2,}/)
    .map((block) => block.trimEnd())
    .filter((block) => block.length > 0)
}

/** Paragraph-level LCS segments for rendered before/after highlighting. */
export function buildRenderedDiffSegments(
  beforeMarkdown: string,
  afterMarkdown: string,
): { before: RenderedDiffSegment[]; after: RenderedDiffSegment[] } {
  const beforeBlocks = splitBlocks(beforeMarkdown)
  const afterBlocks = splitBlocks(afterMarkdown)
  const n = beforeBlocks.length
  const m = afterBlocks.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0))

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] =
        beforeBlocks[i] === afterBlocks[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const before: RenderedDiffSegment[] = []
  const after: RenderedDiffSegment[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (beforeBlocks[i] === afterBlocks[j]) {
      before.push({ kind: "equal", text: beforeBlocks[i] })
      after.push({ kind: "equal", text: afterBlocks[j] })
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      before.push({ kind: "del", text: beforeBlocks[i] })
      i += 1
    } else {
      after.push({ kind: "add", text: afterBlocks[j] })
      j += 1
    }
  }
  while (i < n) {
    before.push({ kind: "del", text: beforeBlocks[i] })
    i += 1
  }
  while (j < m) {
    after.push({ kind: "add", text: afterBlocks[j] })
    j += 1
  }

  return { before, after }
}
