"use client"

// From chatcn, chat, voice and agent UI for shadcn: https://chatcn.dev

import * as React from "react"
import { forwardRef, createElement, type SVGAttributes, type ForwardRefExoticComponent, type RefAttributes } from "react"
import { cn } from "@/lib/utils"
import { Collapsible } from "@base-ui/react/collapsible"

/** chatcn theme variables and utilities this file uses, light and dark. */
const CHATCN_CSS = ":root{--chatcn-accent:var(--chatcn-gray-1000);--chatcn-accent-fg:var(--chatcn-bg);--chatcn-alpha-100:oklch(0 0 0 / 0.03);--chatcn-alpha-500:oklch(0 0 0 / 0.14);--chatcn-alpha-600:oklch(0 0 0 / 0.2);--chatcn-amber:oklch(0.555 0.125 60);--chatcn-bg:oklch(1 0 0);--chatcn-blue:oklch(0.550 0.180 258);--chatcn-border:var(--chatcn-gray-400);--chatcn-border-strong:var(--chatcn-gray-600);--chatcn-card:oklch(1 0 0);--chatcn-ease-out:cubic-bezier(0.23, 1, 0.32, 1);--chatcn-ease-out-soft:cubic-bezier(0.25, 0.46, 0.45, 0.94);--chatcn-ease-standard:ease;--chatcn-fg:var(--chatcn-gray-1000);--chatcn-fg-faint:var(--chatcn-gray-700);--chatcn-fg-muted:var(--chatcn-gray-900);--chatcn-fg-subtle:var(--chatcn-gray-800);--chatcn-fill:var(--chatcn-gray-100);--chatcn-fill-hover:var(--chatcn-gray-200);--chatcn-gray-100:oklch(0.970 0 0);--chatcn-gray-1000:oklch(0.145 0 0);--chatcn-gray-200:oklch(0.950 0 0);--chatcn-gray-400:oklch(0.910 0 0);--chatcn-gray-600:oklch(0.800 0 0);--chatcn-gray-700:oklch(0.700 0 0);--chatcn-gray-800:oklch(0.525 0 0);--chatcn-gray-900:oklch(0.440 0 0);--chatcn-green:oklch(0.530 0.130 150);--chatcn-inset:oklch(0.975 0 0);--chatcn-press-scale:0.97;--chatcn-press-scale-icon:0.94;--chatcn-primary:var(--chatcn-gray-1000);--chatcn-primary-fg:var(--chatcn-bg);--chatcn-primary-hover:var(--chatcn-gray-900);--chatcn-radius-lg:12px;--chatcn-radius-md:8px;--chatcn-radius-sm:6px;--chatcn-radius-xl:16px;--chatcn-red:oklch(0.560 0.200 27);--chatcn-scrollbar:var(--chatcn-alpha-500);--chatcn-scrollbar-hover:var(--chatcn-alpha-600);--chatcn-shadow-sm:0 0 0 1px oklch(0 0 0 / 0.06), 0 1px 2px -1px oklch(0 0 0 / 0.06), 0 2px 4px oklch(0 0 0 / 0.04);--chatcn-shadow-xs:0 0 0 1px oklch(0 0 0 / 0.08), 0 1px 2px oklch(0 0 0 / 0.04)}.dark{--chatcn-accent:var(--chatcn-gray-1000);--chatcn-accent-fg:var(--chatcn-bg);--chatcn-alpha-100:oklch(1 0 0 / 0.04);--chatcn-alpha-500:oklch(1 0 0 / 0.16);--chatcn-alpha-600:oklch(1 0 0 / 0.24);--chatcn-amber:oklch(0.800 0.140 74);--chatcn-bg:oklch(0.145 0 0);--chatcn-blue:oklch(0.710 0.140 252);--chatcn-border:var(--chatcn-gray-400);--chatcn-border-strong:var(--chatcn-gray-600);--chatcn-card:oklch(0.175 0 0);--chatcn-fg:var(--chatcn-gray-1000);--chatcn-fg-faint:var(--chatcn-gray-700);--chatcn-fg-muted:var(--chatcn-gray-900);--chatcn-fg-subtle:var(--chatcn-gray-800);--chatcn-fill:var(--chatcn-gray-100);--chatcn-fill-hover:var(--chatcn-gray-200);--chatcn-gray-100:oklch(0.195 0 0);--chatcn-gray-1000:oklch(0.970 0 0);--chatcn-gray-200:oklch(0.225 0 0);--chatcn-gray-400:oklch(0.285 0 0);--chatcn-gray-600:oklch(0.410 0 0);--chatcn-gray-700:oklch(0.500 0 0);--chatcn-gray-800:oklch(0.620 0 0);--chatcn-gray-900:oklch(0.720 0 0);--chatcn-green:oklch(0.760 0.150 152);--chatcn-inset:oklch(0.155 0 0);--chatcn-primary:var(--chatcn-gray-1000);--chatcn-primary-fg:var(--chatcn-bg);--chatcn-primary-hover:var(--chatcn-gray-900);--chatcn-red:oklch(0.700 0.175 22);--chatcn-scrollbar:var(--chatcn-alpha-500);--chatcn-scrollbar-hover:var(--chatcn-alpha-600);--chatcn-shadow-sm:0 0 0 1px oklch(1 0 0 / 0.08), inset 0 1px 0 oklch(1 0 0 / 0.03), 0 2px 4px oklch(0 0 0 / 0.4);--chatcn-shadow-xs:0 0 0 1px oklch(1 0 0 / 0.08), 0 1px 2px oklch(0 0 0 / 0.4)}.chatcn-focus{}.chatcn-focus:focus-visible{outline: 2px solid var(--chatcn-accent); outline-offset: 2px;}.chatcn-spin{animation: chatcn-spin 0.8s linear infinite;}.chatcn-scroll{scrollbar-width: thin; scrollbar-color: var(--chatcn-scrollbar) transparent;}.chatcn-scroll:hover{scrollbar-color: var(--chatcn-scrollbar-hover) transparent;}.chatcn-scroll::-webkit-scrollbar{width: 10px; height: 10px;}.chatcn-scroll::-webkit-scrollbar-track, .chatcn-scroll::-webkit-scrollbar-corner{background: transparent;}.chatcn-scroll::-webkit-scrollbar-thumb{background-color: var(--chatcn-scrollbar); background-clip: content-box; border: 3px solid transparent; border-radius: 9999px;}.chatcn-scroll::-webkit-scrollbar-thumb:hover{background-color: var(--chatcn-scrollbar-hover);}@keyframes chatcn-spin { to { transform: rotate(360deg); } }@keyframes chatcn-swap { from { opacity: 0; filter: blur(2px); transform: scale(0.8); } }@keyframes chatcn-caret-blink { 50% { opacity: 0; } }@media (prefers-reduced-motion: reduce){:root{--chatcn-press-scale:1;--chatcn-press-scale-icon:1;--chatcn-enter-scale:1}}"
if (typeof document !== "undefined" && !document.getElementById("chatcn-tool-call")) {
  const style = document.createElement("style")
  style.id = "chatcn-tool-call"
  style.textContent = CHATCN_CSS
  document.head.appendChild(style)
}

