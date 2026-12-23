/**
 * 九连环(ninerings)纯 Canvas 渲染层:一根横置的剑柄(左柄头、右杆身),环从左到右挂在杆上——
 * 在柄的环套在杆上,解下的垂在杆下方;可操作的环发蓝光,提示环金色脉冲,非法点击闪红。
 * 顶部 HUD(关卡 / 步数 / 提示 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式
 * 阶段分支绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  VIEW_H,
  VIEW_W,
  canToggle,
  optimalMoves,
  readPhase,
  type Phase,
  type RingState,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 杆的区域。 */
export const BAR_RECT = { x: 60, y: 150, w: 520, h: 14 } as const
export const STATUS_RECT = { x: 16, y: 320, w: 608, h: 70 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const
/** 环半径与命中半径。 */
const RING_R = 16
const HIT_R = 26

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface RingView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

/** 环 k(1 基)的屏幕坐标:等距分布在杆上,在柄时套在杆上,解下时垂到杆下。 */
export function ringXY(s: RingState, k: number): { x: number, y: number } {
  const n = Math.max(1, s.n)
  const x = BAR_RECT.x + 40 + ((k - 1) * (BAR_RECT.w - 80)) / Math.max(1, n - 1)
  const onBar = s.bits[k - 1] === 1
  return { x, y: onBar ? BAR_RECT.y + BAR_RECT.h / 2 : BAR_RECT.y + BAR_RECT.h + 70 }
}

/** 点击命中:返回环号(1 基),没有返回 null。 */
export function ringAt(s: RingState, x: number, y: number): number | null {
  for (let k = 1; k <= s.n; k += 1) {
    const p = ringXY(s, k)
    if (Math.hypot(x - p.x, y - p.y) <= HIT_R) return k
  }
  return null
}

const HELP_LINES: readonly string[] = [
  '九连环 · 规则与技巧',
  '1. 目标:把杆上所有环解下,共 5 关(3 → 7 环)。步数上限是最优解的 1.5 倍,用完失败。',
  '2. 规则:第 1 环随时可上下;第 k 环要动,必须第 k-1 环在杆上,且更低的环全部已解下。',
  '3. 发蓝光的环是现在能动的高亮;点不动的环会提示。',
  '4. 提示(H 键):高亮最优下一步,每关 3 次。',
  '5. 诀窍:解环是从高到低递归——想解第 n 环,先要把前 n-2 环全部解下、第 n-1 环留在杆上。',
  '6. 按键:点击环或按数字 1-9 · H 提示 · P 暂停 · R 重开 · 说明',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: RingState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '步数', state.moves + '/' + state.limit, 'left', state.moves >= state.limit - 5 ? THEME.bad : THEME.text)
  hudPair(ctx, 270, y, '最优', String(optimalMoves(state.n)), 'left', THEME.textMuted)
  hudPair(ctx, 370, y, '提示', String(state.hints), 'left', state.hints > 0 ? THEME.gold : THEME.textMuted)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 剑柄、杆与环。 */
function drawBar(ctx: CanvasRenderingContext2D, state: RingState, view: RingView): void {
  // 柄头。
  ctx.fillStyle = '#8a6a3a'
  roundRectPath(ctx, BAR_RECT.x - 36, BAR_RECT.y - 8, 44, BAR_RECT.h + 16, 8)
  ctx.fill()
  ctx.fillStyle = '#c8a060'
  roundRectPath(ctx, BAR_RECT.x - 30, BAR_RECT.y - 4, 30, BAR_RECT.h + 8, 6)
  ctx.fill()
  // 杆。
  ctx.fillStyle = '#5a5a6a'
  roundRectPath(ctx, BAR_RECT.x, BAR_RECT.y, BAR_RECT.w, BAR_RECT.h, BAR_RECT.h / 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(BAR_RECT.x + 10, BAR_RECT.y + 3)
  ctx.lineTo(BAR_RECT.x + BAR_RECT.w - 10, BAR_RECT.y + 3)
  ctx.stroke()
  // 环。
  for (let k = 1; k <= state.n; k += 1) {
    const p = ringXY(state, k)
    const onBar = state.bits[k - 1] === 1
    const legal = canToggle(state, k)
    const isHint = state.hintRing === k
    if (isHint) {
      const pulse = 0.4 + Math.sin(view.clockMs * 0.02) * 0.3
      ctx.fillStyle = 'rgba(224,175,104,' + pulse.toFixed(2) + ')'
      ctx.beginPath()
      ctx.arc(p.x, p.y, RING_R + 12, 0, Math.PI * 2)
      ctx.fill()
    } else if (legal) {
      ctx.fillStyle = 'rgba(125,207,255,0.18)'
      ctx.beginPath()
      ctx.arc(p.x, p.y, RING_R + 8, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.lineWidth = 5
    ctx.strokeStyle = onBar ? (isHint ? THEME.gold : legal ? '#7dcfff' : '#b0a890') : '#4a4a5a'
    ctx.beginPath()
    ctx.arc(p.x, p.y, RING_R, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
    // 环号。
    ctx.font = '600 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = onBar ? '#15151b' : '#8a8a9a'
    ctx.fillText(String(k), p.x, p.y)
    ctx.textBaseline = 'alphabetic'
  }
}

/** 已解 / 剩余进度条。 */
function drawProgress(ctx: CanvasRenderingContext2D, state: RingState): void {
  const off = state.bits.filter((b) => b === 0).length
  const frac = off / Math.max(1, state.n)
  const bx = 60
  const by = 280
  const bw = 520
  roundRectPath(ctx, bx, by, bw, 10, 5)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  if (frac > 0.01) {
    roundRectPath(ctx, bx, by, Math.max(6, bw * frac), 10, 5)
    ctx.fillStyle = THEME.good
    ctx.fill()
  }
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('已解 ' + off + ' / ' + state.n, bx, by - 6)
}

function drawStatus(ctx: CanvasRenderingContext2D, state: RingState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 24
  const y2 = STATUS_RECT.y + 50
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('动不了') >= 0 || state.notice.indexOf('用完') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = state.hintRing > 0 ? '金环就是最优下一步' : '蓝环能动,灰环还动不了'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y1, 400)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('第 k 环要动:第 k-1 环在杆上、更低的全解下', STATUS_RECT.x + 14, y2, 400)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y1, '提示', 'H (' + state.hints + ')', 'right', state.hints > 0 ? THEME.gold : THEME.textMuted)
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

export function resolveRenderPhase(state: RingState, view: RingView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染九连环完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderRings(ctx: CanvasRenderingContext2D, state: RingState, view: RingView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawBar(ctx, state, view)
  drawProgress(ctx, state)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '七环尽解', '古人 341 步的智慧 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '步数用完了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
