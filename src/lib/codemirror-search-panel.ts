import {
  SearchQuery,
  setSearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
  getSearchQuery,
} from "@codemirror/search"
import { EditorView, runScopeHandlers, type Panel } from "@codemirror/view"

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | ((e: Event) => void) | null | undefined> = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue
    if (typeof value === "function") {
      node.addEventListener(key.replace(/^on/, "").toLowerCase(), value as EventListener)
    } else if (value === true) {
      node.setAttribute(key, "")
    } else if (key === "class") {
      node.className = value
    } else {
      node.setAttribute(key, value)
    }
  }
  for (const child of children) {
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child)
  }
  return node
}

/** VS Code Codicon paths (16×16, fill currentColor). */
function svgIcon(inner: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("width", "16")
  svg.setAttribute("height", "16")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("fill", "currentColor")
  svg.setAttribute("class", "vd-fw-icon size-4")
  // Inline sizes beat Tailwind / CM theme conflicts
  Object.assign(svg.style, {
    width: "16px",
    height: "16px",
    minWidth: "16px",
    minHeight: "16px",
    maxWidth: "16px",
    maxHeight: "16px",
    display: "block",
    flexShrink: "0",
    pointerEvents: "none",
  })
  svg.innerHTML = inner
  return svg
}

const icons = {
  chevronRight: () =>
    svgIcon(
      '<path d="M6.14601 3.14579C5.95101 3.34079 5.95101 3.65779 6.14601 3.85279L10.292 7.99879L6.14601 12.1448C5.95101 12.3398 5.95101 12.6568 6.14601 12.8518C6.34101 13.0468 6.65801 13.0468 6.85301 12.8518L11.353 8.35179C11.548 8.15679 11.548 7.83979 11.353 7.64478L6.85301 3.14479C6.65801 2.94979 6.34101 2.95079 6.14601 3.14579Z"/>',
    ),
  chevronDown: () =>
    svgIcon(
      '<path d="M3.14598 5.85423L7.64598 10.3542C7.84098 10.5492 8.15798 10.5492 8.35298 10.3542L12.853 5.85423C13.048 5.65923 13.048 5.34223 12.853 5.14723C12.658 4.95223 12.341 4.95223 12.146 5.14723L7.99998 9.29323L3.85398 5.14723C3.65898 4.95223 3.34198 4.95223 3.14698 5.14723C2.95198 5.34223 2.95098 5.65923 3.14598 5.85423Z"/>',
    ),
  prev: () =>
    svgIcon(
      '<path d="M13.854 7.14576L8.85401 2.14576C8.65901 1.95076 8.34201 1.95076 8.14701 2.14576L3.14601 7.14576C2.95101 7.34076 2.95101 7.65776 3.14601 7.85276C3.34101 8.04776 3.65801 8.04776 3.85301 7.85276L7.99901 3.70676V13.4998C7.99901 13.7758 8.22301 13.9998 8.49901 13.9998C8.77501 13.9998 8.99901 13.7758 8.99901 13.4998V3.70676L13.145 7.85276C13.243 7.95076 13.371 7.99876 13.499 7.99876C13.627 7.99876 13.755 7.94976 13.853 7.85276C14.048 7.65776 14.048 7.34076 13.853 7.14576H13.854Z"/>',
    ),
  next: () =>
    svgIcon(
      '<path d="M13.854 8.146C13.659 7.951 13.342 7.951 13.147 8.146L9.00096 12.292V2.5C9.00096 2.224 8.77696 2 8.50096 2C8.22496 2 8.00096 2.224 8.00096 2.5V12.293L3.85496 8.147C3.65996 7.952 3.34296 7.952 3.14796 8.147C2.95296 8.342 2.95296 8.659 3.14796 8.854L8.14796 13.854C8.24596 13.952 8.37396 14 8.50196 14C8.62996 14 8.75796 13.951 8.85596 13.854L13.856 8.854C14.051 8.659 14.051 8.342 13.856 8.147L13.854 8.146Z"/>',
    ),
  caseSensitive: () =>
    svgIcon(
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.02602 3.34176C4.16218 2.93404 4.83818 2.93398 4.97426 3.34176L6.97426 9.34274C6.97526 9.34674 6.97817 9.35544 6.97817 9.35544L7.97426 12.3427C8.06126 12.6047 7.91984 12.8875 7.65786 12.9756C7.60486 12.9926 7.55165 13.0009 7.49965 13.0009C7.29082 13.0008 7.09602 12.868 7.02602 12.6591L6.14028 10.0009H2.86L1.97426 12.6591C1.88728 12.919 1.60634 13.0634 1.34243 12.9746C1.08043 12.8866 0.93902 12.6038 1.02602 12.3418L2.02211 9.35544C2.02311 9.35144 2.02602 9.34274 2.02602 9.34274L4.02602 3.34176ZM3.19399 8.99997H5.80629L4.49965 5.08102L3.19399 8.99997Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M11.8581 6.66794C13.165 6.73296 13.9427 7.48427 13.9967 8.69626L13.9997 8.83297V12.5078C13.9957 12.7568 13.809 12.9621 13.568 12.9951L13.4997 13C13.2469 12.9998 13.0376 12.8121 13.0045 12.5683L12.9997 12.5V12.4297C12.3407 12.8066 11.7316 13 11.1666 13C9.94081 12.9998 8.99965 12.1369 8.99965 10.833C8.99967 9.68299 9.79211 8.82889 11.1061 8.66989C11.7279 8.59493 12.3589 8.64164 12.9987 8.80954C12.9915 8.07194 12.6279 7.70704 11.8082 7.66598C11.1672 7.63398 10.7158 7.72415 10.4518 7.90915C10.2258 8.06799 9.91347 8.01301 9.75551 7.78708C9.59671 7.56115 9.65178 7.24878 9.87758 7.09079C10.3165 6.78283 10.9138 6.64715 11.6666 6.6611L11.8581 6.66794ZM12.7965 9.8154C12.2587 9.66749 11.7361 9.62551 11.2262 9.68747C10.4042 9.78747 9.99868 10.2244 9.99868 10.8574C9.99884 11.5881 10.474 12.0242 11.1657 12.0244C11.6196 12.0244 12.1777 11.8137 12.8336 11.3818L12.9987 11.2695V9.87594L12.7965 9.8154Z"/>',
    ),
  wholeWord: () =>
    svgIcon(
      '<path d="M15.5 12.5C15.776 12.5 16 12.724 16 13V13.5C16 14.327 15.327 15 14.5 15H1.5C0.673 15 0 14.327 0 13.5V13C0 12.724 0.224 12.5 0.5 12.5C0.776 12.5 1 12.724 1 13V13.5C1 13.775 1.224 14 1.5 14H14.5C14.776 14 15 13.775 15 13.5V13C15 12.724 15.224 12.5 15.5 12.5Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M4.8584 5.6709C6.16516 5.73603 6.94308 6.48734 6.99707 7.69922L7 7.83594V11.5107C6.996 11.7596 6.80919 11.9649 6.56836 11.998L6.5 12.0029C6.24709 12.0029 6.038 11.8152 6.00488 11.5713L6 11.5029V11.4326C5.341 11.8096 4.73199 12.0029 4.16699 12.0029C2.941 12.0029 2 11.1399 2 9.83594C2.00003 8.68597 2.79247 7.83185 4.10645 7.67285C4.7283 7.59793 5.35918 7.64552 5.99902 7.81348C5.99202 7.07548 5.62762 6.70995 4.80762 6.66895C4.16686 6.637 3.7161 6.72717 3.45215 6.91211C3.22615 7.07111 2.91386 7.01604 2.75586 6.79004C2.5969 6.56404 2.65194 6.25174 2.87793 6.09375C3.31692 5.78579 3.91404 5.65006 4.66699 5.66406L4.8584 5.6709ZM5.79688 8.81836C5.25888 8.67037 4.73558 8.62843 4.22559 8.69043C3.40389 8.79054 2.99902 9.22747 2.99902 9.86035C2.99917 10.5911 3.47413 11.0273 4.16602 11.0273C4.62001 11.0273 5.17799 10.8168 5.83398 10.3848L5.99902 10.2725V8.87891L5.79688 8.81836Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M9.55078 2.00586C9.78578 2.02986 9.97307 2.21715 9.99707 2.45215C10 2.46907 10 2.48601 10 2.50293V6.60254C10.418 6.22566 10.9371 6.00293 11.5 6.00293C12.881 6.00293 14 7.34596 14 9.00293C14 10.6599 12.881 12.0029 11.5 12.0029C10.9371 12.0029 10.418 11.7802 10 11.4033V11.5029C10 11.7619 9.80278 11.974 9.55078 12C9.53385 12.003 9.51693 12.0029 9.5 12.0029C9.224 12.0029 9 11.7789 9 11.5029V2.50293C9 2.486 9.00095 2.46907 9.00293 2.45215C9.02793 2.20015 9.241 2.00293 9.5 2.00293C9.51692 2.00293 9.53386 2.00388 9.55078 2.00586ZM11.4355 7.00391C11.0307 7.03208 10.5769 7.31545 10.29 7.82227C10.1232 8.12611 10.018 8.49479 10.002 8.89453C9.99995 8.92952 10 8.96597 10 9.00195C10 9.03795 10.001 9.07438 10.002 9.10938C10.018 9.50814 10.1222 9.87582 10.2891 10.1797C10.576 10.6875 11.0307 10.9728 11.4355 11C11.4565 11.002 11.478 11.002 11.5 11.002C11.522 11.002 11.5435 11.001 11.5645 11C11.9693 10.9728 12.424 10.6875 12.7109 10.1797C12.8778 9.87582 12.982 9.50814 12.998 9.10938C13 9.07438 13 9.03795 13 9.00195C13 8.96597 12.999 8.92952 12.998 8.89453C12.982 8.49479 12.8768 8.12611 12.71 7.82227C12.4231 7.31545 11.9693 7.03109 11.5645 7.00391C11.5435 7.00191 11.522 7.00195 11.5 7.00195C11.478 7.00195 11.4565 7.00291 11.4355 7.00391Z"/>',
    ),
  regexp: () =>
    svgIcon(
      '<path d="M11.498 5H9.705L10.973 3.732C11.168 3.537 11.168 3.22 10.973 3.025C10.778 2.83 10.461 2.83 10.266 3.025L8.998 4.293V2.5C8.998 2.224 8.774 2 8.498 2C8.222 2 7.998 2.224 7.998 2.5V4.293L6.73 3.025C6.535 2.83 6.218 2.83 6.023 3.025C5.828 3.22 5.828 3.537 6.023 3.732L7.291 5H5.498C5.222 5 4.998 5.224 4.998 5.5C4.998 5.776 5.222 6 5.498 6H7.291L6.023 7.268C5.828 7.463 5.828 7.78 6.023 7.975C6.121 8.073 6.249 8.121 6.377 8.121C6.505 8.121 6.633 8.072 6.731 7.975L7.999 6.707V8.5C7.999 8.776 8.223 9 8.499 9C8.775 9 8.999 8.776 8.999 8.5V6.707L10.267 7.975C10.365 8.073 10.493 8.121 10.621 8.121C10.749 8.121 10.877 8.072 10.975 7.975C11.17 7.78 11.17 7.463 10.975 7.268L9.707 6H11.5C11.776 6 12 5.776 12 5.5C12 5.224 11.776 5 11.5 5H11.498ZM5 12C5 12.552 4.552 13 4 13C3.448 13 3 12.552 3 12C3 11.448 3.448 11 4 11C4.552 11 5 11.448 5 12Z"/>',
    ),
  replace: () =>
    svgIcon(
      '<path fill-rule="evenodd" clip-rule="evenodd" d="M10 2.813C10.295 2.619 10.634 2.5 11 2.5C12.103 2.5 13 3.509 13 4.75C13 5.991 12.103 7 11 7C10.62 7 10.269 6.873 9.966 6.666C9.897 6.86 9.717 7 9.5 7C9.224 7 9 6.776 9 6.5V1.5C9 1.224 9.224 1 9.5 1C9.776 1 10 1.224 10 1.5V2.813ZM10 4.75C10 5.439 10.448 6 11 6C11.552 6 12 5.439 12 4.75C12 4.061 11.552 3.5 11 3.5C10.448 3.5 10 4.061 10 4.75Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M2 9H7C7.552 9 8 9.448 8 10V15C8 15.552 7.552 16 7 16H2C1.448 16 1 15.552 1 15V10C1 9.448 1.448 9 2 9ZM5.039 13.645C4.81 13.849 4.199 13.968 3.83 13.506C3.617 13.24 3.5 12.88 3.5 12.492C3.5 12.104 3.618 11.744 3.83 11.478C4.201 11.014 4.811 11.133 5.04 11.339C5.244 11.525 5.56 11.507 5.746 11.303C5.931 11.098 5.915 10.782 5.709 10.597C4.922 9.887 3.733 10.001 3.049 10.853C2.695 11.297 2.5 11.878 2.5 12.492C2.5 13.106 2.695 13.688 3.049 14.131C3.43 14.605 3.945 14.867 4.5 14.867C4.941 14.867 5.359 14.701 5.708 14.387C5.913 14.202 5.93 13.886 5.745 13.681C5.559 13.476 5.243 13.458 5.039 13.645Z"/><path d="M3.99998 4.5C3.99998 3.673 4.67298 3 5.49998 3H7.50198C7.77798 3 8.00198 3.224 8.00198 3.5C8.00198 3.776 7.77798 4 7.50198 4H5.50198C5.22598 4 5.00198 4.225 5.00198 4.5V6.293L6.14798 5.147C6.34298 4.952 6.65998 4.952 6.85498 5.147C7.04998 5.342 7.04998 5.659 6.85498 5.854L4.85498 7.854C4.75698 7.951 4.62898 8 4.50098 8C4.37298 8 4.24498 7.952 4.14698 7.854L2.14698 5.854C1.95198 5.659 1.95198 5.342 2.14698 5.147C2.34198 4.952 2.65898 4.952 2.85398 5.147L3.99998 6.293V4.5Z"/>',
    ),
  replaceAll: () =>
    svgIcon(
      '<path d="M14 13V10C14 8.35 12.65 7 11 7H5.12L4.12 8H11C12.1 8 13 8.9 13 10V14C13.55 14 14 13.55 14 13Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M10.999 5.5V2.75C10.999 1.765 10.12 1.25 9.25 1.25C8.362 1.25 7.989 1.553 7.896 1.646C7.701 1.841 7.687 2.17 7.882 2.365C8.076 2.561 8.379 2.573 8.575 2.378C8.57462 2.37825 8.57506 2.37797 8.575 2.378C8.58734 2.36997 8.77165 2.25 9.249 2.25C9.279 2.25 9.999 2.256 9.999 2.75V3.056C9.795 3.023 9.551 3 9.249 3C7.936 3 7.249 3.754 7.249 4.5C7.249 5.246 7.936 6 9.249 6C9.621 6 9.91 5.937 10.144 5.851C10.235 5.943 10.36 6 10.499 6C10.775 6 10.999 5.776 10.999 5.5ZM9.25 4C9.622 4 9.856 4.038 10 4.074V4.811C9.907 4.885 9.697 5 9.25 5C8.601 5 8.25 4.742 8.25 4.5C8.25 4.258 8.601 4 9.25 4Z"/><path d="M5.001 13.074C4.857 13.038 4.623 13 4.251 13C3.602 13 3.251 13.258 3.251 13.5C3.251 13.742 3.602 14 4.251 14C4.698 14 4.908 13.885 5.001 13.811V13.074Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M12 15V10C12 9.448 11.552 9 11 9H2C1.448 9 1 9.448 1 10V15C1 15.552 1.448 16 2 16H11C11.552 16 12 15.552 12 15ZM4.251 10.25C5.121 10.25 6 10.765 6 11.75V14.5C6 14.776 5.776 15 5.5 15C5.361 15 5.236 14.943 5.145 14.851C4.911 14.937 4.622 15 4.25 15C2.937 15 2.25 14.246 2.25 13.5C2.25 12.754 2.937 12 4.25 12C4.552 12 4.796 12.023 5 12.056V11.75C5 11.256 4.28 11.25 4.25 11.25C3.78749 11.25 3.6007 11.3631 3.57831 11.3767C3.57688 11.3775 3.57612 11.378 3.576 11.378C3.38 11.573 3.077 11.561 2.883 11.365C2.688 11.17 2.702 10.841 2.897 10.646C2.99 10.553 3.363 10.25 4.251 10.25ZM8.33 11.611C8.117 11.877 8 12.237 8 12.625C8 13.013 8.117 13.373 8.33 13.639C8.699 14.101 9.31 13.982 9.539 13.778C9.743 13.591 10.059 13.609 10.245 13.814C10.43 14.019 10.414 14.335 10.208 14.52C9.86 14.834 9.442 15 9 15C8.445 15 7.929 14.739 7.549 14.264C7.195 13.82 7 13.239 7 12.625C7 12.011 7.195 11.429 7.549 10.986C8.233 10.134 9.422 10.02 10.209 10.73C10.414 10.915 10.431 11.231 10.246 11.436C10.06 11.64 9.744 11.658 9.54 11.472C9.311 11.266 8.701 11.147 8.33 11.611Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M14 6C15.103 6 16 4.991 16 3.75C16 2.509 15.103 1.5 14 1.5C13.634 1.5 13.295 1.619 13 1.813V0.5C13 0.224 12.776 0 12.5 0C12.224 0 12 0.224 12 0.5V5.5C12 5.776 12.224 6 12.5 6C12.717 6 12.897 5.86 12.966 5.666C13.269 5.873 13.62 6 14 6ZM14 2.5C14.552 2.5 15 3.061 15 3.75C15 4.439 14.552 5 14 5C13.448 5 13 4.439 13 3.75C13 3.061 13.448 2.5 14 2.5Z"/><path d="M1.99998 4.5C1.99998 3.673 2.67298 3 3.49998 3H5.50198C5.77798 3 6.00198 3.224 6.00198 3.5C6.00198 3.776 5.77798 4 5.50198 4H3.50198C3.22598 4 3.00198 4.225 3.00198 4.5V6.293L4.14798 5.147C4.34298 4.952 4.65998 4.952 4.85498 5.147C5.04998 5.342 5.04998 5.659 4.85498 5.854L2.85498 7.854C2.75698 7.951 2.62898 8 2.50098 8C2.37298 8 2.24498 7.952 2.14698 7.854L0.146982 5.854C-0.0480176 5.659 -0.0480176 5.342 0.146982 5.147C0.341982 4.952 0.658982 4.952 0.853982 5.147L1.99998 6.293V4.5Z"/>',
    ),
}

