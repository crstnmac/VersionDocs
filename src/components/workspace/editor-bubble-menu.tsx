import { useEffect, useState } from "react"
import type { EditorView } from "@codemirror/view"
import { Bold, Code, Heading2, Italic, Link, List } from "lucide-react"
import { Button } from "@/components/ui/button"
import { runFormatAction, type FormatAction } from "@/lib/markdown-editing"

interface Props {
  view: EditorView | null
}

const actions: Array<{ action: FormatAction; label: string; icon: typeof Bold }> = [
  { action: "bold", label: "Bold", icon: Bold },
  { action: "italic", label: "Italic", icon: Italic },
  { action: "inlineCode", label: "Code", icon: Code },
  { action: "heading2", label: "Heading", icon: Heading2 },
  { action: "bulletList", label: "List", icon: List },
  { action: "link", label: "Link", icon: Link },
]

export function EditorBubbleMenu({ view }: Props) {
  const [visible, setVisible] = useState(false)
  const [coords, setCoords] = useState({ top: 0, left: 0 })

  useEffect(() => {
    if (!view) return

    const update = () => {
      const selection = view.state.selection.main
      if (selection.empty) {
        setVisible(false)
        return
      }
      const start = view.coordsAtPos(selection.from)
      const end = view.coordsAtPos(selection.to)
      if (!start || !end) {
        setVisible(false)
        return
      }
      const editorRect = view.dom.getBoundingClientRect()
      setCoords({
        top: Math.min(start.top, end.top) - editorRect.top - 40,
        left: (start.left + end.left) / 2 - editorRect.left,
      })
      setVisible(true)
    }

    view.dom.addEventListener("mouseup", update)
    view.dom.addEventListener("keyup", update)
    return () => {
      view.dom.removeEventListener("mouseup", update)
      view.dom.removeEventListener("keyup", update)
    }
  }, [view])

  if (!visible || !view) return null

  return (
    <div
      className="pointer-events-auto absolute z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-border bg-popover p-1 shadow-md"
      style={{ top: Math.max(4, coords.top), left: coords.left }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {actions.map(({ action, label, icon: Icon }) => (
        <Button
          key={action}
          type="button"
          size="icon-xs"
          variant="ghost"
          title={label}
          aria-label={label}
          onClick={() => {
            runFormatAction(view, action)
            view.focus()
          }}
        >
          <Icon />
        </Button>
      ))}
    </div>
  )
}