/**
 * chatcn message contract.
 *
 * A structural mirror of AI SDK 7 `UIMessage` parts with no runtime import, so an AI SDK message
 * can be passed straight in while assistant-ui, LangGraph, AG-UI or a static mock can be adapted
 * to the same shape. A type test pins this file to the installed `ai` package.
 */

/** Lifecycle of a tool call, identical to AI SDK 7 tool part states. */
type ToolState =
  | "input-streaming"
  | "input-available"
  | "approval-requested"
  | "approval-responded"
  | "output-available"
  | "output-error"
  | "output-denied"

/** Human approval attached to a tool call. */
interface ChatcnApproval {
  id: string
  approved?: boolean
  /** Reason the user gave when responding (usually a denial). */
  reason?: string
  /** Reason the agent gave when asking. */
  requestReason?: string
}

/** A tool call: static (`tool-${name}`) or dynamic (`dynamic-tool` with `toolName`). */
type ChatcnToolPart = {
  type: `tool-${string}` | "dynamic-tool"
  toolCallId: string
  /** Present on `dynamic-tool` parts. Use `getToolName` to read the name of any tool part. */
  toolName?: string
  state: ToolState
  title?: string
  /** Partial while `input-streaming`, complete afterwards. */
  input?: unknown
  /** Raw input text received so far: a string while `input-streaming` (AI SDK types it loosely). */
  rawInput?: unknown
  output?: unknown
  errorText?: string
  approval?: ChatcnApproval
  providerExecuted?: boolean
  /** True while an `output-available` result is still being refined. */
  preliminary?: boolean
}

/** Tool state as shown in the UI: adds `cancelled` for calls left unfinished by a stop. */
export type ToolDisplayState = ToolState | "cancelled"

export interface ToolCallApprovalRequest {
  /** Approval id from the runtime, passed back to `onApprove` and `onDeny`. */
  id: string
  /** Why the agent wants to run this tool. Shown above the actions. */
  reason?: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

export type ApprovalScope = "once" | "always"

export interface ToolCallProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** Tool name from the model, for example `edit_file`. Picks a default icon and label. */
  name: string
  /** Human label. Defaults to a readable version of `name`. */
  title?: React.ReactNode
  /** Short context next to the title, set in mono. A path, a query or a command. */
  detail?: React.ReactNode
  /** Override the tool icon. */
  icon?: React.ReactNode
  state: ToolDisplayState
  /** Parsed tool input. */
  input?: unknown
  /** Raw input text while it streams. Parsed tolerantly so partial JSON renders as it arrives. */
  inputText?: string
  /** Tool output. Strings render as text, anything else as JSON. Pass a node for a custom view. */
  output?: unknown
  /** What the output copy button copies. Defaults to the output as text; elements are not copied. */
  outputCopyValue?: string
  /** Extra header content before the status label, such as a result count or a +12 -3 summary. */
  meta?: React.ReactNode
  /** Name used in "Always allow …". Defaults to the title with its first letter lowercased. */
  approvalTarget?: string
  /**
   * Replaces the header status label, for example "Blocked by policy" instead of "Failed".
   * A custom label is shown in the neutral tone; the red error tone is only for the default.
   */
  statusLabel?: React.ReactNode
  errorText?: React.ReactNode
  approval?: ToolCallApprovalRequest
  /** The approval decision, shown after the user responds. */
  decision?: { approved: boolean; scope?: ApprovalScope; reason?: string }
  onApprove?: (approvalId: string, scope: ApprovalScope) => void
  onDeny?: (approvalId: string, reason?: string) => void
  onRetry?: () => void
  /** Run time in ms, shown once the tool finishes. */
  durationMs?: number
  /** Epoch ms when the tool started. Drives the live elapsed counter while running. */
  startedAt?: number
  variant?: "card" | "inline"
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

/** True once a tool call will not change again. */
function isTerminalToolState(state: ToolDisplayState): boolean {
  return (
    state === "output-available" ||
    state === "output-error" ||
    state === "output-denied" ||
    state === "cancelled"
  )
}

/** Display state for a tool part; unfinished calls in a stopped response become `cancelled`. */
function getToolDisplayState(
  part: Pick<ChatcnToolPart, "state">,
  options?: { stopped?: boolean },
): ToolDisplayState {
  return options?.stopped && !isTerminalToolState(part.state) ? "cancelled" : part.state
}

/** Tool name for `tool-${name}` and `dynamic-tool` parts. */
function getToolName(part: Pick<ChatcnToolPart, "type" | "toolName">): string {
  if (part.type === "dynamic-tool") return part.toolName ?? ""
  return part.type.slice("tool-".length)
}

/* -------------------------------------------------------------------------------------------------
 * From a message part
 * -----------------------------------------------------------------------------------------------*/

/**
 * Maps a tool part (chatcn contract or AI SDK `UIMessage` part) to `ToolCall` props.
 * `<ToolCall {...toolCallPropsFromPart(part)} onApprove={...} />`
 */
export function toolCallPropsFromPart(
  part: ChatcnToolPart,
  options?: { stopped?: boolean },
): Pick<
  ToolCallProps,
  "name" | "state" | "input" | "inputText" | "output" | "errorText" | "approval" | "decision"
> &
  Partial<Pick<ToolCallProps, "title">> {
  const state = getToolDisplayState(part, options)
  const approval = part.approval
  return {
    name: getToolName(part),
    ...(part.title ? { title: part.title } : {}),
    state,
    input: part.input,
    inputText: typeof part.rawInput === "string" ? part.rawInput : undefined,
    output: part.output,
    errorText: part.errorText,
    approval:
      approval && state === "approval-requested"
        ? { id: approval.id, reason: approval.requestReason }
        : undefined,
    decision:
      approval && approval.approved !== undefined
        ? { approved: approval.approved, reason: approval.reason }
        : undefined,
  }
}

/* -------------------------------------------------------------------------------------------------
 * Helpers
 * -----------------------------------------------------------------------------------------------*/

const RUNNING: ToolDisplayState[] = ["input-streaming", "input-available", "approval-responded"]

function isRunning(state: ToolDisplayState, decision?: ToolCallProps["decision"]) {
  if (state === "approval-responded" && decision?.approved === false) return false
  return RUNNING.includes(state)
}

/** The kit's one spinner. 0.8 s per turn, slowed to 1.2 s under reduced motion. */
function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-slot="spinner"
      className={cn("chatcn-spin size-3.5 shrink-0", className)}
    >
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.5" />
      <path
        d="M8 1.75A6.25 6.25 0 0 1 14.25 8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

interface IconProps extends SVGAttributes<SVGSVGElement> {
  /** Width and height. Number means px. Default 24. */
  size?: number | string
  /** Stroke width in viewBox units (24 grid). Default 1.5. */
  strokeWidth?: number | string
  /** Keep the rendered stroke at `strokeWidth` px at any size. */
  absoluteStrokeWidth?: boolean
  /** Stroke color. Default currentColor. */
  color?: string
  /** Accessible name. Renders <title> and sets role="img"; without it the icon is aria-hidden. */
  title?: string
}

type Icon = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>

/** Shape elements an icon may contain. */
type IconElement = "path" | "circle" | "rect" | "ellipse" | "line" | "polyline" | "polygon"

/** An icon's drawing: a flat list of [element, attributes] pairs, lucide compatible. */
type IconNode = ReadonlyArray<readonly [IconElement, Readonly<Record<string, string>>]>

const toPascal = (name: string): string =>
  name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")

/**
 * Builds a React icon component from an icon node.
 * `name` is the kebab-case icon name, used for the class `chatcn-icon-<name>` and displayName.
 */
function createIcon(name: string, iconNode: IconNode): Icon {
  // biome-ignore lint/correctness/noComponentHookFactories: runs once per icon at module load
  const Component = forwardRef<SVGSVGElement, IconProps>(function ChatcnIcon(
    {
      size = 24,
      strokeWidth = 1.5,
      absoluteStrokeWidth = false,
      color = "currentColor",
      title,
      className,
      children,
      ...rest
    },
    ref,
  ) {
    const stroke = absoluteStrokeWidth
      ? (Number(strokeWidth) * 24) / Number.parseFloat(String(size))
      : strokeWidth
    const labelled = Boolean(title || rest["aria-label"] || rest["aria-labelledby"])
    return createElement(
      "svg",
      {
        ref,
        xmlns: "http://www.w3.org/2000/svg",
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: color,
        strokeWidth: stroke,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "data-slot": "icon",
        className: className
          ? `chatcn-icon chatcn-icon-${name} ${className}`
          : `chatcn-icon chatcn-icon-${name}`,
        ...(labelled ? { role: "img" } : { "aria-hidden": true }),
        ...rest,
      },
      title ? createElement("title", null, title) : null,
      ...iconNode.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs })),
      children,
    )
  })
  Component.displayName = `${toPascal(name)}Icon`
  return Component
}