function iconButton(
  name: string,
  label: string,
  onClick: () => void,
  icon: () => SVGElement,
  opts: { toggle?: boolean; pressed?: boolean; className?: string } = {},
) {
  const btn = el("button", {
    type: "button",
    class: [
      opts.toggle ? "vd-fw-btn vd-fw-toggle" : "vd-fw-btn",
      opts.className,
    ]
      .filter(Boolean)
      .join(" "),
    name,
    title: label,
    "aria-label": label,
    onclick: (event) => {
      event.preventDefault()
      onClick()
    },
  })
  if (opts.toggle) {
    btn.setAttribute("aria-pressed", opts.pressed ? "true" : "false")
    if (opts.pressed) btn.classList.add("is-active")
  }
  btn.appendChild(icon())
  return btn as HTMLButtonElement
}

function matchStats(view: EditorView, query: SearchQuery) {
  if (!query.valid || !query.search) {
    return { total: 0, current: 0, label: "" }
  }
  try {
    let total = 0
    let current = 0
    const sel = view.state.selection.main
    const cursor = query.getCursor(view.state)
    const limit = 999
    for (let item = cursor.next(); !item.done; item = cursor.next()) {
      total++
      if (item.value.from === sel.from && item.value.to === sel.to) {
        current = total
      }
      if (total > limit) break
    }
    if (total === 0) return { total: 0, current: 0, label: "No results" }
    const totalLabel = total > limit ? `${limit}+` : String(total)
    if (current === 0) return { total, current: 0, label: totalLabel }
    return { total, current, label: `${current} of ${totalLabel}` }
  } catch {
    return { total: 0, current: 0, label: "Invalid" }
  }
}

