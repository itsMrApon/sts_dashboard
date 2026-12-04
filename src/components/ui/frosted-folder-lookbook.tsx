"use client"

import * as React from "react"

/* Frosted Folder Lookbook: a translucent plastic document folder on a dark table. It turns
   toward the pointer, a sheen crosses the plastic and the clips catch the light. Hovering
   lifts the sheets inside. Opening it pulls the binder clip off, swings the cover round its
   spine until it lands, and slides the sheets out over the table; closing puts it all back.

   Adapted for sts-ai: a sheet can carry its own art instead of a photo, an ink stamp and its
   own controls, so the four sheets can be tasks; the plastic takes its colour from `tint`. */

export type FolderSheet = {
  /** Portrait photo, about 3:4. Ignored when `media` is given. */
  image?: string
  alt?: string
  /** Drawn in the photo area instead of an image, e.g. art for a task. */
  media?: React.ReactNode
  /** Small caps label, e.g. "Move 01". */
  code?: string
  title: string
  detail?: string
  /** Ink stamp across the sheet, e.g. "Done". */
  stamp?: string
  /** Controls under the caption. Only reachable while the folder is open. */
  actions?: React.ReactNode
  /** Replaces the photo, caption and controls with your own card, edge to edge. */
  content?: React.ReactNode
  /** Card colour behind `content`. Defaults to the paper colour. */
  surface?: string
}

export type FrostedFolderLookbookProps = {
  /** Cover title, set in spaced capitals. */
  title?: string
  subtitle?: string
  /** Third cover line, e.g. a date. */
  line?: string
  /** Small line at the bottom-left of the cover. */
  footer?: string
  /** Liquid chrome wordmark at the bottom-right of the cover. Keep it short. */
  wordmark?: string
  /** The sheets inside; the first four are used. */
  sheets?: FolderSheet[]
  /** Sheet height / width. Portrait photos suit 1.36; text cards read better squarer or wide.
   *  A function gets the stage width, so sheets can be wide on big screens and taller on phones;
   *  keep it stable (defined outside the render). */
  sheetRatio?: number | ((stageWidth: number) => number)
  /** Where the closed folder rests on wide stages (860px+). "end" keeps it at the right, leaving the
   *  left free for other content; it glides to the centre as it opens, so the sheets still spread
   *  across the whole stage. */
  closedSide?: "center" | "end"
  /** Stages narrower than this get the phone layout (one sheet at a time when `swipeOnPhones`). */
  compactBelow?: number
  /** Wider stages lay the sheets out in this many columns, sized by the stage rather than by the
   *  folder (they shrink to fit while inside it). Leave unset to keep one row capped by the folder. */
  wideColumns?: number
  /** Phones: show one sheet at a time, full size, and swipe (or use the arrow keys / dots) for the
   *  next, instead of shrinking all of them into a 2 x 2 grid. */
  swipeOnPhones?: boolean
  /** Show the "open" line under the closed folder. Off: the folder itself is the only way in
   *  (it is still a keyboard button labelled `openLabel`); the "close" line still shows once open. */
  openHint?: boolean
  openLabel?: string
  closeLabel?: string
  /** Plastic colour. */
  tint?: string
  /** Sheet paper colour. */
  paper?: string
  /** Stage colour; "transparent" lets the page show through. */
  background?: string
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  height?: string
  className?: string
}

// #region geometry
/* Pure layout and motion maths: no DOM. The scene is a flat lay seen from above, so nothing "falls":
   things slide on the table, swing on the spine and settle on springs. step() advances the springs,
   pose() turns their state into positions. */
const ASPECT = 0.75
const SPINE = 0.07
const HINT_H = 26
const PRINT_RATIO = 1.36
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/* Blank pages that stay in the folder: centre offset, size (fractions of the folder) and angle. */
const PAPER = [
  { dx: 0.05, dy: -0.04, w: 0.9, h: 0.955, r: -1.6 },
  { dx: 0.062, dy: 0.004, w: 0.94, h: 0.93, r: 1.1 },
  { dx: 0.055, dy: 0.036, w: 0.86, h: 0.96, r: -0.5 },
]
/* The sheets on top of them: sideways offset (of the folder width) and angle of each in the stack. */
const STACK = [
  { dx: -0.02, r: -2.2 },
  { dx: 0.025, r: 1.4 },
  { dx: -0.01, r: -0.8 },
  { dx: 0.015, r: 0.6 },
]
const SPREAD_R = [-3, 1.6, -1.4, 2.8]

