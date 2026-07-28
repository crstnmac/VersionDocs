/** Block-level Markdown helpers for TOC, comments, and outdated detection. */

export interface MarkdownBlock {
  index: number
  kind: "heading" | "paragraph" | "list" | "code" | "quote" | "table" | "other"
  level?: number
  text: string
  headingPath: string[]
  /** Absolute offset into the source string. */
  from: number
  to: number
}

export interface TocEntry {
  level: number
  text: string
  from: number
  blockIndex: number
}

function isFence(line: string): boolean {
  return /^(`{3,}|~{3,})/.test(line.trim())
}

function headingMatch(line: string): RegExpMatchArray | null {
  return /^(#{1,6})\s+(.+?)\s*$/.exec(line)
}

/** Split Markdown into commentable blocks with heading paths. */
export function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const lines = content.split("\n")
  const blocks: MarkdownBlock[] = []
  const headingStack: { level: number; text: string }[] = []
  let offset = 0
  let i = 0

  const endOfLine = (line: string, index: number) =>
    offset + line.length + (index < lines.length - 1 ? 1 : 0)

  const pushBlock = (
    kind: MarkdownBlock["kind"],
    text: string,
    from: number,
    to: number,
    level?: number,
  ) => {
    blocks.push({
      index: blocks.length,
      kind,
      level,
      text: text.replace(/\s+$/, ""),
      headingPath: headingStack.map((h) => h.text),
      from,
      to,
    })
  }

  while (i < lines.length) {
    const line = lines[i]
    const lineStart = offset
    const lineEnd = endOfLine(line, i)

    if (!line.trim()) {
      offset = lineEnd
      i += 1
      continue
    }

    const heading = headingMatch(line)
    if (heading) {
      const level = heading[1].length
      const text = heading[2].trim()
      while (headingStack.length && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop()
      }
      headingStack.push({ level, text })
      pushBlock("heading", line, lineStart, lineStart + line.length, level)
      offset = lineEnd
      i += 1
      continue
    }

    if (isFence(line)) {
      const fenceChar = line.trim()[0]
      const fence = line.trim().match(new RegExp(`^${fenceChar}{3,}`))?.[0] ?? "```"
      const start = lineStart
      let chunk = line
      offset = lineEnd
      i += 1
      while (i < lines.length) {
        const next = lines[i]
        chunk += `\n${next}`
        offset = endOfLine(next, i)
        i += 1
        if (next.trim().startsWith(fence[0]) && next.trim().length >= fence.length) break
      }
      pushBlock("code", chunk, start, start + chunk.length)
      continue
    }

    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const start = lineStart
      let chunk = line
      offset = lineEnd
      i += 1
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
        const next = lines[i]
        chunk += `\n${next}`
        offset = endOfLine(next, i)
        i += 1
      }
      pushBlock("list", chunk, start, start + chunk.length)
      continue
    }

    if (/^\s*>/.test(line)) {
      const start = lineStart
      let chunk = line
      offset = lineEnd
      i += 1
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        const next = lines[i]
        chunk += `\n${next}`
        offset = endOfLine(next, i)
        i += 1
      }
      pushBlock("quote", chunk, start, start + chunk.length)
      continue
    }

    if (/^\s*\|/.test(line)) {
      const start = lineStart
      let chunk = line
      offset = lineEnd
      i += 1
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const next = lines[i]
        chunk += `\n${next}`
        offset = endOfLine(next, i)
        i += 1
      }
      pushBlock("table", chunk, start, start + chunk.length)
      continue
    }

    const start = lineStart
    let chunk = line
    offset = lineEnd
    i += 1
    while (
      i < lines.length &&
      lines[i].trim() &&
      !headingMatch(lines[i]) &&
      !isFence(lines[i]) &&
      !/^\s*([-*+]|\d+\.)\s+/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !/^\s*\|/.test(lines[i])
    ) {
      const next = lines[i]
      chunk += `\n${next}`
      offset = endOfLine(next, i)
      i += 1
    }
    pushBlock("paragraph", chunk, start, start + chunk.length)
  }

  return blocks
}

export function extractToc(content: string): TocEntry[] {
  return parseMarkdownBlocks(content)
    .filter((block) => block.kind === "heading" && block.level)
    .map((block) => ({
      level: block.level!,
      text: block.text.replace(/^#{1,6}\s+/, ""),
      from: block.from,
      blockIndex: block.index,
    }))
}

export async function sha256Content(content: string): Promise<string> {
  const data = new TextEncoder().encode(content)
  const digest = await crypto.subtle.digest("SHA-256", data)
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
  return `sha256:${hex}`
}

export async function isCommentOutdated(
  blocks: MarkdownBlock[],
  headingPath: string[],
  blockIndex: number,
  contentHash: string,
): Promise<boolean> {
  if (!contentHash) return false
  const candidate = blocks[blockIndex]
  if (candidate) {
    const pathOk =
      headingPath.length === 0 ||
      JSON.stringify(candidate.headingPath) === JSON.stringify(headingPath)
    if (pathOk) {
      const hash = await sha256Content(candidate.text)
      return hash !== contentHash
    }
  }
  for (const block of blocks) {
    if (JSON.stringify(block.headingPath) !== JSON.stringify(headingPath)) continue
    const hash = await sha256Content(block.text)
    if (hash === contentHash) return false
  }
  return true
}
