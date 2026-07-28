import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import CodeMirror from "@uiw/react-codemirror"
import { EditorSelection } from "@codemirror/state"
import { EditorView, keymap } from "@codemirror/view"
import { search, searchKeymap, openSearchPanel } from "@codemirror/search"
import { EditorToolbar } from "@/components/workspace/editor-toolbar"
import { EditorBubbleMenu } from "@/components/workspace/editor-bubble-menu"
import { DocumentOutline } from "@/components/workspace/document-outline"
import { markdownEditingExtensions } from "@/lib/markdown-editing"
import {
  liveMarkdownPreview,
  markdownLanguageSupport,
} from "@/lib/codemirror-live-markdown"
import { documentWriteAsset } from "@/lib/ipc"
import { ListTree, Search } from "lucide-react"
import { Button } from "@/components/ui/button"

interface Props {
  workspaceId: string
  value: string
  onChange: (value: string) => void
  onSave: () => void
  onScrollerReady?: (element: HTMLElement | null) => void
}

const theme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "15px",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-sans), system-ui, sans-serif",
    lineHeight: "1.7",
    overflow: "auto",
  },
  ".cm-content": {
    padding: "20px 24px 48px",
    maxWidth: "52rem",
  },
  ".cm-editor": {
    height: "100%",
    borderRadius: "0",
  },
  ".cm-gutters": {
    display: "none",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklch, var(--muted) 45%, transparent)",
  },
  ".cm-tooltip-autocomplete": {
    border: "1px solid var(--border)",
    borderRadius: "8px",
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete ul li": {
    padding: "4px 10px",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  ".cm-panels": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
    borderBottom: "1px solid var(--border)",
  },
})

export function MarkdownEditor({
  workspaceId,
  value,
  onChange,
  onSave,
  onScrollerReady,
}: Props) {
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const onSaveRef = useRef(onSave)
  const dirtyRef = useRef(false)
  const isTypingRef = useRef(false)
  const [view, setView] = useState<EditorView | null>(null)
  const [showOutline, setShowOutline] = useState(true)

  onSaveRef.current = onSave

  const pasteHandler = useMemo(
    () =>
      EditorView.domEventHandlers({
        paste(event, editorView) {
          const items = event.clipboardData?.items
          if (!items) return false
          for (const item of Array.from(items)) {
            if (!item.type.startsWith("image/")) continue
            event.preventDefault()
            const file = item.getAsFile()
            if (!file) return true
            void (async () => {
              const buffer = new Uint8Array(await file.arrayBuffer())
              const relative = await documentWriteAsset(
                workspaceId,
                file.name || "paste.png",
                Array.from(buffer),
              )
              const { from, to } = editorView.state.selection.main
              const markdown = `![image](${relative})`
              editorView.dispatch({
                changes: { from, to, insert: markdown },
                selection: EditorSelection.cursor(from + markdown.length),
              })
            })()
            return true
          }
          return false
        },
      }),
    [workspaceId],
  )

  const extensions = useMemo(
    () => [
      markdownLanguageSupport(),
      theme,
      EditorView.lineWrapping,
      search({ top: true }),
      keymap.of([
        ...searchKeymap,
        {
          key: "Mod-f",
          run: openSearchPanel,
        },
      ]),
      pasteHandler,
      ...liveMarkdownPreview,
      ...markdownEditingExtensions,
    ],
    [pasteHandler],
  )

  const handleChange = useCallback(
    (val: string) => {
      isTypingRef.current = true
      onChange(val)
      dirtyRef.current = true
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => {
        dirtyRef.current = false
        onSaveRef.current()
      }, 1000)
    },
    [onChange],
  )

  useEffect(() => {
    if (!isTypingRef.current) {
      if (saveTimer.current) clearTimeout(saveTimer.current)
      dirtyRef.current = false
    }
    isTypingRef.current = false
  }, [value])

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
      if (dirtyRef.current) onSaveRef.current()
    }
  }, [])

  useEffect(() => {
    return () => onScrollerReady?.(null)
  }, [onScrollerReady])

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex items-center gap-1 border-b border-border/60 px-1">
        <div className="min-w-0 flex-1">
          <EditorToolbar view={view} />
        </div>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          title="Find in file"
          onClick={() => view && openSearchPanel(view)}
        >
          <Search className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant={showOutline ? "secondary" : "ghost"}
          title="Toggle outline"
          onClick={() => setShowOutline((v) => !v)}
        >
          <ListTree className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          <EditorBubbleMenu view={view} />
          <CodeMirror
            value={value}
            onChange={handleChange}
            onCreateEditor={(editorView) => {
              setView(editorView)
              onScrollerReady?.(editorView.scrollDOM)
            }}
            height="100%"
            style={{ height: "100%" }}
            extensions={extensions}
            basicSetup={{
              lineNumbers: false,
              foldGutter: false,
              highlightActiveLine: true,
              bracketMatching: true,
              closeBrackets: true,
              autocompletion: false,
            }}
          />
        </div>
        {showOutline && (
          <aside className="w-44 shrink-0 overflow-auto border-l border-border/60 bg-muted/20">
            <div className="border-b border-border/50 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Outline
            </div>
            <DocumentOutline
              content={value}
              onJump={(from) => {
                if (!view) return
                view.dispatch({
                  selection: EditorSelection.cursor(from),
                  effects: EditorView.scrollIntoView(from, { y: "start" }),
                })
                view.focus()
              }}
            />
          </aside>
        )}
      </div>
    </div>
  )
}
