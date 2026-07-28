import { useState, useEffect, useRef } from "react"
import { documentRender } from "@/lib/ipc"
import { parseMarkdownBlocks, type MarkdownBlock } from "@/lib/markdown-blocks"

let mermaidPromise: Promise<typeof import("mermaid")["default"]> | null = null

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

export interface PreviewBlockClick {
  block: MarkdownBlock
}

interface Props {
  content: string
  scrollRef?: (element: HTMLElement | null) => void
  commentable?: boolean
  onBlockClick?: (payload: PreviewBlockClick) => void
}

const MERMAID_KEYWORDS = /^(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram|journey|gantt|pie|gitGraph|mindmap|timeline|quadrantChart|sankey-beta|block-beta|packet-beta|architecture-beta|kanban)\b/i

const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,ul,ol,pre,blockquote,table"

function annotateBlocks(root: HTMLElement, blocks: MarkdownBlock[]) {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR))
  nodes.forEach((node, index) => {
    const block = blocks[index]
    if (!block) return
    node.dataset.vdBlock = String(block.index)
    node.classList.add("vd-commentable-block")
  })
}

export function MarkdownPreview({
  content,
  scrollRef,
  commentable = false,
  onBlockClick,
}: Props) {
  const [html, setHtml] = useState("")
  const [initialLoading, setInitialLoading] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const diagramCounter = useRef(0)
  const requestId = useRef(0)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let cancelled = false

    if (!content) {
      setHtml("")
      setInitialLoading(false)
      return
    }

    if (!html) setInitialLoading(true)

    if (timerRef.current) clearTimeout(timerRef.current)
    const thisRequest = ++requestId.current
    timerRef.current = setTimeout(async () => {
      try {
        const rendered = await documentRender(content)
        if (cancelled || thisRequest !== requestId.current) return

        const parsed = document.createElement("div")
        parsed.innerHTML = rendered

        const mermaidBlocks = Array.from(
          parsed.querySelectorAll<HTMLElement>("pre > code"),
        ).filter((code) => {
          const graphDefinition = (code.textContent || "").trim()
          return (
            graphDefinition &&
            (code.classList.contains("language-mermaid") ||
              MERMAID_KEYWORDS.test(graphDefinition))
          )
        })

        const mermaid = mermaidBlocks.length > 0 ? await getMermaid() : null
        for (const code of mermaidBlocks) {
          if (cancelled || thisRequest !== requestId.current) return

          const pre = code.parentElement
          if (!pre || pre.tagName !== "PRE") continue

          const graphDefinition = (code.textContent || "").trim()
          const renderHost = document.createElement("div")
          renderHost.style.position = "fixed"
          renderHost.style.inset = "0"
          renderHost.style.visibility = "hidden"
          document.body.appendChild(renderHost)

          try {
            const id = `mermaid-${++diagramCounter.current}`
            const { svg } = await mermaid!.render(id, graphDefinition, renderHost)
            const diagram = document.createElement("div")
            diagram.className = "mermaid-diagram flex justify-center my-4"
            diagram.innerHTML = svg
            pre.replaceWith(diagram)
          } catch (error: unknown) {
            const message = error instanceof Error ? error.message : "Unknown Mermaid error"
            const errorNode = document.createElement("div")
            errorNode.className =
              "text-xs text-destructive border border-destructive/30 rounded p-3 my-2"
            errorNode.textContent = `Mermaid render error: ${message}`
            pre.replaceWith(errorNode)
          } finally {
            renderHost.remove()
          }
        }

        if (commentable) {
          annotateBlocks(parsed, parseMarkdownBlocks(content))
        }

        if (!cancelled && thisRequest === requestId.current) {
          setHtml(parsed.innerHTML)
        }
      } catch {
        if (!cancelled && thisRequest === requestId.current) {
          setHtml("<p>Preview unavailable</p>")
        }
      } finally {
        if (!cancelled && thisRequest === requestId.current) {
          setInitialLoading(false)
        }
      }
    }, 150)

    return () => {
      cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [content, commentable])

  return (
    <div
      className="h-full overflow-auto"
      ref={(el) => {
        containerRef.current = el
        scrollRef?.(el)
      }}
      onClick={(event) => {
        if (!commentable || !onBlockClick) return
        const target = (event.target as HTMLElement).closest<HTMLElement>("[data-vd-block]")
        if (!target) return
        const index = Number(target.dataset.vdBlock)
        const block = parseMarkdownBlocks(content)[index]
        if (block) onBlockClick({ block })
      }}
    >
      {html ? (
        <div
          className={`prose prose-sm dark:prose-invert max-w-none p-4 ${
            commentable ? "vd-preview-commentable" : ""
          }`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : initialLoading ? (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          Rendering…
        </div>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          Preview will appear here
        </div>
      )}
    </div>
  )
}