function layoutFor(
  W: number,
  H: number,
  n: number,
  ratio = PRINT_RATIO,
  side: "center" | "end" = "center",
  swipeOnPhones = false,
  compactBelow = 700,
  wideColumns?: number,
) {
  const compact = W < compactBelow
  // phones, swiping: one sheet in the middle at full size, its neighbours waiting just off each side
  const swipe = compact && swipeOnPhones
  // text cards on a phone are width-bound: give them the edge gutter back
  const g = compact ? (ratio < PRINT_RATIO ? 8 : 16) : W < 1100 ? 40 : 56
  const vp = compact ? 18 : 28
  // the folder sits midway between the top of the stage and the hint under it
  const cy = (H - vp - HINT_H) / 2
  const areaH = cy * 2 - vp * 2
  // wide stages fit the open spread and the set-aside clip beside it; on phones the opened cover hangs off the left edge
  const fh = Math.max(120, Math.round(compact ? Math.min(areaH / 1.14, (W - g * 2) / 1.1 / ASPECT) : Math.min(areaH / 1.3, H * 0.66, (W / 2 - g) / 1.23 / ASPECT)))
  const fw = Math.round(fh * ASPECT)
  const centred = { x: W / 2 - fw / 2, y: cy - fh / 2 }
  // where the closed folder rests: the centre, or near the right edge on wide stages
  const anchorX = side === "end" && !compact && W >= 860 ? W - g - fw * 0.62 : W / 2
  const closed = { x: anchorX - fw / 2, y: centred.y }
  // sheets keep one size, in the folder and on the table
  const cols = swipe ? 1 : compact ? 2 : Math.max(1, Math.min(n, wideColumns ?? n))
  const rows = Math.ceil(Math.max(1, n) / cols)
  const gap = Math.max(12, Math.round(fw * 0.06))
  // a turned sheet is wider than its box: keep the turned corners inside the gutter too
  const turn = Math.sin(((compact ? 1.5 : 3) * Math.PI) / 180) * (ratio / 2)
  // squarer sheets may take more of the folder and of the table's height
  const roomy = ratio < PRINT_RATIO
  // sheets sized by the stage: as big as the columns and rows allow, shrunk while in the folder
  const free = !compact && wideColumns !== undefined
  const pw = Math.floor(
    free
      ? Math.min((W - g * 2 - gap * (cols - 1)) / (cols + turn * 2), (areaH - gap * (rows - 1)) / rows / ratio)
      : 
    // swiping: as wide as still fits inside the folder when the sheets go back in, leaving a sliver
    // of the next sheet showing at the edge
    swipe ? Math.min(W - g * 2 - W * 0.14, fw * 0.86, areaH / ratio) : Math.min(
      (W - g * 2 - gap * (cols - 1)) / (cols + turn * 2),
      fw * (roomy ? 0.84 : 0.66),
      compact ? ((roomy ? areaH : fh * 1.1) - gap * (rows - 1)) / rows / ratio : fw,
    ),
  )
  // how small a sheet is while it sits in the folder (1: the same size as on the table)
  const inScale = free ? Math.min(1, (fw * (roomy ? 0.84 : 0.66)) / pw) : 1
  const ph = Math.round(pw * ratio)
  // swiping: sheets sit a full stage-half apart, so the neighbours wait out of sight (turned corners
  // included) and only slide in during a swipe
  const step = swipe ? W / 2 + pw * 0.62 + gap : pw + gap
  const cards = []
  for (let i = 0; i < n; i++) {
    const c = i % cols
    const r = Math.floor(i / cols)
    const inRow = Math.min(cols, n - r * cols)
    cards.push({
      // swiping: in a row at the first sheet's place; pose() slides the row to the current one
      x: swipe ? W / 2 + i * step : W / 2 + (c - (inRow - 1) / 2) * (pw + gap),
      y: swipe ? cy : cy + (r - (rows - 1) / 2) * (ph + gap),
      r: compact ? SPREAD_R[i % 4] * 0.5 : SPREAD_R[i % 4],
    })
  }
  // binder clip: where its jaw sits on the folder edge, and where it comes to rest on the table once pulled off
  const bcW = fw * (compact ? 0.24 : 0.27)
  const jaw = { x: closed.x + fw - (bcW * 8) / 120, y: closed.y + fh * 0.415 }
  // the clip comes to rest beside where the open folder ends up (the centre), not where it started
  const jawOpen = { x: centred.x + fw - (bcW * 8) / 120, y: jaw.y }
  const hintTop = H - vp - HINT_H
  const rest = compact
    ? { x: W / 2 + fw * 0.3, y: closed.y + fh + (hintTop - closed.y - fh) * 0.52, r: -16 }
    : { x: jawOpen.x + fw * 0.43 + bcW * 0.92, y: closed.y + fh * 0.97, r: 18 }
  const via = compact ? { x: jaw.x + bcW * 0.55, y: jaw.y + (rest.y - jaw.y) * 0.35 } : { x: jaw.x + (rest.x - jaw.x) * 0.85, y: jaw.y }
  return { W, H, compact, swipe, step, g, vp, cy, fw, fh, closed, anchorX, pw, ph, inScale, gap, cards, n, bcW, jaw, rest, via, ratio }
}

type Layout = ReturnType<typeof layoutFor>
/* slide: which sheet is in the middle when swiping (fractional while moving), vs its velocity. */
type Motion = { cover: number; vc: number; clip: number; vk: number; prints: number[]; vp: number[]; slide: number; vs: number }

function restState(n: number, open: boolean): Motion {
  const v = open ? 1 : 0
  return { cover: v, vc: 0, clip: v, vk: 0, prints: Array.from({ length: n }, () => v), vp: Array.from({ length: n }, () => 0), slide: 0, vs: 0 }
}

/* Advance the springs by ms. Order comes from conditions, not from a clock:
   opening: the clip comes off, then the cover swings and lands, then sheets leave from the top of the stack;
   closing: sheets go home from the bottom of the stack, then the cover swings shut, then the clip goes back on.
   Returns true once everything is at rest. */
function step(S: Motion, open: boolean, ms: number) {
  const n = S.prints.length
  let left = Math.min(ms, 100) / 1000
  while (left > 1e-6) {
    const dt = Math.min(left, 0.008)
    left -= dt
    // clip: critically damped slide
    const clipTo = open || S.cover > 0.02 ? 1 : 0
    S.vk += ((clipTo - S.clip) * 110 - S.vk * 19) * dt
    S.clip += S.vk * dt
    // cover: swings on the spine toward a point just past the table, so it lands with speed and bounces once or twice
    let home = true
    for (let i = 0; i < n; i++) if (S.prints[i] > 0.06) home = false
    const coverTo = open ? (S.clip > 0.4 || S.cover > 0.001 ? 1.07 : -0.07) : home ? -0.07 : 1.07
    S.vc += ((coverTo - S.cover) * 22 - S.vc * 5.4) * dt
    S.cover += S.vc * dt
    if (S.cover > 1) {
      S.cover = 1
      S.vc = S.vc > 0.3 ? -S.vc * 0.3 : 0
    } else if (S.cover < 0) {
      S.cover = 0
      S.vc = S.vc < -0.3 ? -S.vc * 0.24 : 0
    }
    // sheets: each waits for its neighbour to get going, then slides out on a slightly springy pull
    for (let i = 0; i < n; i++) {
      const p = S.prints[i]
      const to = open
        ? (S.cover > 0.56 && (i === n - 1 || S.prints[i + 1] > 0.2)) || p > 0.02
          ? 1
          : 0
        : i === 0 || S.prints[i - 1] < 0.8 || p < 0.98
          ? 0
          : 1
      S.vp[i] += ((to - p) * 90 - S.vp[i] * 15.5) * dt
      S.prints[i] = p + S.vp[i] * dt
    }
  }
  const goal = open ? 1 : 0
  let still = Math.abs(S.clip - goal) < 0.002 && Math.abs(S.vk) < 0.02 && S.cover === goal && S.vc === 0
  for (let i = 0; i < n; i++) if (Math.abs(S.prints[i] - goal) > 0.002 || Math.abs(S.vp[i]) > 0.02) still = false
  if (still) {
    S.clip = goal
    S.vk = 0
    for (let i = 0; i < n; i++) {
      S.prints[i] = goal
      S.vp[i] = 0
    }
  }
  return still
}

