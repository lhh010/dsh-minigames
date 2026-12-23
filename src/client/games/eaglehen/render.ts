/**
 * 老鹰捉小鸡(eaglehen)纯 Canvas 渲染层:草地上一只母鸡(喙指向朝向)、身后一串小鸡(圆点
 * 渐小),老鹰盘旋时画轨迹弧、扑击时拖尾冲刺;母鸡格挡成功闪金光圈、被叼走闪红。顶部 HUD
 * (关卡 / 小鸡 / 鹰体力 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式阶段分支
 * 绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  BLOCK_ANGLE,
  CHICKS,
  FIELD,
  LEVEL_COUNT,
  VIEW_H,
  VIEW_W,
  readPhase,
  type HenState,
  type Phase,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const STATUS_RECT = { x: 16, y: 348, w: 608, h: 42 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface HenView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

const HELP_LINES: readonly string[] = [
  '老鹰捉小鸡 · 规则与技巧',
  '1. 目标:你是母鸡,护住身后的小鸡,撑满时限过关,共 5 关。',
  '2. 鼠标移动母鸡,身后的小鸡链式跟随;母鸡的喙指向移动方向。',
  '3. 老鹰绕场盘旋,总想绕到你身后扑队尾——扑来时冲到鹰和小鸡之间,面向它!',
  '4. 挡住:鹰扣一点体力,你 +30 分;鹰体力耗尽会飞回去歇会儿,额外 +80。',
  '5. 被叼走一只扣 20 分;小鸡全没后再被扑到就输了。',
  '6. 鼠标移动 · P 暂停 · R 重开 · H 说明',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: HenState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '小鸡', String(state.chicks.length) + '/' + CHICKS, 'left', state.chicks.length <= 1 ? THEME.bad : THEME.good)
  // 鹰体力条。
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('鹰体力', 260, y)
  const st = state.stamina
  for (let i = 0; i < st; i += 1) {
    ctx.fillStyle = THEME.bad
    ctx.beginPath()
    ctx.arc(320 + i * 12, y - 4, 4, 0, Math.PI * 2)
    ctx.fill()
  }
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 母鸡:身体圆 + 喙指向 facing + 双翼。 */
function drawHen(ctx: CanvasRenderingContext2D, state: HenState): void {
  const { hx, hy, facing } = state
  // 格挡光圈。
  if (state.blockFlash > 0) {
    const k = state.blockFlash / 0.4
    ctx.strokeStyle = 'rgba(224,175,104,' + k.toFixed(2) + ')'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(hx, hy, 26 + (1 - k) * 30, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
  }
  // 双翼(垂直于朝向)。
  ctx.strokeStyle = '#e0c080'
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(hx + Math.cos(facing + Math.PI / 2) * 20, hy + Math.sin(facing + Math.PI / 2) * 20)
  ctx.lineTo(hx + Math.cos(facing - Math.PI / 2) * 20, hy + Math.sin(facing - Math.PI / 2) * 20)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  // 身体。
  ctx.fillStyle = '#f0e0c0'
  ctx.beginPath()
  ctx.arc(hx, hy, 14, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#a08050'
  ctx.stroke()
  // 鸡冠。
  ctx.fillStyle = '#e04040'
  ctx.beginPath()
  ctx.arc(hx - Math.cos(facing) * 6, hy - Math.sin(facing) * 6 - 8, 5, 0, Math.PI * 2)
  ctx.fill()
  // 喙。
  ctx.fillStyle = '#e8a030'
  ctx.beginPath()
  ctx.moveTo(hx + Math.cos(facing) * 22, hy + Math.sin(facing) * 22)
  ctx.lineTo(hx + Math.cos(facing + 2.5) * 12, hy + Math.sin(facing + 2.5) * 12)
  ctx.lineTo(hx + Math.cos(facing - 2.5) * 12, hy + Math.sin(facing - 2.5) * 12)
  ctx.closePath()
  ctx.fill()
  // 格挡扇形提示(扑击时)。
  if (state.mode === 'dive') {
    ctx.fillStyle = 'rgba(224,175,104,0.15)'
    ctx.beginPath()
    ctx.moveTo(hx, hy)
    ctx.arc(hx, hy, 50, facing - BLOCK_ANGLE, facing + BLOCK_ANGLE)
    ctx.closePath()
    ctx.fill()
  }
}

/** 小鸡链。 */
function drawChicks(ctx: CanvasRenderingContext2D, state: HenState): void {
  state.chicks.forEach((c, i) => {
    const r = 8 - i * 0.8
    ctx.fillStyle = '#f8d060'
    ctx.beginPath()
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#b09030'
    ctx.stroke()
    ctx.fillStyle = '#1b1b26'
    ctx.beginPath()
    ctx.arc(c.x + 2, c.y - 2, 1.5, 0, Math.PI * 2)
    ctx.fill()
  })
  if (state.hitFlash > 0) {
    const k = state.hitFlash / 0.5
    ctx.fillStyle = 'rgba(247,118,142,' + (k * 0.25).toFixed(2) + ')'
    ctx.fillRect(FIELD.x, FIELD.y, FIELD.w, FIELD.h)
  }
}

/** 老鹰:盘旋时暗色、扑击时亮红并拖尾。 */
function drawHawk(ctx: CanvasRenderingContext2D, state: HenState, view: HenView): void {
  const { ax, ay } = state
  const diving = state.mode === 'dive'
  if (diving) {
    // 扑击线。
    ctx.strokeStyle = 'rgba(247,118,142,0.35)'
    ctx.setLineDash([6, 6])
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(state.tx, state.ty)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineWidth = 1
    const pulse = 0.4 + Math.sin(view.clockMs * 0.03) * 0.3
    ctx.fillStyle = 'rgba(247,118,142,' + pulse.toFixed(2) + ')'
    ctx.beginPath()
    ctx.arc(state.tx, state.ty, 16, 0, Math.PI * 2)
    ctx.fill()
  }
  const ang = Math.atan2(state.ty - ay, state.tx - ax)
  // 翅膀(扇动)。
  const flap = Math.sin(view.clockMs * (diving ? 0.04 : 0.015)) * 0.5
  ctx.strokeStyle = diving ? '#e05050' : '#6a4a4a'
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  for (const side of [-1, 1]) {
    const wa = ang + Math.PI / 2 + side * (0.6 + flap)
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(ax + Math.cos(wa) * 22, ay + Math.sin(wa) * 22)
    ctx.stroke()
  }
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  ctx.fillStyle = diving ? '#c03030' : '#5a3a3a'
  ctx.beginPath()
  ctx.arc(ax, ay, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e8a030'
  ctx.beginPath()
  ctx.moveTo(ax + Math.cos(ang) * 18, ay + Math.sin(ang) * 18)
  ctx.lineTo(ax + Math.cos(ang + 2.6) * 10, ay + Math.sin(ang + 2.6) * 10)
  ctx.lineTo(ax + Math.cos(ang - 2.6) * 10, ay + Math.sin(ang - 2.6) * 10)
  ctx.closePath()
  ctx.fill()
}

function drawField(ctx: CanvasRenderingContext2D, state: HenState, view: HenView): void {
  // 草地。
  roundRectPath(ctx, FIELD.x, FIELD.y, FIELD.w, FIELD.h, 12)
  ctx.fillStyle = '#2a5a2a'
  ctx.fill()
  ctx.strokeStyle = '#4a8a4a'
  ctx.stroke()
  ctx.save()
  roundRectPath(ctx, FIELD.x, FIELD.y, FIELD.w, FIELD.h, 12)
  ctx.clip()
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'
  for (let i = 0; i < 14; i += 1) {
    const yy = FIELD.y + (i * FIELD.h) / 14
    ctx.beginPath()
    ctx.moveTo(FIELD.x, yy)
    ctx.lineTo(FIELD.x + FIELD.w, yy)
    ctx.stroke()
  }
  drawHawk(ctx, state, view)
  drawChicks(ctx, state)
  drawHen(ctx, state)
  ctx.restore()
}

function drawStatus(ctx: CanvasRenderingContext2D, state: HenState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 17
  const y2 = STATUS_RECT.y + 35
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('叼') >= 0 || state.notice.indexOf('输') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = state.mode === 'dive' ? '老鹰扑来了——冲到它和小鸡之间,面向它!' : state.mode === 'retreat' ? '老鹰退了,喘口气' : '老鹰在盘旋,看好身后'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y1, 440)
  // 剩余时间条。
  const frac = Math.max(0, Math.min(1, 1 - state.time / state.limit))
  const bx = STATUS_RECT.x + 14
  roundRectPath(ctx, bx, y2 - 6, 300, 8, 4)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  roundRectPath(ctx, bx, y2 - 6, Math.max(4, 300 * frac), 8, 4)
  ctx.fillStyle = THEME.good
  ctx.fill()
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y2, '剩余', Math.max(0, Math.ceil(state.limit - state.time)) + 's', 'right', THEME.text)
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

export function resolveRenderPhase(state: HenState, view: HenView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染老鹰捉小鸡完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderHen(ctx: CanvasRenderingContext2D, state: HenState, view: HenView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawField(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '一只没丢 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '小鸡被捉光了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
