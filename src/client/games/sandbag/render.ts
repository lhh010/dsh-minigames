/**
 * 丢沙包(sandbag)纯 Canvas 渲染层:上方是对面的小孩(左右游走、躲闪时侧身),中间一道草地,
 * 下方一排格子(玩家所在格高亮),沙包沿抛物线飞行时目标格画红色预警弧;落地的沙包停在格上
 * 可捡,扔回时拖尾。玩家是小人,跳格时有起跳弧。顶部 HUD(关卡 / 命 / 本关分 / 右锚总分)
 * 与右上角 60x24「说明」按钮。渲染末尾按显式阶段分支绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  CELLS,
  CELL_W,
  CELL_X0,
  CELL_Y,
  LEVEL_COUNT,
  MAX_LIVES,
  VIEW_H,
  VIEW_W,
  cellCenterX,
  readPhase,
  type BagState,
  type Phase,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const STATUS_RECT = { x: 16, y: 348, w: 608, h: 42 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface BagView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

const HELP_LINES: readonly string[] = [
  '丢沙包 · 规则与技巧',
  '1. 目标:对面的小孩往格子里扔沙包,躲开它;捡起落地的沙包扔回去命中他得分。攒够分过关,共 5 关。',
  '2. A/D 或 ←/→ 跳到相邻格;沙包飞来时目标格会红——落地前离开那一格。',
  '3. 被砸中扣一命(3 命);沙包落地后停在格上,走到那一格按 J 捡起并扔回。',
  '4. 扔回命中 +25(他休息后再中只 +10);他会躲,越往后越会躲。',
  '5. 沙包落地后他不会再扔新的,直到你捡起——喘口气走过去。',
  '6. 按键:A/D 跳格 · J 捡起扔回 · P 暂停 · R 重开 · H 说明',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: BagState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '命', String(state.lives) + '/' + MAX_LIVES, 'left', state.lives <= 1 ? THEME.bad : THEME.text)
  const local = state.score - state.levelStartScore
  hudPair(ctx, 250, y, '本关', local + '/' + state.target, 'left', local >= state.target ? THEME.good : THEME.text)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 场地:天空、草地、小孩、沙包、格子、玩家。 */
function drawField(ctx: CanvasRenderingContext2D, state: BagState, view: BagView): void {
  // 天空。
  ctx.fillStyle = '#1a2a44'
  ctx.fillRect(0, 54, VIEW_W, 200)
  // 草地。
  ctx.fillStyle = '#2a5a2a'
  ctx.fillRect(0, 254, VIEW_W, VIEW_H - 254)
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'
  for (let i = 0; i < 10; i += 1) {
    const yy = 258 + i * 14
    ctx.beginPath()
    ctx.moveTo(0, yy)
    ctx.lineTo(VIEW_W, yy)
    ctx.stroke()
  }
  // 对面的小孩。
  const kx = 320 + (state.kid.x - 0.5) * 400
  const ky = 110
  const dodge = state.kid.dodgeT > 0
  ctx.save()
  ctx.translate(kx, ky)
  if (dodge) ctx.rotate(-0.4)
  if (state.kid.hit) ctx.globalAlpha = 0.4
  ctx.fillStyle = state.kid.hit ? '#8a8a9a' : '#e0a080'
  ctx.beginPath()
  ctx.arc(0, 0, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#4060c0'
  ctx.fillRect(-12, 10, 24, 24)
  if (state.throwFlash > 0) {
    ctx.strokeStyle = 'rgba(224,175,104,' + (state.throwFlash * 2).toFixed(2) + ')'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(0, 0, 26, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
  }
  ctx.restore()
  // 格子。
  for (let i = 0; i < CELLS; i += 1) {
    const x = CELL_X0 + i * CELL_W
    const me = i === state.cell
    ctx.fillStyle = me ? 'rgba(125,207,255,0.25)' : 'rgba(0,0,0,0.25)'
    ctx.fillRect(x, CELL_Y, CELL_W, 36)
    ctx.strokeStyle = me ? '#7dcfff' : 'rgba(255,255,255,0.3)'
    ctx.strokeRect(x, CELL_Y, CELL_W, 36)
  }
  // 沙包飞行预警弧。
  const b = s_bag(state)
  if (b !== null && b.mode === 'flying' && b.t > 0.2) {
    const pulse = 0.3 + Math.sin(view.clockMs * 0.03) * 0.25
    ctx.fillStyle = 'rgba(247,118,142,' + pulse.toFixed(2) + ')'
    ctx.beginPath()
    ctx.moveTo(CELL_X0 + b.targetCell * CELL_W, CELL_Y + 36)
    ctx.lineTo(CELL_X0 + b.targetCell * CELL_W + CELL_W, CELL_Y + 36)
    ctx.lineTo(CELL_X0 + b.targetCell * CELL_W + CELL_W, CELL_Y + 10)
    ctx.lineTo(CELL_X0 + b.targetCell * CELL_W, CELL_Y + 10)
    ctx.closePath()
    ctx.fill()
    // 抛物线虚线。
    ctx.setLineDash([4, 4])
    ctx.strokeStyle = 'rgba(247,118,142,0.4)'
    ctx.beginPath()
    ctx.moveTo(320 + (state.kid.x - 0.5) * 400, 90)
    ctx.quadraticCurveTo((kx + cellCenterX(b.targetCell)) / 2, -60, cellCenterX(b.targetCell), CELL_Y)
    ctx.stroke()
    ctx.setLineDash([])
  }
  // 沙包。
  if (b !== null) {
    ctx.fillStyle = b.mode === 'returning' ? THEME.gold : '#c8a060'
    roundRectPath(ctx, b.x - 8, b.y - 6, 16, 12, 4)
    ctx.fill()
    ctx.strokeStyle = '#8a6a3a'
    ctx.stroke()
  }
  // 玩家:小人 + 跳格弧。
  const px = cellCenterX(state.cell)
  const jump = state.jumpT >= 0 ? Math.sin((1 - state.jumpT / 0.22) * Math.PI) * 20 : 0
  const py = CELL_Y + 18 - jump
  ctx.fillStyle = '#f0e0c0'
  ctx.beginPath()
  ctx.arc(px, py - 14, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e04040'
  ctx.fillRect(px - 6, py - 8, 12, 16)
  if (state.hitFlash > 0) {
    ctx.fillStyle = 'rgba(247,118,142,' + (state.hitFlash * 0.5).toFixed(2) + ')'
    ctx.fillRect(0, 54, VIEW_W, VIEW_H - 54)
  }
}

function s_bag(s: BagState): BagState['bag'] {
  return s.bag
}

function drawStatus(ctx: CanvasRenderingContext2D, state: BagState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 25
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('砸') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = state.bag !== null && state.bag.mode === 'landed' ? (state.cell === state.landedCell ? '按 J 捡起扔回' : '走到沙包那儿') : '看红格,躲开'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y, 400)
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

export function resolveRenderPhase(state: BagState, view: BagView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染丢沙包完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderBag(ctx: CanvasRenderingContext2D, state: BagState, view: BagView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawField(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '百发百中 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.lives <= 0 ? '被砸中了三次' : '时间到了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