const iconNode: IconNode = [
  ["path", {"d":"M6.25 14.5V8.25A1.75 1.75 0 0 1 8 6.5a1.75 1.75 0 0 1 1.75 1.75v3.25"}],
  ["path", {"d":"M9.75 11V6a1.75 1.75 0 0 1 1.75-1.75A1.75 1.75 0 0 1 13.25 6v5"}],
  ["path", {"d":"M13.25 11V7A1.75 1.75 0 0 1 15 5.25 1.75 1.75 0 0 1 16.75 7v4.5"}],
  ["path", {"d":"M16.75 12v-2a1.75 1.75 0 0 1 1.75-1.75A1.75 1.75 0 0 1 20.25 10v6.75a4.5 4.5 0 0 1-4.5 4.5H10.1a3 3 0 0 1-2.25-1.01l-4.32-4.89a1.25 1.25 0 0 1-.2-1.33l.02-.06a1.25 1.25 0 0 1 1.91-.48l.99.77"}],
]

const HandIcon: Icon = /* @__PURE__ */ createIcon("hand", iconNode)

const iconNode2: IconNode = [
  ["path", {"d":"M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0"}],
  ["path", {"d":"m9 9 6 6"}],
  ["path", {"d":"m15 9-6 6"}],
]

const CircleXIcon: Icon = /* @__PURE__ */ createIcon("circle-x", iconNode2)

const iconNode3: IconNode = [
  ["path", {"d":"M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0"}],
  ["path", {"d":"m7.76 7.76 8.48 8.48"}],
]

const BanIcon: Icon = /* @__PURE__ */ createIcon("ban", iconNode3)

const iconNode4: IconNode = [
  ["path", {"d":"M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0"}],
  ["path", {"d":"M10.75 8.75h2.5a2 2 0 0 1 2 2v2.5a2 2 0 0 1-2 2h-2.5a2 2 0 0 1-2-2v-2.5a2 2 0 0 1 2-2"}],
]

const CircleStopIcon: Icon = /* @__PURE__ */ createIcon("circle-stop", iconNode4)

/* -------------------------------------------------------------------------------------------------
 * Small parts
 * -----------------------------------------------------------------------------------------------*/

/** Status glyph. Swaps with a short blur crossfade so state changes read as one object changing. */
export function ToolCallStatus({
  state,
  decision,
  icon,
}: {
  state: ToolDisplayState
  decision?: ToolCallProps["decision"]
  icon: React.ReactNode
}) {
  let glyph: React.ReactNode = icon
  let key = "idle"
  let tone = "text-(color:--chatcn-fg-subtle)"

  if (isRunning(state, decision)) {
    glyph = <Spinner />
    key = "running"
    tone = "text-(color:--chatcn-blue)"
  } else if (state === "approval-requested") {
    glyph = <HandIcon />
    key = "approval"
    tone = "text-(color:--chatcn-amber)"
  } else if (state === "output-error") {
    glyph = <CircleXIcon />
    key = "error"
    tone = "text-(color:--chatcn-red)"
  } else if (
    state === "output-denied" ||
    (state === "approval-responded" && decision?.approved === false)
  ) {
    glyph = <BanIcon />
    key = "denied"
  } else if (state === "cancelled") {
    glyph = <CircleStopIcon />
    key = "cancelled"
  }

  return (
    <span
      data-slot="tool-call-status"
      className={cn("relative grid size-4 shrink-0 place-items-center [&_svg]:size-4", tone)}
    >
      <span
        key={key}
        className="grid place-items-center motion-safe:animate-[chatcn-swap_150ms_var(--chatcn-ease-out)]"
      >
        {glyph}
      </span>
    </span>
  )
}

export function ToolCallSection({
  label,
  action,
  children,
}: {
  label: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section data-slot="tool-call-section" className="flex flex-col gap-1.5">
      <div className="flex h-6 items-center justify-between">
        <h4 className="text-[0.75rem]/[1rem] text-(color:--chatcn-fg-subtle) font-medium">{label}</h4>
        {action}
      </div>
      {children}
    </section>
  )
}

type StreamingCaretStatus = "streaming" | "waiting" | "done"

interface StreamingCaretProps extends Omit<React.ComponentProps<"span">, "children"> {
  /**
   * `streaming` is solid, `waiting` blinks slowly, `done` removes the caret. Defaults to
   * `streaming`.
   */
  status?: StreamingCaretStatus
  /**
   * Pass the streamed text (or anything that changes with each token). While it keeps changing
   * the caret stays solid; once it holds still for `idleMs` the caret starts to blink.
   */
  activity?: unknown
  /** Quiet time before the caret switches to blinking. Defaults to 600 ms. */
  idleMs?: number
}

/**
 * The signature mark: a small rounded square that means "the model is writing here". It sits on
 * the text baseline at 0.55em, so it scales with whatever text it follows. Solid while tokens flow,
 * a slow 1.2 s blink only while waiting, gone when done. Static under reduced motion.
 */