/* lift: 0..1, how far a hover has raised the sheets inside the closed folder. */
function pose(L: Layout, S: Motion, lift: number) {
  const angle = clamp01(S.cover) * 180
  const cos = Math.cos((angle * Math.PI) / 180)
  // the camera keeps the whole folder centred as the cover unfolds to the left; on phones the back cover stays put
  const leftEdge = L.compact ? 0 : Math.min(0, SPINE * L.fw + (1 - SPINE) * L.fw * cos)
  // a folder resting off-centre glides to the centre as its cover opens
  const cx = L.anchorX + (L.W / 2 - L.anchorX) * clamp01(S.cover)
  const bx = cx - (leftEdge + L.fw) / 2
  const by = L.closed.y
  const prints = []
  for (let i = 0; i < L.n; i++) {
    const k = STACK[i % 4]
    const p = S.prints[i]
    const pc = clamp01(p)
    const hx = bx + L.fw * (0.535 + k.dx)
    const hy = by + L.fh * (0.04 + i * 0.012) + (L.ph * L.inScale) / 2 - lift * (1 - clamp01(S.cover * 6)) * (0.06 + 0.012 * i) * L.fh
    const base = L.cards[i]
    // swiping: the row moves so sheet `slide` sits in the middle; the ones beside it lean away a little
    const off = i - S.slide
    const c = L.swipe ? { x: base.x - S.slide * L.step, y: base.y, r: Math.max(-4, Math.min(4, off * 2.5)) } : base
    // a sliding sheet swings a little against its direction of travel and straightens as it stops
    const swing = Math.max(-5, Math.min(5, S.vp[i] * 1.5)) * (c.x < hx ? 1 : -1)
    prints.push({
      x: hx + (c.x - hx) * p,
      y: hy + (c.y - hy) * p,
      r: k.r + (c.r - k.r) * p + swing * Math.sin(pc * Math.PI),
      s: L.inScale + (1 - L.inScale) * pc,
      p,
    })
  }
  // clip: along a curve from the jaw position to its resting place, turning as it goes
  const u = Math.max(0, Math.min(1.02, S.clip))
  const jx = (1 - u) * (1 - u) * L.jaw.x + 2 * (1 - u) * u * L.via.x + u * u * L.rest.x
  const jy = (1 - u) * (1 - u) * L.jaw.y + 2 * (1 - u) * u * L.via.y + u * u * L.rest.y
  return {
    slide: S.slide,
    cx,
    bx,
    by,
    angle,
    // the cover is edge-on at 90deg: its printed face and the sheet order change there, where neither shows
    front: angle < 90,
    // glare as the plastic swings through the light
    flash: Math.sin((angle * Math.PI) / 180) * 0.2,
    clip: { x: jx, y: jy, r: L.rest.r * u },
    prints,
  }
}
// #endregion

const NOISE =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0'/></filter><rect width='160' height='160' filter='url(%23n)'/></svg>\")"

