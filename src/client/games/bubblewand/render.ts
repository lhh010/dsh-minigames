/**
 * 吹泡泡(bubblewand)纯 Canvas 渲染层:左下吹管,按住时泡泡在管口变大(带高光与彩虹边),
 * 鼠标处画瞄准虚线;飞行中的泡泡半透明带高光;右侧三个目标圈(已穿的变暗);荆棘为深色
 * 三角刺;顶部风向条。HUD(关卡 / 分 / 右锚总分)与右上角 60x24「说明」按钮。渲染末尾
 * 按显式阶段分支绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  R_MAX,
  WAND_X,
  WAND_Y,
  VIEW_H,
  VIEW_W,
  readPhase,
  type Bubble,
  type BubbleState,
  type Phase,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 场地。 */
export const FIELD_RECT = { x: 16, y: 54, w: 608, h: 276 } as const
export const STATUS_RECT = { x: 16, y: 338, w: 608, h: 50 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface BubbleView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
  /** 鼠标逻辑坐标(瞄准)。 */
  aim: { x: number, y: number } | null
}

const HELP_LINES: readonly string[] = [
  '吹泡泡 · 规则与技巧',
  '1. 目标:限时内让泡泡穿过右侧的目标圈攒够分,共 5 关。',
  '2. 按住左键/空格吹气,泡泡变大;松手后朝鼠标方向飞出。吹太大(r≥40)会自己破。',
  '3. 泡泡半径要 ≤ 圈径才能穿过:小圈(14)分加倍,大圈(26)只拿基础分——大小要拿捏。',
  '4. 顶部箭头是风向:顺风飘远、逆风飘近,瞄准时要留余量。',
  '5. 第 3 关起有荆棘,泡泡碰到就破;选没被挡住的圈。',
  '6. 按住左键/空格吹 · 松手飞 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: BubbleState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  const local = state.score - state.levelStartScore
  hudPair(ctx, 150, y, '本关', local + '/' + state.target, 'left', local >= state.target ? THEME.good : THEME.text)
  // 风向。
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('风', 290, y)
  if (Math.abs(state.wind) > 0.02) {
    const w = Math.min(70, Math.abs(state.wind) * 100)
    const dir = state.wind > 0 ? 1 : -1
    ctx.strokeStyle = dir > 0 ? THEME.good : THEME.bad
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(312, y - 4)
    ctx.lineTo(312 + w * dir, y - 4)
    ctx.lineTo(312 + (w - 6) * dir, y - 9)
    ctx.moveTo(312 + w * dir, y - 4)
    ctx.lineTo(312 + (w - 6) * dir, y + 1)
    ctx.stroke()
    ctx.lineWidth = 1
  } else {
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('停', 312, y - 4)
  }
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '总分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 画一个泡泡。 */
function drawBubble(ctx: CanvasRenderingContext2D, b: Bubble, alpha: number): void {
  ctx.globalAlpha = alpha
  ctx.fillStyle = 'rgba(125,207,255,0.18)'
  ctx.beginPath()
  ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(200,235,255,0.7)'
  ctx.lineWidth = 1.5
  ctx.stroke()
  // 彩虹边(一小段)。
  ctx.strokeStyle = 'rgba(255,170,200,0.6)'
  ctx.beginPath()
  ctx.arc(b.x, b.y, b.r, 0.2, 1.1)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(170,255,200,0.5)'
  ctx.beginPath()
  ctx.arc(b.x, b.y, b.r, 2.2, 3.1)
  ctx.stroke()
  ctx.lineWidth = 1
  // 高光。
  ctx.fillStyle = 'rgba(255,255,255,0.8)'
  ctx.beginPath()
  ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, Math.max(1.5, b.r * 0.16), 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
}

/** 场地:目标圈、荆棘、吹管、泡泡。 */
function drawField(ctx: CanvasRenderingContext2D, state: BubbleState, view: BubbleView): void {
  drawCard(ctx, FIELD_RECT, 12)
  ctx.save()
  roundRectPath(ctx, FIELD_RECT.x, FIELD_RECT.y, FIELD_RECT.w, FIELD_RECT.h, 12)
  ctx.clip()
  // 天空。
  ctx.fillStyle = '#1a2a44'
  ctx.fillRect(FIELD_RECT.x, FIELD_RECT.y, FIELD_RECT.w, FIELD_RECT.h)
  // 草地。
  ctx.fillStyle = '#1e3a2a'
  ctx.fillRect(FIELD_RECT.x, 310, FIELD_RECT.w, FIELD_RECT.y + FIELD_RECT.h - 310)
  // 目标圈。
  for (const rg of state.rings) {
    ctx.strokeStyle = rg.hit ? 'rgba(226,226,238,0.2)' : THEME.gold
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
    if (!rg.hit) {
      const pulse = 0.15 + Math.sin(view.clockMs * 0.006 + rg.y) * 0.1
      ctx.fillStyle = 'rgba(224,175,104,' + pulse.toFixed(2) + ')'
      ctx.beginPath()
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = '600 10px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = THEME.textMuted
      ctx.fillText('≤' + rg.r, rg.x, rg.y + rg.r + 12)
    }
  }
  // 荆棘。
  for (const t of state.thorns) {
    ctx.fillStyle = '#3a2a3a'
    ctx.beginPath()
    ctx.moveTo(t.x, t.y - t.h)
    ctx.lineTo(t.x - 8, t.y + t.h)
    ctx.lineTo(t.x + 8, t.y + t.h)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#6a4a6a'
    ctx.stroke()
    ctx.strokeStyle = '#8a5a8a'
    ctx.beginPath()
    ctx.moveTo(t.x, t.y - t.h)
    ctx.lineTo(t.x, t.y + t.h)
    ctx.stroke()
  }
  // 泡破特效。
  for (const p of state.pops) {
    const k = p.t / 0.3
    ctx.strokeStyle = 'rgba(200,235,255,' + (k * 0.8).toFixed(2) + ')'
    ctx.lineWidth = 1.5
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2
      const r0 = p.r + (1 - k) * 10
      const r1 = r0 + 6
      ctx.beginPath()
      ctx.moveTo(p.x + Math.cos(ang) * r0, p.y + Math.sin(ang) * r0)
      ctx.lineTo(p.x + Math.cos(ang) * r1, p.y + Math.sin(ang) * r1)
      ctx.stroke()
    }
    ctx.lineWidth = 1
  }
  // 飞行中的泡泡。
  for (const b of state.bubbles) drawBubble(ctx, b, 0.9)
  // 吹管。
  ctx.strokeStyle = '#8a8a9a'
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(WAND_X - 30, 330)
  ctx.lineTo(WAND_X, WAND_Y + 8)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  ctx.strokeStyle = '#c0c0d0'
  ctx.beginPath()
  ctx.arc(WAND_X, WAND_Y + 4, 8, 0, Math.PI * 2)
  ctx.stroke()
  // 正在吹的泡泡。
  if (state.blowing !== null) {
    drawBubble(ctx, state.blowing, 1)
    // 大小警戒:接近 R_MAX 变红。
    const b = state.blowing
    if (b.r > R_MAX * 0.8) {
      const pulse = 0.3 + Math.sin(view.clockMs * 0.03) * 0.2
      ctx.strokeStyle = 'rgba(247,118,142,' + pulse.toFixed(2) + ')'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r + 4, 0, Math.PI * 2)
      ctx.stroke()
      ctx.lineWidth = 1
    }
    // 瞄准虚线。
    if (view.aim !== null) {
      const dx = view.aim.x - b.x
      const dy = view.aim.y - b.y
      const d = Math.max(1, Math.hypot(dx, dy))
      ctx.setLineDash([6, 6])
      ctx.strokeStyle = 'rgba(226,226,238,0.5)'
      ctx.beginPath()
      ctx.moveTo(b.x, b.y)
      ctx.lineTo(b.x + (dx / d) * 80, b.y + (dy / d) * 80)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
  ctx.restore()
}

function drawStatus(ctx: CanvasRenderingContext2D, state: BubbleState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 20
  const y2 = STATUS_RECT.y + 40
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('破') >= 0 || state.notice.indexOf('荆棘') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.good) : THEME.textMuted
  ctx.fillText(state.noticeTimer > 0 ? state.notice : (state.blowing !== null ? '松手飞出' : '按住吹气,鼠标瞄准'), STATUS_RECT.x + 14, y1, 400)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('圈上数字 = 能穿过的最大半径 · 小圈分加倍', STATUS_RECT.x + 14, y2, 400)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y1, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 10 ? THEME.bad : THEME.text)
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

export function resolveRenderPhase(state: BubbleState, view: BubbleView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染吹泡泡完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderWand(ctx: CanvasRenderingContext2D, state: BubbleState, view: BubbleView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawField(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '泡泡满天 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '时间到了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