function StreamingCaret({
  status = "streaming",
  activity,
  idleMs = 600,
  className,
  ...props
}: StreamingCaretProps) {
  const [idle, setIdle] = React.useState(false)
  const tracking = activity !== undefined && status === "streaming"

  React.useEffect(() => {
    if (!tracking) return
    setIdle(false)
    const id = window.setTimeout(() => setIdle(true), idleMs)
    return () => window.clearTimeout(id)
  }, [activity, tracking, idleMs])

  if (status === "done") return null
  const blinking = status === "waiting" || (tracking && idle)

  return (
    <span
      aria-hidden="true"
      data-slot="streaming-caret"
      data-caret-state={blinking ? "waiting" : "streaming"}
      className={cn(
        "bg-(color:--chatcn-accent) ms-0.5 inline-block size-[0.55em] translate-y-[0.04em] rounded-[0.12em] align-baseline forced-colors:bg-[CanvasText]",
        blinking &&
          "animate-[chatcn-caret-blink_1.2s_steps(1,end)_infinite] motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  )
}

export function ToolCallCode({
  children,
  streaming,
  className,
}: {
  children: React.ReactNode
  streaming?: boolean
  className?: string
}) {
  // Long input or output scrolls inside the box, so the box joins the tab order exactly when it
  // overflows: keyboard users can then scroll it, and short payloads add no extra tab stop.
  const ref = React.useRef<HTMLPreElement>(null)
  const [scrolls, setScrolls] = React.useState(false)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () =>
      setScrolls(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [])
  return (
    <pre
      ref={ref}
      data-slot="tool-call-code"
      tabIndex={scrolls ? 0 : undefined}
      className={cn(
        "rounded-(--chatcn-radius-md) bg-(color:--chatcn-inset) chatcn-scroll chatcn-focus max-h-72 overflow-auto px-3 py-2.5",
        "text-[0.75rem]/[1rem] text-(color:--chatcn-fg-muted) font-mono [overflow-wrap:anywhere] whitespace-pre-wrap",
        className,
      )}
    >
      <code>
        {children}
        {streaming ? <StreamingCaret /> : null}
      </code>
    </pre>
  )
}

type ButtonVariant = "solid" | "outline" | "ghost" | "subtle"

type ButtonSize = "xs" | "sm" | "md" | "lg" | "icon-xs" | "icon-sm" | "icon-md" | "icon-lg"

interface ButtonProps extends React.ComponentProps<"button"> {
  variant?: ButtonVariant
  size?: ButtonSize
}

const base = cn(
  "chatcn-focus inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none",
  "ease-(--chatcn-ease-standard) transition-[background-color,color,box-shadow,scale] duration-150",
  "active:scale-(--chatcn-press-scale) active:duration-100 disabled:pointer-events-none disabled:opacity-50",
  "[&_svg]:pointer-events-none [&_svg]:shrink-0",
)

const variants: Record<ButtonVariant, string> = {
  solid: "bg-(color:--chatcn-primary) text-(color:--chatcn-primary-fg) hover:bg-(color:--chatcn-primary-hover)",
  outline: "bg-(color:--chatcn-card) text-(color:--chatcn-fg) shadow-(--chatcn-shadow-xs) hover:bg-(color:--chatcn-fill-hover)",
  ghost: "text-(color:--chatcn-fg-muted) hover:bg-(color:--chatcn-fill-hover) hover:text-(color:--chatcn-fg)",
  subtle: "bg-(color:--chatcn-fill) text-(color:--chatcn-fg) hover:bg-(color:--chatcn-fill-hover)",
}

// Heights follow the control scale: 24, 28, 32, 36. Radii stay concentric inside 12 px surfaces.
const sizes: Record<ButtonSize, string> = {
  xs: "h-6 rounded-(--chatcn-radius-sm) px-2 text-[0.75rem]/[1rem] [&_svg]:size-3.5",
  sm: "h-7 rounded-(--chatcn-radius-sm) px-2.5 text-[0.8125rem]/[1.25rem] [&_svg]:size-3.5",
  md: "h-8 rounded-(--chatcn-radius-md) px-3 text-[0.875rem]/[1.25rem] tracking-[-0.003em] [&_svg]:size-4",
  lg: "h-9 rounded-(--chatcn-radius-md) px-3.5 text-[0.875rem]/[1.25rem] tracking-[-0.003em] [&_svg]:size-4",
  "icon-xs": "size-6 rounded-(--chatcn-radius-sm) active:scale-(--chatcn-press-scale-icon) [&_svg]:size-3.5",
  "icon-sm": "size-7 rounded-(--chatcn-radius-sm) active:scale-(--chatcn-press-scale-icon) [&_svg]:size-3.5",
  "icon-md": "size-8 rounded-(--chatcn-radius-md) active:scale-(--chatcn-press-scale-icon) [&_svg]:size-4",
  "icon-lg": "size-9 rounded-(--chatcn-radius-md) active:scale-(--chatcn-press-scale-icon) [&_svg]:size-4",
}

/** Class names for anything that should look like a button, such as a link. */
function buttonVariants({
  variant = "ghost",
  size = "md",
}: {
  variant?: ButtonVariant
  size?: ButtonSize
} = {}) {
  return cn(base, variants[variant], sizes[size])
}

function Button({
  variant = "ghost",
  size = "md",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      data-slot="button"
      data-variant={variant}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

const iconNode5: IconNode = [
  ["path", {"d":"m4.5 12.75 3.23 3.23a2.5 2.5 0 0 0 3.54 0l8.48-8.48"}],
]

const CheckIcon: Icon = /* @__PURE__ */ createIcon("check", iconNode5)

/* -------------------------------------------------------------------------------------------------
 * Approval
 * -----------------------------------------------------------------------------------------------*/

export function ToolCallApproval({
  approval,
  toolLabel,
  onApprove,
  onDeny,
  inline,
}: {
  /** Inline rows continue the body's guide line, so the reason and actions share its left edge. */
  inline?: boolean
  approval: ToolCallApprovalRequest
  toolLabel: string
  onApprove?: ToolCallProps["onApprove"]
  onDeny?: ToolCallProps["onDeny"]
}) {
  const [always, setAlways] = React.useState(false)
  const [denying, setDenying] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const inputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (denying) inputRef.current?.focus({ preventScroll: true })
  }, [denying])

  return (
    <div
      data-slot="tool-call-approval"
      className={cn(
        "flex flex-col gap-2",
        inline
          ? "border-(color:--chatcn-border) ms-[15.5px] mb-2 border-s ps-[17.5px] pt-3"
          : "border-(color:--chatcn-border)/70 border-t p-1.5 pl-3.5",
      )}
    >
      {approval.reason ? (
        <p
          className={cn(
            "text-[0.8125rem]/[1.25rem] text-(color:--chatcn-fg-muted) pr-2 text-pretty",
            !inline && "pt-1.5",
          )}
        >
          {approval.reason}
        </p>
      ) : null}

      {denying ? (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            onDeny?.(approval.id, reason.trim() || undefined)
          }}
        >
          <input
            ref={inputRef}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation()
                setDenying(false)
              }
            }}
            placeholder="Tell the agent what to do instead…"
            aria-label="Reason for denying"
            className={cn(
              "rounded-(--chatcn-radius-sm) text-[0.8125rem]/[1.25rem] text-(color:--chatcn-fg) h-7 min-w-0 flex-1 bg-transparent px-1",
              "placeholder:text-(color:--chatcn-fg-subtle) focus:outline-none",
            )}
          />
          <Button size="sm" onClick={() => setDenying(false)}>
            Back
          </Button>
          <Button type="submit" size="sm" variant="solid">
            Deny
          </Button>
        </form>
      ) : (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            role="switch"
            aria-checked={always}
            onClick={() => setAlways((v) => !v)}
            className={cn(
              "chatcn-focus group/always rounded-(--chatcn-radius-sm) mr-auto inline-flex h-7 min-w-0 items-center gap-2 pr-2",
              "text-[0.8125rem]/[1.25rem] text-(color:--chatcn-fg-muted) hover:text-(color:--chatcn-fg) transition-colors duration-150",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid size-3.5 shrink-0 place-items-center rounded-[4px] shadow-[inset_0_0_0_1px_var(--chatcn-border-strong)]",
                "ease-(--chatcn-ease-out) transition-[background-color,box-shadow] duration-150 [&_svg]:size-3",
                always && "bg-(color:--chatcn-accent) text-(color:--chatcn-accent-fg) shadow-none",
              )}
            >
              <CheckIcon
                strokeWidth={2}
                className={cn(
                  "ease-(--chatcn-ease-out) transition-[opacity,scale] duration-150",
                  always ? "scale-100 opacity-100" : "scale-50 opacity-0",
                )}
              />
            </span>
            <span className="truncate">Always allow {toolLabel}</span>
          </button>
          <Button size="sm" onClick={() => setDenying(true)}>
            Deny
          </Button>
          <Button
            size="sm"
            variant="solid"
            onClick={() => onApprove?.(approval.id, always ? "always" : "once")}
          >
            Allow
          </Button>
        </div>
      )}
    </div>
  )
}