/** VS Code–style find/replace widget for CodeMirror. */
export function createEditorSearchPanel(view: EditorView): Panel {
  let query = getSearchQuery(view.state)
  let replaceOpen = Boolean(query.replace)
  let caseSensitive = query.caseSensitive
  let wholeWord = query.wholeWord
  let regexp = query.regexp

  const findInput = el("input", {
    type: "text",
    class: "vd-fw-input",
    placeholder: "Find",
    "aria-label": "Find",
    "main-field": "true",
    name: "search",
    autocomplete: "off",
    spellcheck: "false",
  }) as HTMLInputElement
  findInput.value = query.search
  findInput.spellcheck = false

  const replaceInput = el("input", {
    type: "text",
    class: "vd-fw-input",
    placeholder: "Replace",
    "aria-label": "Replace",
    name: "replace",
    autocomplete: "off",
    spellcheck: "false",
  }) as HTMLInputElement
  replaceInput.value = query.replace
  replaceInput.spellcheck = false

  const matchesCount = el("div", {
    class: "vd-fw-matches",
    "aria-live": "polite",
  })

  const commit = () => {
    const next = new SearchQuery({
      search: findInput.value,
      replace: replaceInput.value,
      caseSensitive,
      regexp,
      wholeWord,
    })
    if (!next.eq(query)) {
      query = next
      view.dispatch({ effects: setSearchQuery.of(next) })
    }
    refreshMatches()
  }

  const refreshMatches = () => {
    const stats = matchStats(view, query)
    matchesCount.textContent = stats.label
    matchesCount.classList.toggle("is-empty", stats.total === 0 && Boolean(query.search))
    matchesCount.classList.toggle("is-hidden", !query.search)
  }

  const syncToggle = (btn: HTMLButtonElement, pressed: boolean) => {
    btn.classList.toggle("is-active", pressed)
    btn.setAttribute("aria-pressed", pressed ? "true" : "false")
  }

  const caseBtn = iconButton(
    "case",
    "Match Case (Alt+C)",
    () => {
      caseSensitive = !caseSensitive
      syncToggle(caseBtn, caseSensitive)
      commit()
    },
    icons.caseSensitive,
    { toggle: true, pressed: caseSensitive },
  )
  const wordBtn = iconButton(
    "word",
    "Match Whole Word (Alt+W)",
    () => {
      wholeWord = !wholeWord
      syncToggle(wordBtn, wholeWord)
      commit()
    },
    icons.wholeWord,
    { toggle: true, pressed: wholeWord },
  )
  const reBtn = iconButton(
    "re",
    "Use Regular Expression (Alt+R)",
    () => {
      regexp = !regexp
      syncToggle(reBtn, regexp)
      commit()
    },
    icons.regexp,
    { toggle: true, pressed: regexp },
  )

  const toggleReplaceBtn = iconButton(
    "toggleReplace",
    "Toggle Replace",
    () => {
      replaceOpen = !replaceOpen
      applyReplaceVisibility()
    },
    icons.chevronRight,
    { className: "vd-fw-toggle-replace" },
  )

  const applyReplaceVisibility = () => {
    replacePart.hidden = !replaceOpen || view.state.readOnly
    toggleReplaceBtn.replaceChildren(
      replaceOpen ? icons.chevronDown() : icons.chevronRight(),
    )
    toggleReplaceBtn.classList.toggle("is-expanded", replaceOpen)
    dom.classList.toggle("is-replace-open", replaceOpen && !view.state.readOnly)
  }

  for (const input of [findInput, replaceInput]) {
    input.addEventListener("input", commit)
    input.addEventListener("change", commit)
  }

  // Find input box: text + case/word/regex toggles (VS Code FindInput)
  const findInputBox = el("div", { class: "vd-fw-input-box" }, [
    findInput,
    el("div", { class: "vd-fw-toggles" }, [caseBtn, wordBtn, reBtn]),
  ])

  const findActions = el("div", { class: "vd-fw-actions" }, [
    matchesCount,
    iconButton("prev", "Previous Match (Shift+Enter)", () => findPrevious(view), icons.prev),
    iconButton("next", "Next Match (Enter)", () => findNext(view), icons.next),
  ])

  const findPart = el("div", { class: "vd-fw-find" }, [findInputBox, findActions])

  const replaceActions = el("div", { class: "vd-fw-actions vd-fw-replace-actions" }, [
    iconButton("replace", "Replace (Enter)", () => replaceNext(view), icons.replace),
    iconButton("replaceAll", "Replace All", () => replaceAll(view), icons.replaceAll),
  ])

  const replacePart = el("div", { class: "vd-fw-replace" }, [
    el("div", { class: "vd-fw-input-box" }, [replaceInput]),
    replaceActions,
  ])

  const dom = el(
    "div",
    { class: "cm-search vd-find-widget", role: "dialog", "aria-label": "Find" },
    [toggleReplaceBtn, findPart, replacePart],
  )

  applyReplaceVisibility()
  if (view.state.readOnly) {
    toggleReplaceBtn.hidden = true
  }
  refreshMatches()

  dom.addEventListener("keydown", (event) => {
    if (runScopeHandlers(view, event, "search-panel")) {
      event.preventDefault()
      return
    }
    if (event.altKey && !event.metaKey && !event.ctrlKey) {
      const key = event.key.toLowerCase()
      if (key === "c") {
        event.preventDefault()
        caseBtn.click()
        return
      }
      if (key === "w") {
        event.preventDefault()
        wordBtn.click()
        return
      }
      if (key === "r") {
        event.preventDefault()
        reBtn.click()
        return
      }
    }
    if (event.key === "Enter" && event.target === findInput) {
      event.preventDefault()
      ;(event.shiftKey ? findPrevious : findNext)(view)
    } else if (event.key === "Enter" && event.target === replaceInput) {
      event.preventDefault()
      replaceNext(view)
    }
  })

  return {
    dom,
    top: true,
    mount() {
      findInput.select()
      refreshMatches()
    },
    update(update) {
      for (const tr of update.transactions) {
        for (const effect of tr.effects) {
          if (effect.is(setSearchQuery) && !effect.value.eq(query)) {
            query = effect.value
            findInput.value = query.search
            replaceInput.value = query.replace
            caseSensitive = query.caseSensitive
            wholeWord = query.wholeWord
            regexp = query.regexp
            syncToggle(caseBtn, caseSensitive)
            syncToggle(wordBtn, wholeWord)
            syncToggle(reBtn, regexp)
          }
        }
      }
      if (
        update.docChanged ||
        update.selectionSet ||
        update.transactions.some((tr) =>
          tr.effects.some((effect) => effect.is(setSearchQuery)),
        )
      ) {
        refreshMatches()
      }
    },
  }
}

