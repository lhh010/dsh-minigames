/**
 * 挑棍(pickstick)纯 Canvas 渲染层:俯视桌面,散落的细棍按分值着色(短棍更亮分更高);
 * 悬停在一根棍上时用引擎 canPull 给出「可抽」(绿)或「会碰」(红)提示;抽取中的棍
 * 沿轴平移,碰动闪红。顶部 HUD(关卡 / 机会 / 剩余棍 / 右锚得分)与右上角 60x24「说明」
 * 按钮。渲染末尾按显式阶段分支(playing / paused / win / over)绘制遮罩,最后在最顶层
 * 绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  STICK_LEN,
  TABLE,
  VIEW_H,
  VIEW_W,
  canPull,
  ends,
  readPhase,
  type Phase,
  type PickState,
  type Stick,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const STATUS_RECT = { x: 16, y: 350, w: 608, h: 40 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface PickView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
  /** 鼠标悬停的逻辑坐标(不在桌面上为 null)。 */
  hover: { x: number, y: number } | null
}

/** 点到线段距离平方。 */
function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2
}

/** 命中测试:返回点中的棍(半径 10),没有返回 null。 */
export function stickAt(s: PickState, x: number, y: number): Stick | null {
  let best: Stick | null = null
  let bestD = 100
  for (const t of s.sticks) {
    if (t.st !== 'idle') continue
    const e = ends(t)
    const d = segDist2(x, y, e.ax, e.ay, e.bx, e.by)
    if (d < bestD) {
      bestD = d
      best = t
    }
  }
  return best
}

/** 悬停棍的可抽提示:两个方向都能 → 绿;一个方向能 → 金;都不能 → 红。 */
export function hintFor(s: PickState, t: Stick | null): 'both' | 'one' | 'none' {
  if (t === null) return 'none'
  const a = canPull(s, t.id, 1)
  const b = canPull(s, t.id, -1)
  if (a && b) return 'both'
  if (a || b) return 'one'
  return 'none'
}