function humanize(name: string) {
  const words = name
    .replace(/^tool-/, "")
    .replace(/[_-]+/g, " ")
    .trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Measures run time itself when the caller passes no timing, so durations show up for free. */
function useAutoTiming(running: boolean, done: boolean) {
  const [startedAt, setStartedAt] = React.useState<number>()
  const [durationMs, setDurationMs] = React.useState<number>()
  React.useEffect(() => {
    if (running && startedAt === undefined) setStartedAt(Date.now())
    if (done && startedAt !== undefined && durationMs === undefined)
      setDurationMs(Date.now() - startedAt)
  }, [running, done, startedAt, durationMs])
  return { startedAt, durationMs }
}

function useElapsed(startedAt: number | undefined, active: boolean) {
  // Starts empty and reads the clock after mount: a render must not read it (Next.js prerender).
  const [now, setNow] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (!active || startedAt === undefined) return
    setNow(Date.now())
    // Ticks once per second: a counter that changes faster only adds noise.
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [active, startedAt])
  if (!active || startedAt === undefined) return undefined
  return Math.max(0, (now ?? startedAt) - startedAt)
}

/**
 * Tolerant JSON parser for streaming tool input.
 *
 * Parses as much of a truncated JSON document as possible: unterminated strings keep their text,
 * open objects and arrays are closed, partial literals (`tr`, `nul`) are completed, partial numbers
 * (`12.`, `3e`) are trimmed and trailing commas are ignored. Keys without a value are dropped.
 * Single pass, no eval, no dependencies.
 */

/** Result of `parsePartialJson`. */
interface PartialJsonResult {
  /** Best-effort value, `undefined` when nothing could be parsed yet. */
  value: unknown
  /** True when the text held one finished JSON value (trailing commas tolerated). */
  complete: boolean
}

const NONE = Symbol("none")

type Parsed = unknown | typeof NONE

const LITERALS: Record<string, [string, unknown]> = {
  t: ["true", true],
  f: ["false", false],
  n: ["null", null],
}

const ESCAPES: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
}

const NUMBER_CHAR = /[-+.eE0-9]/

class Parser {
  i = 0
  /** Set when input ran out or a syntax error was hit; unwinds every open container. */
  stopped = false

  readonly s: string

  constructor(s: string) {
    this.s = s
  }

  ws(): void {
    const s = this.s
    while (this.i < s.length) {
      const c = s.charCodeAt(this.i)
      if (c !== 32 && c !== 10 && c !== 13 && c !== 9) return
      this.i++
    }
  }

  value(): Parsed {
    this.ws()
    const c = this.s[this.i]
    if (c === undefined) return this.stop()
    if (c === "{") return this.object()
    if (c === "[") return this.array()
    if (c === '"') return this.string()
    if (c === "-" || (c >= "0" && c <= "9")) return this.number()
    if (c in LITERALS) return this.literal(c)
    return this.stop()
  }

  stop(): typeof NONE {
    this.stopped = true
    return NONE
  }

  object(): Record<string, unknown> {
    const obj: Record<string, unknown> = {}
    this.i++
    while (true) {
      this.ws()
      const c = this.s[this.i]
      if (c === "}") {
        this.i++
        return obj
      }
      if (c === ",") {
        this.i++
        continue
      }
      if (c !== '"') {
        this.stop()
        return obj
      }
      const key = this.string()
      if (this.stopped) return obj
      this.ws()
      if (this.s[this.i] !== ":") {
        this.stop()
        return obj
      }
      this.i++
      const v = this.value()
      if (v !== NONE) {
        // defineProperty keeps a "__proto__" key from replacing the prototype.
        Object.defineProperty(obj, key, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true,
        })
      }
      if (this.stopped) return obj
      this.ws()
      const next = this.s[this.i]
      if (next === ",") this.i++
      else if (next !== "}") {
        this.stop()
        return obj
      }
    }
  }

  array(): unknown[] {
    const arr: unknown[] = []
    this.i++
    while (true) {
      this.ws()
      const c = this.s[this.i]
      if (c === "]") {
        this.i++
        return arr
      }
      if (c === ",") {
        this.i++
        continue
      }
      const v = this.value()
      if (v !== NONE) arr.push(v)
      if (this.stopped) return arr
      this.ws()
      const next = this.s[this.i]
      if (next === ",") this.i++
      else if (next !== "]") {
        this.stop()
        return arr
      }
    }
  }

  string(): string {
    const s = this.s
    let out = ""
    let start = ++this.i
    while (this.i < s.length) {
      const c = s[this.i]
      if (c === '"') {
        out += s.slice(start, this.i++)
        return out
      }
      if (c !== "\\") {
        this.i++
        continue
      }
      out += s.slice(start, this.i)
      start = this.i
      const e = s[this.i + 1]
      if (e === undefined) break
      if (e === "u") {
        const hex = s.slice(this.i + 2, this.i + 6)
        if (hex.length < 4) break
        const code = Number.parseInt(hex, 16)
        out += Number.isNaN(code) ? hex : String.fromCharCode(code)
        this.i += 6
      } else {
        out += ESCAPES[e] ?? e
        this.i += 2
      }
      start = this.i
    }
    // Ran out of input inside the string. A partial escape (start sits on it) is dropped.
    if (s[start] !== "\\") out += s.slice(start)
    this.stopped = true
    const last = out.charCodeAt(out.length - 1)
    return last >= 0xd800 && last <= 0xdbff ? out.slice(0, -1) : out
  }

  number(): Parsed {
    const s = this.s
    const start = this.i
    while (this.i < s.length && NUMBER_CHAR.test(s[this.i] as string)) this.i++
    const token = s.slice(start, this.i)
    // Trim a dangling sign, dot or exponent left by truncation (`12.`, `3e`, `-`).
    const trimmed = token.replace(/[-+.eE]+$/, "")
    if (trimmed !== token) this.stopped = true
    const n = Number(trimmed)
    return trimmed === "" || Number.isNaN(n) ? this.stop() : n
  }

  literal(first: string): Parsed {
    const [word, value] = LITERALS[first] as [string, unknown]
    const rest = this.s.slice(this.i, this.i + word.length)
    if (rest === word) {
      this.i += word.length
      return value
    }
    if (this.i + rest.length === this.s.length && word.startsWith(rest)) {
      this.i += rest.length
      this.stopped = true
      return value
    }
    return this.stop()
  }
}

