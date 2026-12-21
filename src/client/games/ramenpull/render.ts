/**
 * 拉面拉制(ramenpull)纯 Canvas 渲染层:中央案台上是当前面团(股数越多画得越细越密),
 * 左侧拉力计(绿带随干燥收窄、中心 0.6),右侧订单队列卡带耐心条,底部操作提示。
 * 顶部 HUD(关卡 / 命 / 股数 / 质量条 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾
 * 按显式阶段分支(playing / paused / win / over)绘制遮罩,最后在最顶层绘制帮助面板
 * (15-16px,8 行)与「说明」按钮。本模块纯绘制,不修改逻辑。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  MAX_LIVES,
  MAX_PULLS,
  VIEW_H,
  VIEW_W,
  readPhase,
  type Phase,
  type RamenState,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const METER_RECT = { x: 16, y: 54, w: 120, h: 250 } as const
export const BOARD_RECT = { x: 148, y: 54, w: 300, h: 250 } as const
export const QUEUE_RECT = { x: 460, y: 54, w: 164, h: 250 } as const
export const STATUS_RECT = { x: 16, y: 312, w: 608, h: 74 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface RamenView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

const HELP_LINES: readonly string[] = [
  '拉面拉制 · 规则与技巧',
  '1. 目标:按订单拉出精确股数的面并出餐,完成本关全部订单;走单 3 次即失败。',
  '2. 拉面:按住左键/空格拉力计上升,在绿色目标带内松手完成一拉——股数翻倍',
  '   (1→2→4→8…),最多 128 根;带外松手白费一拉,连续三次面团断掉。',
  '3. 干燥:面团随时间变干、绿带变窄;按 K 揉面恢复(有冷却)。',
  '4. 出餐:股数与订单一致时按回车出餐;股数不对只扣质量、订单不走。',
  '5. 按住左键/空格拉面 · K 揉面 · 回车出餐 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: RamenState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '命', String(state.lives) + '/' + String(MAX_LIVES), 'left', state.lives <= 1 ? THEME.bad : THEME.text)
  hudPair(ctx, 250, y, '股数', String(state.strands) + ' 根', 'left', THEME.gold)
  hudPair(ctx, 370, y, '质量', '', 'left')
  roundRectPath(ctx, 408, y - 8, 70, 10, 5)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  const qw = Math.round(70 * Math.max(0, Math.min(1, state.quality)))
  if (qw > 2) {
    roundRectPath(ctx, 408, y - 8, qw, 10, 5)
    ctx.fillStyle = state.quality < 0.3 ? THEME.bad : state.quality < 0.6 ? THEME.gold : THEME.good
    ctx.fill()
  }
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

function drawMeter(ctx: CanvasRenderingContext2D, state: RamenState): void {
  drawCard(ctx, METER_RECT, 10)
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('拉力', METER_RECT.x + METER_RECT.w / 2, METER_RECT.y + 20)
  const bx = METER_RECT.x + 42
  const by = METER_RECT.y + 32
  const bw = 36
  const bh = METER_RECT.h - 52
  roundRectPath(ctx, bx, by, bw, bh, 8)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  const lo = Math.max(0, 0.6 - state.bandHalf)
  const hi = Math.min(1, 0.6 + state.bandHalf)
  const gy = by + bh - hi * bh
  const gh = (hi - lo) * bh
  ctx.fillStyle = state.dry > 0.6 ? 'rgba(224,175,104,0.28)' : 'rgba(158,206,106,0.30)'
  ctx.fillRect(bx + 2, gy, bw - 4, gh)
  if (state.meter > 0) {
    const fh = state.meter * bh
    roundRectPath(ctx, bx + 4, by + bh - fh, bw - 8, Math.max(4, fh), 5)
    ctx.fillStyle = Math.abs(state.meter - 0.6) <= state.bandHalf ? THEME.good : accent(0)
    ctx.fill()
  }
  ctx.strokeStyle = THEME.panelEdge
  roundRectPath(ctx, bx, by, bw, bh, 8)
  ctx.stroke()
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = state.dry > 0.6 ? THEME.gold : THEME.textMuted
  ctx.fillText(state.dry > 0.6 ? '面干了 · 按 K 揉' : '绿带内松手', METER_RECT.x + METER_RECT.w / 2, by + bh + 16)
}

function drawBoard(ctx: CanvasRenderingContext2D, state: RamenState): void {
  drawCard(ctx, BOARD_RECT, 12)
  const cx = BOARD_RECT.x + BOARD_RECT.w / 2
  const cy = BOARD_RECT.y + BOARD_RECT.h / 2 - 10
  const n = Math.min(state.strands, 64)
  const thick = Math.max(1.5, 14 / Math.sqrt(n))
  const span = Math.min(240, 40 + n * 6)
  ctx.strokeStyle = '#efe3c4'
  ctx.lineWidth = thick
  ctx.lineCap = 'round'
  for (let i = 0; i < n; i += 1) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5
    const yy = cy + t * 60
    ctx.beginPath()
    ctx.moveTo(cx - span / 2, yy)
    ctx.bezierCurveTo(cx - span / 6, yy - 6, cx + span / 6, yy + 6, cx + span / 2, yy)
    ctx.stroke()
  }
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  for (let i = 0; i <= MAX_PULLS; i += 1) {
    const mx = BOARD_RECT.x + 40 + (i / MAX_PULLS) * (BOARD_RECT.w - 80)
    ctx.fillStyle = i <= state.pulls ? THEME.gold : THEME.panelEdge
    ctx.fillRect(mx - 1, BOARD_RECT.y + BOARD_RECT.h - 26, 2, 10)
  }
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('已拉 ' + state.pulls + ' / ' + MAX_PULLS + ' 次', cx, BOARD_RECT.y + BOARD_RECT.h - 8)
}

function drawQueue(ctx: CanvasRenderingContext2D, state: RamenState): void {
  drawCard(ctx, QUEUE_RECT, 10)
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('订单', QUEUE_RECT.x + QUEUE_RECT.w / 2, QUEUE_RECT.y + 20)
  const orders = state.orders.slice(0, 3)
  for (let i = 0; i < orders.length; i += 1) {
    const o = orders[i]!
    const ry = QUEUE_RECT.y + 34 + i * 70
    const rh = i === 0 ? 62 : 56
    roundRectPath(ctx, QUEUE_RECT.x + 10, ry, QUEUE_RECT.w - 20, rh, 8)
    ctx.fillStyle = i === 0 ? '#262636' : '#1a1a26'
    ctx.fill()
    ctx.strokeStyle = i === 0 ? accent(0) : THEME.panelEdge
    ctx.stroke()
    ctx.textAlign = 'left'
    ctx.font = i === 0 ? '600 13px system-ui, sans-serif' : '500 12px system-ui, sans-serif'
    ctx.fillStyle = i === 0 ? THEME.text : THEME.textMuted
    ctx.fillText(o.name + ' · ' + o.strands + ' 根', QUEUE_RECT.x + 18, ry + 20, QUEUE_RECT.w - 36)
    const frac = Math.max(0, 1 - o.waited / o.patience)
    roundRectPath(ctx, QUEUE_RECT.x + 18, ry + rh - 16, QUEUE_RECT.w - 36, 8, 4)
    ctx.fillStyle = '#12131c'
    ctx.fill()
    if (frac > 0.01) {
      roundRectPath(ctx, QUEUE_RECT.x + 18, ry + rh - 16, Math.max(6, (QUEUE_RECT.w - 36) * frac), 8, 4)
      ctx.fillStyle = frac < 0.3 ? THEME.bad : frac < 0.6 ? THEME.gold : THEME.good
      ctx.fill()
    }
  }
}

function drawStatus(ctx: CanvasRenderingContext2D, state: RamenState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 24
  const y2 = STATUS_RECT.y + 50
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('白费') >= 0 || state.notice.indexOf('断') >= 0 || state.notice.indexOf('不对') >= 0 || state.notice.indexOf('走了') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.good) : THEME.textMuted
  ctx.fillText(state.noticeTimer > 0 ? state.notice : (state.holding ? '绿带内松手' : '按住左键拉面'), STATUS_RECT.x + 14, y1, 300)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('按住左键/空格拉面 · K 揉面 · 回车出餐', STATUS_RECT.x + 14, y2, 300)
  ctx.textAlign = 'right'
  ctx.fillText('P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 14, y2)
}

function drawBanner(ctx: CanvasRenderingContext2D, state: RamenState): void {
  if (state.bannerTimer <= 0 || state.banner.length === 0) return
  const alpha = Math.min(1, state.bannerTimer / 0.5)
  ctx.globalAlpha = alpha
  roundRectPath(ctx, VIEW_W / 2 - 120, 120, 240, 34, 10)
  ctx.fillStyle = 'rgba(30,30,42,0.9)'
  ctx.fill()
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = THEME.gold
  ctx.fillText(state.banner, VIEW_W / 2, 137, 220)
  ctx.textBaseline = 'alphabetic'
  ctx.globalAlpha = 1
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

export function resolveRenderPhase(state: RamenState, view: RamenView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

export function renderRamen(ctx: CanvasRenderingContext2D, state: RamenState, view: RamenView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawMeter(ctx, state)
  drawBoard(ctx, state)
  drawQueue(ctx, state)
  drawStatus(ctx, state)
  drawBanner(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '点击或按 R 再来一局', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '面团耗尽', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