/* Every plastic shade is mixed from --ffl-tint and a near-black, so one colour re-themes the folder. */
const CSS =
  ".ffl-root{--ffl-deep:color-mix(in srgb,var(--ffl-tint) 16%,#07060c);--ffl-ink:color-mix(in srgb,var(--ffl-tint) 10%,#fff);position:relative;overflow:hidden;width:100%;background:var(--ffl-bg);color:var(--ffl-ink);font-family:ui-sans-serif,system-ui,-apple-system,'Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;isolation:isolate}" +
  ".ffl-root img{max-width:none}" +
  ".ffl-glow{position:absolute;inset:0;pointer-events:none;background:radial-gradient(52% 46% at 50% 47%,color-mix(in srgb,var(--ffl-tint) 13%,transparent),transparent 72%)}" +
  ".ffl-rig{position:absolute;inset:0;perspective:1900px}" +
  ".ffl-shell{position:absolute;left:0;top:0;perspective:2600px;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
  ".ffl-back{position:absolute;inset:0;z-index:1;border-radius:3px 11px 11px 3px;background:linear-gradient(180deg,color-mix(in srgb,var(--ffl-tint) 46%,var(--ffl-deep)),color-mix(in srgb,var(--ffl-tint) 22%,#07060c) 34%,var(--ffl-deep) 70%,color-mix(in srgb,var(--ffl-tint) 52%,var(--ffl-deep)));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ffl-tint) 46%,transparent),0 40px 80px -30px rgba(0,0,0,.8)}" +
  ".ffl-tab{position:absolute;z-index:1;left:100%;top:52%;width:3.6%;height:25%;margin-left:-1px;border-radius:0 7px 7px 0;background:linear-gradient(180deg,color-mix(in srgb,var(--ffl-tint) 62%,var(--ffl-deep)),color-mix(in srgb,var(--ffl-tint) 36%,var(--ffl-deep)));box-shadow:inset -1px 0 0 color-mix(in srgb,var(--ffl-tint) 70%,#fff)}" +
  ".ffl-paper{position:absolute;z-index:1;border-radius:2px;background:linear-gradient(180deg,#ebe9f0,#dedbe6);box-shadow:0 0 0 1px rgba(20,14,40,.12),0 6px 16px -8px rgba(0,0,0,.5)}" +
  ".ffl-ruled:after{content:'';position:absolute;inset:9% 11% 12%;background:repeating-linear-gradient(180deg,transparent 0 3.2%,rgba(50,40,84,.11) 3.2% 3.5%)}" +
  ".ffl-sheet{position:absolute;left:0;top:0;z-index:2}" +
  ".ffl-in{position:absolute;inset:0;display:flex;flex-direction:column;padding:var(--ffl-m);background:var(--ffl-paper);border-radius:2px;box-shadow:0 0 0 1px rgba(20,14,40,.16),0 10px 24px -10px rgba(0,0,0,.62);transition:transform .38s cubic-bezier(.2,.8,.2,1),box-shadow .38s;overflow:hidden}" +
  ".ffl-plain{padding:0;border-radius:0;background:var(--ffl-surface,var(--ffl-paper));font-size:var(--ffl-c);box-shadow:0 0 0 1px rgba(255,255,255,.06),0 14px 30px -12px rgba(0,0,0,.7)}" +
  ".ffl-open .ffl-sheet:hover .ffl-plain{box-shadow:0 0 0 1px rgba(255,255,255,.08),0 28px 46px -14px rgba(0,0,0,.75)}" +
  ".ffl-photo{position:relative;flex:1 1 0;min-height:0;overflow:hidden;background:var(--ffl-deep);transition:filter .4s}" +
  ".ffl-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}" +
  ".ffl-cap{flex:none;display:grid;grid-template-columns:1fr auto;column-gap:8px;row-gap:3px;align-items:baseline;padding-top:var(--ffl-m);color:#16121f;font-size:var(--ffl-c);line-height:1.25}" +
  ".ffl-clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}" +
  ".ffl-name{grid-column:1 / -1;font-weight:600;letter-spacing:-.005em}" +
  ".ffl-code{grid-column:1 / -1;grid-row:1;font-size:.72em;letter-spacing:.16em;text-transform:uppercase;color:#6a6478;white-space:nowrap}" +
  ".ffl-det{grid-column:1 / -1;font-size:.86em;color:#6a6478}" +
  ".ffl-actions{flex:none;display:flex;align-items:center;gap:.4em;padding-top:var(--ffl-m);font-size:var(--ffl-c);line-height:1;white-space:nowrap}" +
  ".ffl-stamp{position:absolute;z-index:3;left:50%;top:38%;padding:.18em .55em;transform:translate(-50%,-50%) rotate(-14deg);border:2px solid currentColor;border-radius:4px;color:color-mix(in srgb,var(--ffl-tint) 70%,#2a0f4a);font-size:calc(var(--ffl-c) * 1.9);font-weight:800;letter-spacing:.14em;text-transform:uppercase;line-height:1;opacity:.82;mix-blend-mode:multiply;pointer-events:none;animation:ffl-stamp .32s cubic-bezier(.2,1.6,.4,1) both}" +
  "@keyframes ffl-stamp{from{opacity:0;transform:translate(-50%,-50%) rotate(-14deg) scale(1.6)}}" +
  ".ffl-is-stamped .ffl-photo{filter:grayscale(.7) opacity(.55)}" +
  ".ffl-is-stamped .ffl-name{text-decoration:line-through;text-decoration-thickness:1px;color:#6a6478}" +
  ".ffl-open .ffl-sheet:hover .ffl-in{transform:translateY(-8px);box-shadow:0 0 0 1px rgba(20,14,40,.14),0 26px 44px -14px rgba(0,0,0,.7)}" +
  ".ffl-cover{position:absolute;z-index:3;top:0;bottom:0;right:0;border-radius:2px 11px 11px 2px;" +
  "background:linear-gradient(90deg,color-mix(in srgb,var(--ffl-tint) 30%,transparent),transparent 9%,transparent 93%,color-mix(in srgb,var(--ffl-tint) 26%,transparent))," +
  "linear-gradient(180deg,color-mix(in srgb,var(--ffl-tint) 50%,color-mix(in srgb,var(--ffl-deep) 50%,transparent)),color-mix(in srgb,var(--ffl-deep) 93%,transparent) 18%,color-mix(in srgb,#06050a 97%,transparent) 56%,color-mix(in srgb,var(--ffl-deep) 93%,transparent) 80%,color-mix(in srgb,var(--ffl-tint) 60%,color-mix(in srgb,var(--ffl-deep) 70%,transparent)));" +
  "-webkit-backdrop-filter:blur(7px) saturate(1.15);backdrop-filter:blur(7px) saturate(1.15);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ffl-tint) 62%,transparent),inset 0 0 46px color-mix(in srgb,var(--ffl-tint) 20%,transparent)}" +
  ".ffl-cover:before{content:'';position:absolute;inset:0;border-radius:inherit;background-image:" + "NOISE_URL" + ";opacity:.11;mix-blend-mode:overlay;pointer-events:none}" +
  ".ffl-sheen{position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(100deg,transparent 22%,rgba(244,240,255,var(--ffl-fl)) 50%,transparent 78%),radial-gradient(60% 46% at var(--ffl-lx) var(--ffl-ly),rgba(236,230,255,.26),rgba(236,230,255,.06) 46%,transparent 70%)}" +
  ".ffl-face{position:absolute;inset:0}" +
  ".ffl-head{position:absolute;left:13.5%;right:8%;top:30.5%;display:grid;row-gap:.9em;text-transform:uppercase;font-size:var(--ffl-s);letter-spacing:.3em;line-height:1.3;color:color-mix(in srgb,var(--ffl-ink) 86%,transparent)}" +
  ".ffl-title{margin:0 0 .25em;font-size:var(--ffl-t);font-weight:400;letter-spacing:.2em;color:var(--ffl-ink)}" +
  ".ffl-head p{margin:0}" +
  ".ffl-foot{position:absolute;left:13.5%;right:8%;bottom:4.2%;display:flex;align-items:center;justify-content:space-between;gap:6%}" +
  ".ffl-foot p{margin:0;flex:none;text-transform:uppercase;font-size:var(--ffl-s);letter-spacing:.3em;line-height:1;color:color-mix(in srgb,var(--ffl-ink) 80%,transparent)}" +
  ".ffl-mark{flex:0 1 54%;min-width:0;height:auto;display:block;overflow:visible}" +
  ".ffl-spine{position:absolute;z-index:4;left:0;top:0;bottom:0;border-radius:3px 0 0 3px;pointer-events:none;background:linear-gradient(90deg,rgba(250,248,255,.92),color-mix(in srgb,var(--ffl-tint) 30%,rgba(230,224,250,.62)) 30%,rgba(244,240,255,.74) 34%,color-mix(in srgb,var(--ffl-tint) 50%,rgba(200,190,240,.5)) 63%,rgba(240,236,252,.6) 67%,color-mix(in srgb,var(--ffl-tint) 60%,rgba(170,150,230,.36)));box-shadow:inset 1px 0 0 rgba(252,250,255,.8),-10px 0 26px -12px color-mix(in srgb,var(--ffl-tint) 50%,transparent)}" +
  ".ffl-pclip{position:absolute;left:5.6%;overflow:visible;pointer-events:none;filter:drop-shadow(0 2px 2px rgba(0,0,0,.45))}" +
  ".ffl-bclip{position:absolute;z-index:9;left:0;top:0;overflow:visible;pointer-events:none;filter:drop-shadow(0 6px 8px rgba(0,0,0,.5))}" +
  ".ffl-back,.ffl-tab,.ffl-paper,.ffl-cover,.ffl-spine,.ffl-bclip{opacity:var(--ffl-fold,1)}" +
  // the folder has faded away: taps where it was no longer close the file; the sheets stay usable
  ".ffl-shell[data-gone]{pointer-events:none;cursor:default}.ffl-shell[data-gone] .ffl-sheet{pointer-events:auto}" +
  ".ffl-hint{position:absolute;left:0;right:0;margin:0 auto;width:max-content;display:flex;align-items:center;gap:.9em;padding:0 14px;border:0;background:none;cursor:pointer;color:color-mix(in srgb,var(--ffl-ink) 62%,transparent);font:inherit;font-size:10px;line-height:1;letter-spacing:.3em;text-transform:uppercase;border-radius:999px;transition:color .25s}" +
  ".ffl-hint:hover{color:var(--ffl-ink)}" +
  ".ffl-shell:focus-visible{outline:2px solid color-mix(in srgb,var(--ffl-tint) 80%,#fff);outline-offset:6px;border-radius:12px}" +
  ".ffl-hint:focus-visible{outline:1px solid color-mix(in srgb,var(--ffl-tint) 80%,#fff);outline-offset:2px}" +
  ".ffl-hint i{display:block;width:5px;height:5px;border-radius:50%;background:var(--ffl-tint);box-shadow:0 0 10px var(--ffl-tint)}" +
  ".ffl-dots{position:absolute;z-index:30;left:0;right:0;display:flex;justify-content:center;gap:2px}" +
  ".ffl-dot{width:24px;height:24px;border:0;padding:0;background:none;cursor:pointer;display:flex;align-items:center;justify-content:center}" +
  ".ffl-dot:after{content:'';display:block;width:6px;height:6px;border-radius:999px;background:color-mix(in srgb,var(--ffl-ink) 35%,transparent);transition:width .25s,background .25s}" +
  ".ffl-dot-on:after{width:18px;background:var(--ffl-tint);box-shadow:0 0 10px var(--ffl-tint)}" +
  ".ffl-dot:focus-visible{outline:1px solid color-mix(in srgb,var(--ffl-tint) 80%,#fff);outline-offset:-2px;border-radius:999px}" +
  "@media (prefers-reduced-motion:reduce){.ffl-in,.ffl-hint,.ffl-photo{transition:none}.ffl-stamp{animation:none}.ffl-open .ffl-sheet:hover .ffl-in{transform:none}}"