/** Parse possibly truncated JSON, returning the best-effort value and whether it was complete. */
function parsePartialJson(text: string): PartialJsonResult {
  const p = new Parser(text)
  const v = p.value()
  if (!p.stopped) p.ws()
  return { value: v === NONE ? undefined : v, complete: !p.stopped && p.i === text.length }
}

const NBSP = "\u00a0"

/** A minute and up: "4 m 12 s", then "2 h 5 m", then "3 d 4 h", never "1 m 60 s". */
function formatLong(seconds: number) {
  const t = Math.round(seconds)
  if (t < 3600) return `${Math.floor(t / 60)}${NBSP}m ${t % 60}${NBSP}s`
  const h = Math.floor(t / 3600)
  if (h < 24) return `${h}${NBSP}h ${Math.floor((t % 3600) / 60)}${NBSP}m`
  return `${Math.floor(h / 24)}${NBSP}d ${h % 24}${NBSP}h`
}

/**
 * Final durations keep a decimal under 10 s. Live counters (`precise: false`) tick in whole
 * seconds, so the figure turns over once a second and never shows a frozen ".0".
 */
function formatDuration(ms: number, precise = true) {
  if (precise && ms < 1000) return `${Math.max(1, Math.round(ms))}${NBSP}ms`
  const s = ms / 1000
  if (precise && s < 10) return `${s.toFixed(1)}${NBSP}s`
  if (s < 60) return `${precise ? Math.round(s) : Math.floor(s)}${NBSP}s`
  return formatLong(precise ? s : Math.floor(s))
}

function statusLabel(props: {
  state: ToolDisplayState
  decision?: ToolCallProps["decision"]
  durationMs?: number
  elapsed?: number
}) {
  const { state, decision, durationMs, elapsed } = props
  switch (state) {
    case "input-streaming":
    case "input-available":
      return elapsed !== undefined && elapsed >= 1000 ? formatDuration(elapsed, false) : "Running"
    case "approval-requested":
      return "Needs approval"
    case "approval-responded":
      if (decision?.approved === false) return "Denied"
      return elapsed !== undefined && elapsed >= 1000 ? formatDuration(elapsed, false) : "Running"
    case "output-available":
      return durationMs !== undefined ? formatDuration(durationMs) : "Done"
    case "output-error":
      return "Failed"
    case "output-denied":
      return "Denied"
    case "cancelled":
      return "Cancelled"
  }
}

const DETAIL_KEYS = [
  "path",
  "file",
  "filePath",
  "query",
  "command",
  "cmd",
  "url",
  "pattern",
  "name",
]

function detailFrom(input: unknown): string | undefined {
  if (!input || typeof input !== "object") return undefined
  for (const key of DETAIL_KEYS) {
    const value = (input as Record<string, unknown>)[key]
    if (typeof value === "string" && value.length > 0) return value
  }
  return undefined
}

const iconNode6: IconNode = [
  ["path", {"d":"M4 10.75a6.75 6.75 0 1 0 13.5 0 6.75 6.75 0 1 0-13.5 0"}],
  ["path", {"d":"m15.75 15.75 4.5 4.5"}],
  ["path", {"d":"M10.75 6.25C12 7.5 12.5 9 12.5 10.75s-.5 3.25-1.75 4.5"}],
  ["path", {"d":"M10.75 6.25C9.5 7.5 9 9 9 10.75s.5 3.25 1.75 4.5"}],
  ["path", {"d":"M6.5 10.75H15"}],
]

const WebSearchIcon: Icon = /* @__PURE__ */ createIcon("web-search", iconNode6)

const iconNode7: IconNode = [
  ["path", {"d":"M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0"}],
  ["path", {"d":"M12.72 3.8a11.9 11.9 0 0 1 0 16.4 1 1 0 0 1-1.44 0 11.9 11.9 0 0 1 0-16.4 1 1 0 0 1 1.44 0"}],
  ["path", {"d":"M3 12h2.25"}],
  ["path", {"d":"M10.75 12h2.5"}],
  ["path", {"d":"M18.75 12H21"}],
]

const GlobeIcon: Icon = /* @__PURE__ */ createIcon("globe", iconNode7)

const iconNode8: IconNode = [
  ["path", {"d":"M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3"}],
  ["path", {"d":"m7.5 8.75 1.87 1.87a1.25 1.25 0 0 1 0 1.76L7.5 14.25"}],
  ["path", {"d":"M12.5 15.25h4"}],
]

const SquareTerminalIcon: Icon = /* @__PURE__ */ createIcon("square-terminal", iconNode8)

const iconNode9: IconNode = [
  ["path", {"d":"m3.79 18.63.87-2.6a1.5 1.5 0 0 1 .36-.58l9.65-9.65a2.5 2.5 0 0 1 3.53 0 2.5 2.5 0 0 1 0 3.53l-9.65 9.65a1.5 1.5 0 0 1-.58.36l-2.6.87a1.25 1.25 0 0 1-1.58-1.58"}],
  ["path", {"d":"m13.25 7.21 3.54 3.54"}],
]

const PencilIcon: Icon = /* @__PURE__ */ createIcon("pencil", iconNode9)

const iconNode10: IconNode = [
  ["path", {"d":"M7 2.5h5.88a1.5 1.5 0 0 1 1.06.44l5.12 5.12a1.5 1.5 0 0 1 .44 1.06V19a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 19V5A2.5 2.5 0 0 1 7 2.5"}],
  ["path", {"d":"M13.5 3.25v3.5a1.75 1.75 0 0 0 1.75 1.75h3.5"}],
  ["path", {"d":"M8.25 12.5h7.5"}],
  ["path", {"d":"M8.25 16.5h7.5"}],
  ["path", {"d":"M8.25 8.5H10"}],
]

const FileTextIcon: Icon = /* @__PURE__ */ createIcon("file-text", iconNode10)

const iconNode11: IconNode = [
  ["path", {"d":"M7.5 8.5h9A1.5 1.5 0 0 1 18 10v1a6 6 0 0 1-6 6 6 6 0 0 1-6-6v-1a1.5 1.5 0 0 1 1.5-1.5"}],
  ["path", {"d":"M9.5 2.75V5.5"}],
  ["path", {"d":"M14.5 2.75V5.5"}],
  ["path", {"d":"M12 17v4.25"}],
]

const PlugIcon: Icon = /* @__PURE__ */ createIcon("plug", iconNode11)

const iconNode12: IconNode = [
  ["path", {"d":"M19.76 6.79a5.25 5.25 0 0 1-7.16 6.88l-6.22 6.21a1.6 1.6 0 0 1-2.26-2.26l6.21-6.22a5.25 5.25 0 0 1 6.88-7.16l-2.42 2.43 2.54 2.54Z"}],
]

const ToolIcon: Icon = /* @__PURE__ */ createIcon("tool", iconNode12)

