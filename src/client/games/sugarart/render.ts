/**
 * 糖画(sugarart)纯 Canvas 渲染层:一块浅色石板,目标轮廓以淡金虚线显示(起点带箭头),
 * 已浇的糖丝按粗细画成琥珀色实线(越粗越亮);勺子在鼠标处,按住时勺口滴糖。顶部 HUD
 * (关卡 / 进度 / 断丝 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式阶段分支
 * 绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  MAX_BREAKS,
  PLATE,
  VIEW_H,
  VIEW_W,
  readPhase,
  type Phase,
  type SugarState,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const STATUS_RECT = { x: 16, y: 350, w: 608, h: 40 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface SugarView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

const HELP_LINES: readonly string[] = [
  '糖画 · 规则与技巧',
  '1. 目标:从箭头处出发,沿淡金色轮廓浇一圈糖,画完过关,共 5 关。',
  '2. 按住左键/空格开始浇,移动鼠标沿轮廓走;松手会断丝,需从断点重新按住续上。',
  '3. 停在原地超过 0.6 秒糖会冷却断丝;偏离轮廓太远浇不上去(勺子变红)。',
  '4. 每关允许断 2 次,第 3 次失败;时间用完也失败。',
  '5. 走得慢糖丝粗、走得快糖丝细——纯视觉,不影响过关;匀速最漂亮。',
  '6. 按住左键/空格浇 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: SugarState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '进度', state.idx + '/' + state.path.length, 'left', THEME.good)
  hudPair(ctx, 270, y, '断丝', state.breaks + '/' + MAX_BREAKS, 'left', state.breaks >= MAX_BREAKS ? THEME.bad : THEME.text)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 石板、目标轮廓、已浇糖丝、勺子。 */
function drawPlate(ctx: CanvasRenderingContext2D, state: SugarState, view: SugarView, mouseX: number | null, mouseY: number | null): void {
  // 石板。
  roundRectPath(ctx, PLATE.x - 10, PLATE.y - 10, PLATE.w + 20, PLATE.h + 20, 16)
  ctx.fillStyle = '#3a3630'
  ctx.fill()
  ctx.strokeStyle = '#5a5448'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.lineWidth = 1
  roundRectPath(ctx, PLATE.x, PLATE.y, PLATE.w, PLATE.h, 10)
  ctx.fillStyle = '#e8e0cc'
  ctx.fill()
  // 石板纹理。
  ctx.strokeStyle = 'rgba(0,0,0,0.04)'
  for (let i = 1; i < 6; i += 1) {
    ctx.beginPath()
    ctx.moveTo(PLATE.x, PLATE.y + (i * PLATE.h) / 6)
    ctx.lineTo(PLATE.x + PLATE.w, PLATE.y + (i * PLATE.h) / 6)
    ctx.stroke()
  }
  // 目标轮廓(淡金虚线)。
  ctx.setLineDash([4, 4])
  ctx.strokeStyle = 'rgba(224,175,104,0.6)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(state.path[0]!.x, state.path[0]!.y)
  for (const p of state.path) ctx.lineTo(p.x, p.y)
  ctx.closePath()
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1
  // 起点箭头(按 arrow 方向)。
  const p0 = state.path[0]!
  const p1 = state.path[1]!
  const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x)
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.moveTo(p0.x + Math.cos(ang) * 14, p0.y + Math.sin(ang) * 14)
  ctx.lineTo(p0.x + Math.cos(ang + 2.5) * 10, p0.y + Math.sin(ang + 2.5) * 10)
  ctx.lineTo(p0.x + Math.cos(ang - 2.5) * 10, p0.y + Math.sin(ang - 2.5) * 10)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.arc(p0.x, p0.y, 5, 0, Math.PI * 2)
  ctx.fill()
  // 已浇糖丝:按 thick 画线宽(粗 → 宽亮)。
  if (state.idx > 1) {
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (let i = 1; i < state.idx; i += 1) {
      const a = state.path[i - 1]!
      const b = state.path[i]!
      ctx.strokeStyle = i % 2 === 0 ? '#d9902a' : '#e8a53a'
      ctx.lineWidth = 2 + state.thick * 5
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    ctx.lineWidth = 1
    ctx.lineCap = 'butt'
  }
  // 勺子。
  const sx = mouseX ?? state.cx
  const sy = mouseY ?? state.cy
  const near = Math.hypot(sx - state.path[state.idx]!.x, sy - state.path[state.idx]!.y) <= (22 - 3 * state.level) * 1.5
  ctx.fillStyle = state.pouring ? (near ? THEME.gold : THEME.bad) : near ? '#c8a060' : '#8a8070'
  ctx.beginPath()
  ctx.arc(sx, sy, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#4a4030'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(sx + 8, sy - 4)
  ctx.lineTo(sx + 28, sy - 18)
  ctx.stroke()
  ctx.lineWidth = 1
  if (state.pouring) {
    // 滴糖。
    const drip = (view.clockMs * 0.02) % 1
    ctx.fillStyle = 'rgba(232,165,58,' + (0.8 - drip * 0.6).toFixed(2) + ')'
    ctx.beginPath()
    ctx.arc(sx, sy + 6 + drip * 10, 3 - drip * 1.5, 0, Math.PI * 2)
    ctx.fill()
  }
  if (state.justBroke > 0) {
    ctx.strokeStyle = 'rgba(247,118,142,' + (state.justBroke * 2).toFixed(2) + ')'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(sx, sy, 16, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
  }
}

function drawStatus(ctx: CanvasRenderingContext2D, state: SugarState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 25
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('断') >= 0 || state.notice.indexOf('不匀') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = state.pouring ? '沿着轮廓走…' : state.idx === 0 ? '从箭头处按住开始浇' : '从断点按住续上'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y, 420)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 10 ? THEME.bad : THEME.text)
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

export function resolveRenderPhase(state: SugarState, view: SugarView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染糖画完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 * @param mouseX - 鼠标逻辑 x(可为 null)。
 * @param mouseY - 鼠标逻辑 y(可为 null)。
 */
export function renderSugar(ctx: CanvasRenderingContext2D, state: SugarState, view: SugarView, mouseX: number | null, mouseY: number | null): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawPlate(ctx, state, view, mouseX, mouseY)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '糖丝成画 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.breaks > MAX_BREAKS ? '糖断太多次' : '时间到了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