const STYLE = CSS.replace("NOISE_URL", NOISE)

export function FrostedFolderLookbook({
  title = "File 01",
  subtitle,
  line,
  footer,
  wordmark = "Folio",
  sheets = [],
  sheetRatio = PRINT_RATIO,
  closedSide = "center",
  swipeOnPhones = false,
  compactBelow = 700,
  wideColumns,
  openHint = true,
  openLabel = "Open file",
  closeLabel = "Close file",
  tint = "#62c8d4",
  paper = "#f6f5f9",
  background = "#090a08",
  defaultOpen = false,
  onOpenChange,
  height = "100svh",
  className,
}: FrostedFolderLookbookProps) {
  const list = React.useMemo(() => sheets.slice(0, 4), [sheets])
  const n = list.length
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, "")
  const [open, setOpen] = React.useState(defaultOpen)
  // swiping: the sheet in the middle (the motion's `slide` springs toward it)
  const [active, setActive] = React.useState(0)
  const [L, setL] = React.useState(null as Layout | null)

  const rootRef = React.useRef(null as HTMLDivElement | null)
  const shellRef = React.useRef(null as HTMLDivElement | null)
  const coverRef = React.useRef(null as HTMLDivElement | null)
  const faceRef = React.useRef(null as HTMLDivElement | null)
  const bclipRef = React.useRef(null as SVGSVGElement | null)
  const sheetRefs = React.useRef([] as (HTMLDivElement | null)[])
  const gradRef = React.useRef(null as SVGLinearGradientElement | null)
  const lightRef = React.useRef(null as SVGFEDistantLightElement | null)
  const glossRef = React.useRef(null as SVGRectElement | null)
  const m = React.useRef({
    L: null as Layout | null, S: restState(n, defaultOpen), open: defaultOpen, raf: 0, last: 0, reduced: false,
    mx: 0, my: 0, tx: 0, ty: 0, vx: 0, vy: 0, hover: 0, lift: 0, vl: 0,
    target: 0, drag: null as null | { id: number; x: number; y: number; from: number; on: boolean }, dragged: false,
  })

  const paint = React.useCallback(() => {
    const s = m.current
    const lay = s.L
    const shell = shellRef.current
    const cover = coverRef.current
    if (!lay || !shell || !cover) return
    const P = pose(lay, s.S, s.lift)
    const amp = 10 - 7.5 * (P.angle / 180)
    shell.style.transformOrigin = (P.cx - P.bx).toFixed(1) + "px " + (lay.cy - P.by).toFixed(1) + "px"
    shell.style.transform =
      "translate3d(" + P.bx.toFixed(2) + "px," + P.by.toFixed(2) + "px,0) rotateX(" + (-s.ty * amp).toFixed(3) + "deg) rotateY(" + (s.tx * amp).toFixed(3) + "deg)"
    shell.style.setProperty("--ffl-lx", (50 + s.tx * 40).toFixed(1) + "%")
    shell.style.setProperty("--ffl-ly", (38 + s.ty * 34).toFixed(1) + "%")
    shell.style.setProperty("--ffl-fl", P.flash.toFixed(3))
    cover.style.transform = "rotateY(" + (-P.angle).toFixed(2) + "deg)"
    if (faceRef.current) faceRef.current.style.opacity = P.front ? "1" : "0"
    // swiping on a phone: once the sheets are out, the folder (covers, papers, clip) fades away and
    // only the sheet in the middle is left; it fades back as soon as a sheet starts home
    const out = lay.swipe && P.prints.length ? Math.min(...P.prints.map((q) => clamp01(q.p))) : 0
    const fold = 1 - clamp01((out - 0.35) / 0.6)
    shell.style.setProperty("--ffl-fold", fold.toFixed(3))
    if (fold < 0.02) shell.dataset.gone = ""
    else delete shell.dataset.gone
    for (let i = 0; i < P.prints.length; i++) {
      const el = sheetRefs.current[i]
      if (!el) continue
      const q = P.prints[i]
      // inside the folder the sheets sit deeper than the cover, so they slide a little against it as it tilts
      const deep = (1 - Math.max(0, Math.min(1, q.p))) * lay.fw * 0.007 * (1 + i * 0.2)
      el.style.transform =
        "translate3d(" + (q.x - lay.pw / 2 - P.bx - s.tx * deep).toFixed(2) + "px," + (q.y - lay.ph / 2 - P.by - s.ty * deep).toFixed(2) + "px,0) rotate(" + q.r.toFixed(3) + "deg)" + (q.s < 1 ? " scale(" + q.s.toFixed(4) + ")" : "")
      el.style.zIndex = P.front ? "2" : lay.swipe ? String(20 - Math.round(Math.abs(i - P.slide) * 3)) : "6"
    }
    // the clip lies on the table, not on the folder: take the folder's own travel back out
    const bc = bclipRef.current
    if (bc) {
      bc.style.transform = "translate3d(" + (P.clip.x - lay.jaw.x - (P.bx - lay.closed.x)).toFixed(2) + "px," + (P.clip.y - lay.jaw.y).toFixed(2) + "px,0) rotate(" + P.clip.r.toFixed(2) + "deg)"
      // once set aside it lies on the table, under any sheet that slides over it
      bc.style.zIndex = s.S.clip > 0.6 ? "1" : "9"
    }
    // the metal follows the light
    if (gradRef.current) gradRef.current.setAttribute("gradientTransform", "rotate(" + (18 + s.tx * 50 + s.ty * 24).toFixed(1) + " .5 .5)")
    if (lightRef.current) lightRef.current.setAttribute("azimuth", (235 + s.tx * 70).toFixed(1))
    if (glossRef.current) glossRef.current.setAttribute("x", (86 + s.tx * 9).toFixed(1))
  }, [])

  const kick = React.useCallback(() => {
    const s = m.current
    if (s.raf) return
    s.last = 0
    const tick = () => {
      const now = performance.now()
      const dt = s.last ? Math.min(100, now - s.last) : 16
      s.last = now
      let still = true
      if (s.reduced) {
        s.S = restState(s.S.prints.length, s.open)
        s.tx = s.ty = s.vx = s.vy = s.lift = s.vl = 0
      } else {
        still = step(s.S, s.open, dt)
        // tilt and lift ride on springs too, so the folder has some weight when the pointer moves
        let left = dt / 1000
        while (left > 1e-6) {
          const h = Math.min(left, 0.008)
          left -= h
          s.vx += ((s.mx - s.tx) * 70 - s.vx * 11.5) * h
          s.tx += s.vx * h
          s.vy += ((s.my - s.ty) * 70 - s.vy * 11.5) * h
          s.ty += s.vy * h
          s.vl += ((s.hover - s.lift) * 150 - s.vl * 14) * h
          s.lift += s.vl * h
          // swiping: the row settles on the chosen sheet, unless a finger is holding it
          if (!s.drag?.on) {
            s.S.vs += ((s.target - s.S.slide) * 120 - s.S.vs * 19) * h
            s.S.slide += s.S.vs * h
          }
        }
        if (s.drag?.on) still = false
        if (Math.abs(s.target - s.S.slide) > 0.001 || Math.abs(s.S.vs) > 0.01) still = false
        else if (!s.drag?.on) {
          s.S.slide = s.target
          s.S.vs = 0
        }
        if (Math.abs(s.mx - s.tx) > 0.002 || Math.abs(s.my - s.ty) > 0.002 || Math.abs(s.vx) > 0.01 || Math.abs(s.vy) > 0.01) still = false
        if (Math.abs(s.hover - s.lift) > 0.003 || Math.abs(s.vl) > 0.01) still = false
      }
      paint()
      s.raf = still ? 0 : requestAnimationFrame(tick)
    }
    s.raf = requestAnimationFrame(tick)
  }, [paint])

  React.useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    m.current.reduced = mq.matches
    const onMq = () => {
      m.current.reduced = mq.matches
      kick()
    }
    mq.addEventListener("change", onMq)
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect
      if (r.width < 10 || r.height < 10) return
      const ratio = typeof sheetRatio === "function" ? sheetRatio(r.width) : sheetRatio
      const lay = layoutFor(r.width, r.height, n, ratio, closedSide, swipeOnPhones, compactBelow, wideColumns)
      m.current.L = lay
      if (m.current.S.prints.length !== n) {
        m.current.S = restState(n, m.current.open)
        m.current.target = 0
        setActive(0)
      }
      setL(lay)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      mq.removeEventListener("change", onMq)
      cancelAnimationFrame(m.current.raf)
      m.current.raf = 0
    }
  }, [n, sheetRatio, closedSide, swipeOnPhones, compactBelow, wideColumns, kick])

  React.useLayoutEffect(() => {
    paint()
  }, [L, paint])

  const toggle = React.useCallback(
    (next?: boolean) => {
      const s = m.current
      const to = next === undefined ? !s.open : next
      if (to === s.open) return
      s.open = to
      if (to) s.hover = 0
      setOpen(to)
      if (onOpenChange) onOpenChange(to)
      kick()
    },
    [kick, onOpenChange],
  )

  /** Swiping: bring sheet i to the middle. */
  const goTo = React.useCallback(
    (i: number) => {
      const s = m.current
      const to = Math.max(0, Math.min(n - 1, i))
      s.target = to
      setActive(to)
      kick()
    },
    [n, kick],
  )

  // Escape closes it wherever the focus is; when swiping, the arrow keys move between sheets
  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false)
      else if (m.current.L?.swipe && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        const tag = (e.target as HTMLElement | null)?.tagName
        if (tag === "INPUT" || tag === "TEXTAREA") return
        e.preventDefault()
        goTo(m.current.target + (e.key === "ArrowRight" ? 1 : -1))
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, toggle, goTo])

  /* Swiping: a sideways drag over the open stage moves the row with the finger; let go past a fifth of
     a sheet (or with a flick) and the next one settles in the middle. Vertical drags still scroll. */
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = m.current
    s.dragged = false
    if (!s.open || !s.L?.swipe || (e.pointerType === "mouse" && e.button !== 0)) return
    const tag = (e.target as HTMLElement).tagName
    if (tag === "INPUT" || tag === "TEXTAREA") return
    s.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: s.S.slide, on: false }
  }
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = m.current
    const d = s.drag
    if (!d || d.id !== e.pointerId || !s.L) return
    const dx = e.clientX - d.x
    if (!d.on) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - d.y)) return
      d.on = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    s.S.slide = Math.max(-0.35, Math.min(n - 0.65, d.from - dx / s.L.step))
    s.S.vs = 0
    kick()
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = m.current
    const d = s.drag
    if (!d || d.id !== e.pointerId) return
    s.drag = null
    if (!d.on) return
    s.dragged = true
    const moved = s.S.slide - d.from
    // a fifth of a sheet's width is enough to move on
    const enough = (0.2 * s.L!.pw) / s.L!.step
    goTo(Math.round(d.from) + (moved > enough ? 1 : moved < -enough ? -1 : 0))
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onDragMove(e)
    const s = m.current
    if (e.pointerType !== "mouse" || s.reduced) return
    const r = e.currentTarget.getBoundingClientRect()
    s.mx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1))
    s.my = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1))
    kick()
  }
  const onPointerLeave = () => {
    const s = m.current
    s.mx = s.my = 0
    s.hover = 0
    kick()
  }
  const onHover = (v: number) => (e: React.PointerEvent) => {
    const s = m.current
    if (e.pointerType !== "mouse" || s.reduced) return
    s.hover = s.open ? 0 : v
    kick()
  }

  const fw = L ? L.fw : 0
  const fh = L ? L.fh : 0
  const pw = L ? L.pw : 0
  const vars = {
    "--ffl-bg": background,
    "--ffl-tint": tint,
    "--ffl-paper": paper,
    "--ffl-t": (L ? Math.max(11, Math.min(19, fw * 0.031)) : 12).toFixed(2) + "px",
    "--ffl-s": (L ? Math.max(7, Math.min(10.5, fw * 0.0165)) : 8).toFixed(2) + "px",
    "--ffl-c": (L ? (L.ratio < PRINT_RATIO ? Math.max(11.5, Math.min(16, pw * 0.075)) : Math.max(9.5, Math.min(13, pw * 0.056))) : 11).toFixed(2) + "px",
    "--ffl-m": (L ? Math.max(6, Math.round(pw * 0.05)) : 8) + "px",
    "--ffl-lx": "50%",
    "--ffl-ly": "38%",
    "--ffl-fl": "0",
  } as React.CSSProperties
  const pcH = fh * 0.17
  const bcW = L ? L.bcW : 0

  return (
    <div
      ref={rootRef}
      className={"ffl-root" + (open ? " ffl-open" : "") + (className ? " " + className : "")}
      style={{ ...vars, height, minHeight: height, touchAction: L?.swipe ? "pan-y" : undefined }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // a swipe ends with a click on whatever it started on: swallow it
      onClickCapture={(e) => {
        if (m.current.dragged) {
          m.current.dragged = false
          e.stopPropagation()
          e.preventDefault()
        }
      }}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <style dangerouslySetInnerHTML={{ __html: STYLE }} />
      <div className="ffl-glow" aria-hidden="true" />
      <div className="ffl-rig" style={{ visibility: L ? "visible" : "hidden" }}>
        <div
          ref={shellRef}
          className="ffl-shell"
          style={{ width: fw, height: fh }}
          onClick={() => toggle()}
          // without the hint, the closed folder is the button that opens it
          role={!openHint && !open ? "button" : undefined}
          tabIndex={openHint ? undefined : open ? -1 : 0}
          aria-label={!openHint && !open ? openLabel : undefined}
          onKeyDown={
            !openHint && !open
              ? (e) => {
                  if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return
                  e.preventDefault()
                  toggle()
                }
              : undefined
          }
          onPointerEnter={onHover(1)}
          onPointerLeave={onHover(0)}
        >
          <div className="ffl-back" aria-hidden="true" />
          {L && !L.compact ? <div className="ffl-tab" aria-hidden="true" /> : null}
          {PAPER.map((k, i) => (
            <div
              key={i}
              className={"ffl-paper" + (i === PAPER.length - 1 ? " ffl-ruled" : "")}
              aria-hidden="true"
              style={{
                left: ((0.5 + k.dx - k.w / 2) * 100).toFixed(2) + "%",
                top: ((0.5 + k.dy - k.h / 2) * 100).toFixed(2) + "%",
                width: (k.w * 100).toFixed(2) + "%",
                height: (k.h * 100).toFixed(2) + "%",
                transform: "rotate(" + k.r + "deg)",
              }}
            />
          ))}
          {list.map((sh, i) => (
            <div
              key={i}
              ref={(el) => {
                sheetRefs.current[i] = el
              }}
              className={"ffl-sheet" + (sh.stamp ? " ffl-is-stamped" : "")}
              style={{ width: pw, height: L ? L.ph : 0 }}
              role="group"
              aria-label={(sh.code ? sh.code + ": " : "") + sh.title + (sh.stamp ? " (" + sh.stamp + ")" : "")}
              aria-hidden={!open || (L?.swipe && i !== active) || undefined}
              // closed, the sheets are inside the folder: keep their controls out of the tab order
              // swiping: only the sheet in the middle can be used
              inert={!open || Boolean(L?.swipe && i !== active)}
              onClick={(e) => {
                if (m.current.open) e.stopPropagation()
              }}
            >
              {sh.content ? (
                <div className="ffl-in ffl-plain" style={sh.surface ? ({ "--ffl-surface": sh.surface } as React.CSSProperties) : undefined}>
                  {sh.content}
                </div>
              ) : (
              <div className="ffl-in">
                <div className="ffl-photo">
                  {sh.media ??
                    (sh.image ? (
                      <img src={sh.image} alt={sh.alt || sh.title} width={502} height={759} decoding="async" draggable={false} style={{ maxWidth: "none" }} />
                    ) : null)}
                </div>
                <div className="ffl-cap">
                  {sh.code ? <span className="ffl-code">{sh.code}</span> : null}
                  <span className="ffl-name ffl-clamp">{sh.title}</span>
                  {sh.detail ? <span className="ffl-det ffl-clamp">{sh.detail}</span> : null}
                </div>
                {sh.actions ? <div className="ffl-actions">{sh.actions}</div> : null}
                {sh.stamp ? <span className="ffl-stamp" aria-hidden="true">{sh.stamp}</span> : null}
              </div>
              )}
            </div>
          ))}
          <div ref={coverRef} className="ffl-cover" style={{ left: SPINE * 100 + "%", transformOrigin: "0 50%" }}>
            <div className="ffl-sheen" aria-hidden="true" />
            <div ref={faceRef} className="ffl-face">
              <div className="ffl-head">
                <h2 className="ffl-title">{title}</h2>
                {subtitle ? <p>{subtitle}</p> : null}
                {line ? <p>{line}</p> : null}
              </div>
              <div className="ffl-foot">
                {footer ? <p>{footer}</p> : <span />}
                {wordmark ? (
                  <svg className="ffl-mark" viewBox="0 0 300 84" role="img" aria-label={wordmark}>
                    <defs>
                      <linearGradient id={uid + "c"} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#ffffff" />
                        <stop offset=".42" stopColor="#bdb3d6" />
                        <stop offset=".56" stopColor="#faf8ff" />
                        <stop offset="1" stopColor="#8f84ad" />
                      </linearGradient>
                      <filter id={uid + "f"} x="-8%" y="-30%" width="116%" height="160%" colorInterpolationFilters="sRGB">
                        <feTurbulence type="fractalNoise" baseFrequency="0.016 0.03" numOctaves="2" seed="4" result="n" />
                        <feDisplacementMap in="SourceGraphic" in2="n" scale="24" xChannelSelector="R" yChannelSelector="G" result="d" />
                        <feGaussianBlur in="d" stdDeviation="1.5" result="b" />
                        <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 16 -6" result="goo" />
                        <feGaussianBlur in="goo" stdDeviation="1.6" result="h" />
                        <feSpecularLighting in="h" surfaceScale="4" specularConstant="1.25" specularExponent="18" lightingColor="#ffffff" result="s">
                          <feDistantLight ref={lightRef} azimuth="235" elevation="44" />
                        </feSpecularLighting>
                        <feComposite in="s" in2="goo" operator="in" result="sp" />
                        <feComposite in="goo" in2="sp" operator="arithmetic" k1="0" k2="0.78" k3="0.7" k4="0" />
                      </filter>
                    </defs>
                    <text
                      x="150" y="60" textAnchor="middle" textLength="270" lengthAdjust="spacingAndGlyphs"
                      fontFamily="'Arial Black','Helvetica Neue',Impact,system-ui,sans-serif" fontWeight="900" fontStyle="italic" fontSize="60"
                      fill="none" stroke={"url(#" + uid + "c)"} strokeWidth="4.6" strokeLinejoin="round" filter={"url(#" + uid + "f)"}
                    >
                      {wordmark}
                    </text>
                  </svg>
                ) : null}
              </div>
              <svg className="ffl-pclip" viewBox="0 0 24 94" width={pcH * (24 / 94)} height={pcH} style={{ top: -pcH * 0.13 }} aria-hidden="true">
                <defs>
                  <linearGradient ref={gradRef} id={uid + "p"} x1="0" y1="0" x2="1" y2="0" gradientTransform="rotate(18 .5 .5)">
                    <stop offset="0" stopColor="#9a96a6" />
                    <stop offset=".3" stopColor="#faf9fc" />
                    <stop offset=".5" stopColor="#878394" />
                    <stop offset=".72" stopColor="#f2f0f6" />
                    <stop offset="1" stopColor="#767284" />
                  </linearGradient>
                </defs>
                <path d="M9 26V72a4.5 4.5 0 0 0 9 0V12a8 8 0 0 0-16 0V80a10 10 0 0 0 20 0V30" fill="none" stroke={"url(#" + uid + "p)"} strokeWidth="2.1" strokeLinecap="round" />
              </svg>
            </div>
          </div>
          <div className="ffl-spine" style={{ width: SPINE * 100 + "%" }} aria-hidden="true" />
          <svg
            ref={bclipRef}
            className="ffl-bclip"
            viewBox="0 0 120 64"
            width={bcW}
            height={bcW * (64 / 120)}
            style={{ marginLeft: fw - bcW * (104 / 120), marginTop: fh * 0.415 - bcW * (32 / 120), transformOrigin: "80% 50%" }}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={uid + "w"} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#f5f4f9" />
                <stop offset=".5" stopColor="#95919f" />
                <stop offset="1" stopColor="#e4e2ea" />
              </linearGradient>
              <linearGradient id={uid + "b"} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#2f2d35" />
                <stop offset=".35" stopColor="#0d0c10" />
                <stop offset="1" stopColor="#1d1b22" />
              </linearGradient>
              <linearGradient id={uid + "g"} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
                <stop offset=".5" stopColor="#ffffff" stopOpacity=".5" />
                <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
              <clipPath id={uid + "k"}>
                <path d="M76 5h30a5 5 0 0 1 5 5v44a5 5 0 0 1-5 5H76z" />
              </clipPath>
            </defs>
            <path d="M80 15C60 19 46 27 31 23.5a9 9 0 1 0 0 17C46 37 60 45 80 49" fill="none" stroke={"url(#" + uid + "w)"} strokeWidth="2.6" strokeLinecap="round" />
            <path d="M76 5h30a5 5 0 0 1 5 5v44a5 5 0 0 1-5 5H76z" fill={"url(#" + uid + "b)"} />
            <g clipPath={"url(#" + uid + "k)"}>
              <rect ref={glossRef} x="86" y="5" width="9" height="54" fill={"url(#" + uid + "g)"} />
            </g>
            <path d="M76 5v54" stroke="#3d3b44" strokeWidth="1.4" />
          </svg>
        </div>
      </div>
      {open && L?.swipe && n > 1 ? (
        <div className="ffl-dots" style={{ bottom: L.vp + HINT_H + 6 }} role="group" aria-label="Sheets">
          {list.map((sh, i) => (
            <button
              key={i}
              type="button"
              className={"ffl-dot" + (i === active ? " ffl-dot-on" : "")}
              aria-label={"Show " + (sh.code ? sh.code + ": " : "") + sh.title}
              aria-current={i === active || undefined}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      ) : null}
      {openHint || open ? (
      <button
        type="button"
        className="ffl-hint"
        // under the folder: where it rests when closed, the centre once open
        style={{ bottom: L ? L.vp : 18, height: HINT_H, left: L ? (open ? L.W / 2 : L.anchorX) : "50%", right: "auto", transform: "translateX(-50%)", transition: "left .6s cubic-bezier(.2,.8,.2,1), color .25s" }} aria-expanded={open}
        onClick={() => {
          // closing removes this button when there is no open hint: hand focus to the folder
          if (open && !openHint) shellRef.current?.focus()
          toggle()
        }}
      >
        <i aria-hidden="true" />
        {open ? closeLabel : openLabel}
      </button>
      ) : null}
    </div>
  )
}

export default FrostedFolderLookbook