export const editorSearchTheme = EditorView.theme({
  ".cm-panels.cm-panels-top": {
    position: "relative",
    height: "0",
    overflow: "visible",
    backgroundColor: "transparent",
    borderBottom: "none",
    zIndex: "10",
    pointerEvents: "none",
  },
  ".cm-panel.cm-search.vd-find-widget": {
    pointerEvents: "auto",
    position: "absolute",
    top: "4px",
    right: "16px",
    left: "auto",
    width: "419px",
    maxWidth: "calc(100% - 24px)",
    minHeight: "34px",
    margin: "0",
    padding: "0 2px 0 0",
    boxSizing: "border-box",
    border: "1px solid var(--border)",
    borderRadius: "6px",
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    boxShadow: "0 2px 8px color-mix(in oklch, var(--foreground) 12%, transparent)",
    fontFamily: "var(--font-sans), system-ui, sans-serif",
    fontSize: "13px",
    lineHeight: "19px",
  },
  ".vd-fw-find, .vd-fw-replace": {
    display: "flex",
    alignItems: "center",
    margin: "4px 4px 4px 22px",
    minWidth: "0",
    gap: "0",
  },
  ".vd-fw-replace": {
    marginTop: "0",
    paddingBottom: "4px",
  },
  ".vd-fw-input-box": {
    flex: "1 1 auto",
    minWidth: "0",
    display: "flex",
    alignItems: "center",
    height: "26px",
    boxSizing: "border-box",
    border: "1px solid var(--border)",
    borderRadius: "2px",
    backgroundColor: "var(--background)",
  },
  ".vd-fw-input-box:focus-within": {
    borderColor: "var(--ring)",
    outline: "1px solid color-mix(in oklch, var(--ring) 55%, transparent)",
    outlineOffset: "-1px",
  },
  ".vd-fw-input": {
    flex: "1 1 auto",
    minWidth: "0",
    height: "100%",
    margin: "0",
    border: "none!",
    outline: "none!",
    boxShadow: "none!",
    background: "transparent",
    color: "var(--foreground)",
    padding: "2px 6px",
    font: "inherit",
    fontSize: "13px",
    lineHeight: "20px",
  },
  ".vd-fw-toggles": {
    display: "flex",
    alignItems: "center",
    flex: "0 0 auto",
    gap: "1px",
    padding: "0 2px",
  },
  ".vd-fw-actions": {
    display: "flex",
    alignItems: "center",
    flex: "0 0 auto",
    height: "26px",
    marginLeft: "2px",
  },
  ".vd-fw-replace-actions": {
    minWidth: "50px",
    justifyContent: "flex-start",
  },
  ".vd-fw-matches": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "0 0 auto",
    minWidth: "48px",
    maxWidth: "72px",
    height: "26px",
    margin: "0 2px 0 4px",
    padding: "0 2px",
    boxSizing: "border-box",
    color: "var(--muted-foreground)",
    fontSize: "12px",
    lineHeight: "26px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    textAlign: "center",
  },
  ".vd-fw-matches.is-hidden": {
    display: "none",
  },
  ".vd-fw-matches.is-empty": {
    color: "var(--destructive, #c72e0f)",
  },
  ".vd-fw-btn": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "0 0 auto",
    width: "22px",
    height: "22px",
    minWidth: "22px",
    minHeight: "22px",
    margin: "0 0 0 3px",
    padding: "0",
    border: "none!",
    borderRadius: "5px",
    background: "transparent",
    color: "var(--muted-foreground)",
    cursor: "pointer",
    boxSizing: "border-box",
    lineHeight: "0",
    overflow: "hidden",
  },
  ".vd-fw-btn:hover": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  ".vd-fw-btn:focus-visible": {
    outline: "1px solid var(--ring)",
    outlineOffset: "0",
  },
  ".vd-fw-toggle.is-active": {
    backgroundColor: "color-mix(in oklch, var(--primary) 18%, transparent)",
    color: "var(--primary)",
  },
  ".vd-fw-toggles .vd-fw-btn": {
    marginLeft: "1px",
    width: "22px",
    height: "22px",
    minWidth: "22px",
    minHeight: "22px",
    borderRadius: "3px",
  },
  ".vd-fw-btn svg, .vd-fw-icon": {
    width: "16px!",
    height: "16px!",
    minWidth: "16px!",
    minHeight: "16px!",
    maxWidth: "16px!",
    maxHeight: "16px!",
    display: "block",
    flexShrink: "0",
    pointerEvents: "none",
  },
  ".vd-fw-toggle-replace": {
    position: "absolute",
    top: "0",
    left: "0",
    bottom: "0",
    width: "18px",
    minWidth: "18px",
    height: "auto!",
    minHeight: "34px",
    margin: "0",
    padding: "0",
    borderRadius: "5px 0 0 5px",
    overflow: "visible",
  },
  ".vd-fw-toggle-replace.is-expanded": {
    color: "var(--foreground)",
  },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in oklch, #eadc00 55%, transparent)",
  },
  ".cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklch, #f3a600 70%, transparent)",
  },
})