function iconFor(name: string) {
  const n = name.toLowerCase()
  if (/search|query|lookup/.test(n) && /web|internet|google|bing/.test(n)) return <WebSearchIcon />
  if (/fetch|browse|url|http/.test(n)) return <GlobeIcon />
  if (/bash|shell|command|terminal|exec|run/.test(n)) return <SquareTerminalIcon />
  if (/edit|write|patch|replace|create/.test(n)) return <PencilIcon />
  if (/read|open|view|cat|file/.test(n)) return <FileTextIcon />
  if (/search|grep|glob|find/.test(n)) return <WebSearchIcon />
  if (/mcp|connector|plugin/.test(n)) return <PlugIcon />
  return <ToolIcon />
}

const iconNode13: IconNode = [
  ["path", {"d":"m6 9.25 4.23 4.23a2.5 2.5 0 0 0 3.54 0L18 9.25"}],
]

const ChevronDownIcon: Icon = /* @__PURE__ */ createIcon("chevron-down", iconNode13)

interface CopyButtonProps extends Omit<ButtonProps, "value" | "onCopy"> {
  value: string | (() => string)
  label?: string
  onCopy?: (value: string) => void
}

const iconNode14: IconNode = [
  ["path", {"d":"M11.5 9h7a2.5 2.5 0 0 1 2.5 2.5v7a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 9 18.5v-7A2.5 2.5 0 0 1 11.5 9"}],
  ["path", {"d":"M6 15h-.5A2.5 2.5 0 0 1 3 12.5v-7A2.5 2.5 0 0 1 5.5 3h7A2.5 2.5 0 0 1 15 5.5V6"}],
]

const CopyIcon: Icon = /* @__PURE__ */ createIcon("copy", iconNode14)

/** Copy swaps to a check with a 150 ms blur crossfade, holds for 1.5 s and announces itself. */
export function CopyButton({
  value,
  label = "Copy",
  onCopy,
  onClick,
  children,
  size = "icon-sm",
  className,
  ...props
}: CopyButtonProps) {
  // A counter, not a flag: copying again while the check shows restarts the 1.5 s hold.
  const [copies, setCopies] = React.useState(0)
  const [copied, setCopied] = React.useState(false)
  React.useEffect(() => {
    if (!copies) return
    setCopied(true)
    const id = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(id)
  }, [copies])

  // Reduced motion keeps the crossfade and drops the scale and blur.
  const layer = cn(
    "ease-(--chatcn-ease-out) absolute transition-[opacity,scale,filter] duration-150",
    "motion-reduce:scale-100 motion-reduce:blur-none motion-reduce:transition-opacity",
  )
  return (
    <Button
      {...props}
      size={size}
      aria-label={children ? undefined : copied ? "Copied" : label}
      onClick={(event) => {
        // Compose with handlers injected by wrappers such as Tooltip instead of replacing them.
        onClick?.(event)
        if (event.defaultPrevented) return
        const text = typeof value === "function" ? value() : value
        navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopies((n) => n + 1)
            onCopy?.(text)
          })
          // Clipboard access can be denied (insecure context, permissions). Stay quiet and unchanged.
          .catch(() => {})
      }}
      className={cn("relative", className)}
    >
      {children ? (
        <>
          <span className="relative grid size-3.5 place-items-center">
            <CopyIcon
              className={cn(
                layer,
                copied ? "scale-75 opacity-0 blur-[2px]" : "scale-100 opacity-100",
              )}
            />
            <CheckIcon
              className={cn(
                layer,
                copied ? "scale-100 opacity-100" : "scale-75 opacity-0 blur-[2px]",
              )}
            />
          </span>
          {children}
        </>
      ) : null}
      {children ? null : (
        <>
          <CopyIcon
            className={cn(
              layer,
              copied ? "scale-75 opacity-0 blur-[2px]" : "scale-100 opacity-100",
            )}
          />
          <CheckIcon
            className={cn(
              layer,
              copied ? "scale-100 opacity-100" : "scale-75 opacity-0 blur-[2px]",
            )}
          />
        </>
      )}
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </Button>
  )
}

function stringify(value: unknown) {
  if (typeof value === "string") return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

/* -------------------------------------------------------------------------------------------------
 * JSON view: monochrome, weight and gray only.
 * -----------------------------------------------------------------------------------------------*/

function JsonValue({ value, depth }: { value: unknown; depth: number }): React.ReactNode {
  const pad = "  ".repeat(depth + 1)
  const close = "  ".repeat(depth)

  if (value === null) return <span className="text-(color:--chatcn-fg-subtle)">null</span>
  if (typeof value === "string") {
    return <span className="text-(color:--chatcn-fg)">{JSON.stringify(value)}</span>
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return <span className="text-(color:--chatcn-fg) font-medium">{String(value)}</span>
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-(color:--chatcn-fg-subtle)">[]</span>
    return (
      <>
        <span className="text-(color:--chatcn-fg-subtle)">[</span>
        {"\n"}
        {value.map((item, i) => (
          <React.Fragment key={i}>
            {pad}
            <JsonValue value={item} depth={depth + 1} />
            {i < value.length - 1 ? <span className="text-(color:--chatcn-fg-subtle)">,</span> : null}
            {"\n"}
          </React.Fragment>
        ))}
        {close}
        <span className="text-(color:--chatcn-fg-subtle)">]</span>
      </>
    )
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.length === 0) return <span className="text-(color:--chatcn-fg-subtle)">{"{}"}</span>
    return (
      <>
        <span className="text-(color:--chatcn-fg-subtle)">{"{"}</span>
        {"\n"}
        {entries.map(([k, v], i) => (
          <React.Fragment key={k}>
            {pad}
            <span className="text-(color:--chatcn-fg-muted)">{JSON.stringify(k)}</span>
            <span className="text-(color:--chatcn-fg-subtle)">: </span>
            <JsonValue value={v} depth={depth + 1} />
            {i < entries.length - 1 ? <span className="text-(color:--chatcn-fg-subtle)">,</span> : null}
            {"\n"}
          </React.Fragment>
        ))}
        {close}
        <span className="text-(color:--chatcn-fg-subtle)">{"}"}</span>
      </>
    )
  }
  return <span className="text-(color:--chatcn-fg)">{String(value)}</span>
}

const iconNode15: IconNode = [
  ["path", {"d":"M5.49 17.46A8.5 8.5 0 1 0 6.54 5.49"}],
  ["path", {"d":"m8.21 8.65-2.94-.26a2 2 0 0 1-1.82-2.16l.26-2.94"}],
]

const RotateCcwIcon: Icon = /* @__PURE__ */ createIcon("rotate-ccw", iconNode15)

/* -------------------------------------------------------------------------------------------------
 * ToolCall
 * -----------------------------------------------------------------------------------------------*/