const HELP_LINES: readonly string[] = [
  '挑棍 · 规则与技巧',
  '1. 目标:把桌上所有棍一根根抽走,共 5 关;机会只有 3 条命,时间用完即失败。',
  '2. 点击一根棍,从离点击点近的那端往外抽;棍沿自身长轴滑出桌外即收入。',
  '3. 抽取途中碰到任何其他棍就是「碰动」:这根放回原处、被碰的棍会滑一下、扣 3 秒。',
  '   连续碰 3 次机会归零(本作为时间罚,机会只在特殊情形扣)。',
  '4. 悬停提示:绿色 = 两个方向都能干净抽出,金色 = 只有一个方向,红色 = 会碰。',
  '5. 短棍分更高但更难抽;被碰滑动的棍会让密局逐渐松动。',
  '6. 按键:点击棍抽取 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: PickState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '机会', String(state.chances), 'left', state.chances <= 1 ? THEME.bad : THEME.text)
  const left = state.sticks.filter((t) => t.st !== 'taken').length
  hudPair(ctx, 250, y, '剩余', String(left) + ' 根', 'left', THEME.good)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

function stickColor(t: Stick): string {
  // 分值 10~27:越高越亮。
  const k = Math.max(0, Math.min(1, (t.pts - 10) / 17))
  return k > 0.6 ? THEME.gold : k > 0.3 ? '#d9a066' : '#a07050'
}

function drawStick(ctx: CanvasRenderingContext2D, t: Stick, glowHint: 'both' | 'one' | 'none' | null, view: PickView): void {
  if (t.st === 'taken') return
  const e = ends(t)
  const bumped = t.st === 'bumped'
  if (glowHint !== null && glowHint !== 'none') {
    ctx.strokeStyle = glowHint === 'both' ? 'rgba(158,206,106,0.5)' : 'rgba(224,175,104,0.5)'
    ctx.lineWidth = 10
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(e.ax, e.ay)
    ctx.lineTo(e.bx, e.by)
    ctx.stroke()
  }
  ctx.strokeStyle = bumped ? THEME.bad : stickColor(t)
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(e.ax, e.ay)
  ctx.lineTo(e.bx, e.by)
  ctx.stroke()
  // 端头高光。
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(e.ax, e.ay)
  ctx.lineTo((e.ax + e.bx) / 2, (e.ay + e.by) / 2)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  if (glowHint === 'none' && t.st === 'idle') {
    const pulse = 0.5 + Math.sin(view.clockMs * 0.012) * 0.3
    ctx.strokeStyle = 'rgba(247,118,142,' + pulse.toFixed(2) + ')'
    ctx.lineWidth = 12
    ctx.beginPath()
    ctx.moveTo(e.ax, e.ay)
    ctx.lineTo(e.bx, e.by)
    ctx.stroke()
    ctx.lineWidth = 1
  }
}

function drawTable(ctx: CanvasRenderingContext2D, state: PickState, view: PickView): void {
  roundRectPath(ctx, TABLE.x - 10, TABLE.y - 10, TABLE.w + 20, TABLE.h + 20, 14)
  ctx.fillStyle = '#2a2420'
  ctx.fill()
  ctx.strokeStyle = '#4a3a2a'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.lineWidth = 1
  // 木纹。
  ctx.strokeStyle = 'rgba(255,255,255,0.03)'
  for (let i = 0; i < 12; i += 1) {
    const yy = TABLE.y + (i * TABLE.h) / 12
    ctx.beginPath()
    ctx.moveTo(TABLE.x, yy)
    ctx.lineTo(TABLE.x + TABLE.w, yy)
    ctx.stroke()
  }
  const hovered = view.hover === null ? null : stickAt(state, view.hover.x, view.hover.y)
  const hint = hintFor(state, hovered)
  // 先画普通棍,再画悬停棍(在上层)。
  for (const t of state.sticks) {
    if (t === hovered) continue
    drawStick(ctx, t, null, view)
  }
  if (hovered !== null) drawStick(ctx, hovered, hint, view)
  // 抽取中的棍画最上。
  const pulling = state.sticks.find((t) => t.st === 'pulling')
  if (pulling !== undefined && pulling !== hovered) drawStick(ctx, pulling, null, view)
}

function drawStatus(ctx: CanvasRenderingContext2D, state: PickState, hint: 'both' | 'one' | 'none'): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 25
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('碰动') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = hint === 'both' ? '绿:两个方向都能抽' : hint === 'one' ? '金:只有一个方向能抽,点靠近要抽那端的另一侧' : hint === 'none' ? '红:会碰,换一根或等等' : '点击一根棍把它抽出来'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y, 400)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 15 ? THEME.bad : THEME.text)
}

function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13,13,20,0.82)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 14)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText(HELP_LINES[0]!, VIEW_W / 2, HELP_PANEL.y + 32)
  ctx.textAlign = 'left'
  ctx.font = '500 15px system-ui, sans-serif'
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillStyle = THEME.text
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 36 + i * 30, HELP_PANEL.w - 48)
  }
}

function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = helpOpen ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = helpOpen ? THEME.text : THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = helpOpen ? '#15151b' : THEME.text
  ctx.fillText(helpOpen ? '收起' : '说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + HELP_RECT.h / 2)
  ctx.textBaseline = 'alphabetic'
}

export function helpButtonHit(x: number, y: number): boolean {
  return x >= HELP_RECT.x && x <= HELP_RECT.x + HELP_RECT.w && y >= HELP_RECT.y && y <= HELP_RECT.y + HELP_RECT.h
}

export function resolveRenderPhase(state: PickState, view: PickView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染挑棍完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态(悬停坐标驱动可抽提示)。
 */
export function renderPick(ctx: CanvasRenderingContext2D, state: PickState, view: PickView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawTable(ctx, state, view)
  const hovered = view.hover === null ? null : stickAt(state, view.hover.x, view.hover.y)
  drawStatus(ctx, state, hintFor(state, hovered))
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '一根不剩 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '时间到了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