export function ToolCall({
  name,
  title,
  detail,
  icon,
  state,
  input,
  inputText,
  output,
  outputCopyValue,
  meta: metaSlot,
  approvalTarget,
  statusLabel: statusLabelProp,
  errorText,
  approval,
  decision,
  onApprove,
  onDeny,
  onRetry,
  durationMs,
  startedAt,
  variant = "card",
  open: openProp,
  defaultOpen,
  onOpenChange,
  className,
  children,
  ...props
}: ToolCallProps) {
  const label = typeof title === "string" ? title : humanize(name)
  // Lowercase only the first letter, so "Edit file" reads "edit file" but "GitHub search" keeps its case.
  const target =
    approvalTarget ??
    (/^[A-Z][a-z]*(\s|$)/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label)
  const running = isRunning(state, decision)
  const auto = useAutoTiming(running, state === "output-available")
  const elapsed = useElapsed(startedAt ?? auto.startedAt, running)

  // Uncontrolled open state opens itself when the tool needs the user: approval or failure.
  const [openState, setOpenState] = React.useState(
    defaultOpen ?? (state === "approval-requested" || state === "output-error"),
  )
  const open = openProp ?? openState
  const prevState = React.useRef(state)
  React.useEffect(() => {
    if (prevState.current === state) return
    prevState.current = state
    if (openProp === undefined && (state === "approval-requested" || state === "output-error")) {
      setOpenState(true)
    }
  }, [state, openProp])

  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next)
    onOpenChange?.(next)
  }

  const streamingInput = state === "input-streaming"
  const shownInput = React.useMemo(() => {
    if (streamingInput && inputText !== undefined) return parsePartialJson(inputText).value
    return input
  }, [streamingInput, inputText, input])

  const hasInput = shownInput !== undefined && shownInput !== null
  const hasOutput = state === "output-available" && output !== undefined
  const statusText = statusLabel({
    state,
    decision,
    durationMs: durationMs ?? auto.durationMs,
    elapsed,
  })
  const shownDetail = detail ?? detailFrom(shownInput)
  const isCard = variant === "card"

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      render={<div />}
      data-slot="tool-call"
      data-tool-state={state}
      data-variant={variant}
      className={cn(
        "group/tool-call text-[0.875rem]/[1.25rem] tracking-[-0.003em] text-(color:--chatcn-fg)",
        isCard && "rounded-(--chatcn-radius-lg) bg-(color:--chatcn-card) shadow-(--chatcn-shadow-sm) overflow-hidden",
        className,
      )}
      {...props}
    >
      <Collapsible.Trigger
        className={cn(
          "flex w-full min-w-0 items-center gap-2.5 text-left outline-none select-none",
          "ease-(--chatcn-ease-standard) transition-colors duration-150",
          "focus-visible:outline-(color:--chatcn-accent) focus-visible:outline-2 focus-visible:-outline-offset-2",
          isCard
            ? "hover:bg-(color:--chatcn-alpha-100) h-10 px-3.5 pointer-coarse:h-11"
            : "rounded-(--chatcn-radius-md) hover:bg-(color:--chatcn-fill-hover) h-8 px-2 pointer-coarse:h-11",
        )}
      >
        <ToolCallStatus state={state} decision={decision} icon={icon ?? iconFor(name)} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="shrink-0 font-medium">{title ?? label}</span>
          {shownDetail ? (
            <span className="text-[0.75rem]/[1rem] text-(color:--chatcn-fg-subtle) truncate font-mono">
              {shownDetail}
            </span>
          ) : null}
        </span>
        {metaSlot ? (
          <span className="text-[0.75rem]/[1rem] text-(color:--chatcn-fg-subtle) shrink-0 tabular-nums">
            {metaSlot}
          </span>
        ) : null}
        <span
          aria-live="polite"
          className={cn(
            "text-[0.75rem]/[1rem] shrink-0 tabular-nums",
            state === "output-error" && statusLabelProp === undefined
              ? "text-(color:--chatcn-red)"
              : "text-(color:--chatcn-fg-subtle)",
          )}
        >
          {statusLabelProp ?? statusText}
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            "text-(color:--chatcn-fg-subtle) ease-(--chatcn-ease-out) size-4 shrink-0 transition-transform duration-200",
            "group-data-[open]/tool-call:rotate-180 motion-reduce:transition-none",
          )}
        />
      </Collapsible.Trigger>

      <Collapsible.Panel
        className={cn(
          "h-(--collapsible-panel-height) overflow-hidden",
          // Height is the one layout property we animate: Base UI measures it, and it stays
          // short. During streaming the panel is `auto`, so content grows without a transition.
          "ease-(--chatcn-ease-out) transition-[height,opacity] duration-200 motion-reduce:transition-none",
          "data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0",
        )}
      >
        <div
          className={cn(
            "flex flex-col gap-3",
            isCard
              ? "px-3.5 pt-1 pb-3.5"
              : cn(
                  "border-(color:--chatcn-border) ms-[15.5px] mt-1 border-s ps-[17.5px] pt-1",
                  // An approval below continues the same guide line without a break.
                  state === "approval-requested" && approval ? "mb-0" : "mb-2",
                ),
          )}
        >
          {children ?? (
            <>
              {hasInput ? (
                <ToolCallSection
                  label="Input"
                  action={
                    streamingInput ? null : (
                      <CopyButton
                        size="icon-xs"
                        value={() => stringify(shownInput)}
                        label="Copy input"
                      />
                    )
                  }
                >
                  <ToolCallCode streaming={streamingInput}>
                    {typeof shownInput === "string" ? (
                      shownInput
                    ) : (
                      <JsonValue value={shownInput} depth={0} />
                    )}
                  </ToolCallCode>
                </ToolCallSection>
              ) : streamingInput ? (
                <ToolCallSection label="Input">
                  <ToolCallCode streaming>{""}</ToolCallCode>
                </ToolCallSection>
              ) : null}

              {hasOutput ? (
                <ToolCallSection
                  label="Output"
                  action={
                    outputCopyValue !== undefined || !React.isValidElement(output) ? (
                      <CopyButton
                        size="icon-xs"
                        value={() => outputCopyValue ?? stringify(output)}
                        label="Copy output"
                      />
                    ) : null
                  }
                >
                  {React.isValidElement(output) ? (
                    output
                  ) : (
                    <ToolCallCode>
                      {typeof output === "string" ? output : <JsonValue value={output} depth={0} />}
                    </ToolCallCode>
                  )}
                </ToolCallSection>
              ) : null}

              {state === "output-error" ? (
                <ToolCallSection
                  label="Error"
                  action={
                    onRetry ? (
                      <Button size="xs" onClick={onRetry}>
                        <RotateCcwIcon />
                        Retry
                      </Button>
                    ) : null
                  }
                >
                  <ToolCallCode className="text-(color:--chatcn-fg)">
                    {errorText ?? "The tool failed without a message."}
                  </ToolCallCode>
                </ToolCallSection>
              ) : null}

              {decision ? (
                <p className="text-[0.75rem]/[1rem] text-(color:--chatcn-fg-subtle)">
                  {decision.approved
                    ? decision.scope === "always"
                      ? `Always allowed for ${target}`
                      : "Allowed once"
                    : decision.reason
                      ? `Denied: ${decision.reason}`
                      : "Denied"}
                </p>
              ) : null}
            </>
          )}
        </div>
      </Collapsible.Panel>

      {state === "approval-requested" && approval ? (
        <ToolCallApproval
          inline={!isCard}
          approval={approval}
          toolLabel={target}
          onApprove={onApprove}
          onDeny={onDeny}
        />
      ) : null}
    </Collapsible.Root>
  )
}

export default ToolCall
