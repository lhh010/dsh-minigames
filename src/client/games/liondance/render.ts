/**
 * 舞狮(liondance)纯 Canvas 渲染层:侧视一排高低梅花桩(缺口留空、高处生菜),狮子前腿
 * 与后腿各站一桩;顶部鼓点节拍条高亮拍点窗口;狮子采青/绊/跳有闪光。HUD(关卡 /
 * 头 / 进度 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式阶段分支
 * (playing / paused / win / over)绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  MAX_HEADS,
  POLES,
  VIEW_H,
  VIEW_W,
  beatFor,
  beatWindowFor,
  inBeat,
  readPhase,
  type LionState,
  type Phase,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 鼓点节拍条。 */
export const BEAT_RECT = { x: 16, y: 54, w: 608, h: 26 } as const
/** 桩列视口。 */
export const POLE_RECT = { x: 16, y: 88, w: 608, h: 220 } as const
export const STATUS_RECT = { x: 16, y: 316, w: 608, h: 70 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

/** 每桩宽度与地面基线。 */
const POLE_W = 32
const BASE_Y = POLE_RECT.y + POLE_RECT.h - 16
/** 每高度层级的像素。 */
const H_PX = 34

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface LionView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

/** 桩 i 的中心屏幕 x(相机跟随前腿,前腿固定在视口 40% 处)。 */
function poleX(i: number, front: number): number {
  const cam = Math.max(0, front - 6)
  return POLE_RECT.x + 60 + (i - cam) * POLE_W
}

const HELP_LINES: readonly string[] = [
  '舞狮 · 规则与技巧',
  '1. 目标:踩着鼓点让狮子走到最后一根桩,共 5 关;摔 3 次或超时即失败。',
  '2. 鼓点:顶部节拍条的高亮区是拍点窗口,F 前腿迈一桩、J 后腿迈一桩,两腿交替。',
  '   脱拍迈步会绊一下(掉质量并短暂锁住),连续三次绊摔狮扣一头。',
  '3. 缺口:桩列里空着的位子——迈进缺口会踩空。在拍点上按空格让两腿一起跳过。',
  '4. 采青:高桩上悬着生菜,前腿或跳到达即加分。',
  '5. 按键:F 前腿 · J 后腿 · 空格跳 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: LionState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '狮头', String(state.heads) + '/' + String(MAX_HEADS), 'left', state.heads <= 1 ? THEME.bad : THEME.text)
  hudPair(ctx, 250, y, '前腿', String(state.front + 1) + '/' + String(POLES), 'left', THEME.good)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 鼓点节拍条:一个滑块来回,拍点窗口区高亮。 */
function drawBeat(ctx: CanvasRenderingContext2D, state: LionState): void {
  drawCard(ctx, BEAT_RECT, 8)
  const period = beatFor(state.level)
  const w = beatWindowFor(state.level)
  const x0 = BEAT_RECT.x + 14
  const x1 = BEAT_RECT.x + BEAT_RECT.w - 14
  // 拍点在两端(beatT 靠近 0 或 period):两端各画一个高亮窗。
  ctx.fillStyle = inBeat(state) ? 'rgba(158,206,106,0.6)' : 'rgba(158,206,106,0.22)'
  ctx.fillRect(x0, BEAT_RECT.y + 7, (x1 - x0) * w, 12)
  ctx.fillRect(x1 - (x1 - x0) * w, BEAT_RECT.y + 7, (x1 - x0) * w, 12)
  ctx.fillStyle = '#12131c'
  ctx.fillRect(x0 + (x1 - x0) * w, BEAT_RECT.y + 7, (x1 - x0) * (1 - 2 * w), 12)
  // 滑块:beatT 从 period 递减到 0,从右向左走。
  const k = state.beatT / period
  const cx = x0 + (x1 - x0) * k
  ctx.fillStyle = inBeat(state) ? THEME.gold : THEME.text
  ctx.beginPath()
  ctx.arc(cx, BEAT_RECT.y + 13, 5, 0, Math.PI * 2)
  ctx.fill()
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('鼓点', BEAT_RECT.x + 14, BEAT_RECT.y + 23 - 15)
}

/** 桩列与狮子。 */
function drawPoles(ctx: CanvasRenderingContext2D, state: LionState, view: LionView): void {
  drawCard(ctx, POLE_RECT, 12)
  ctx.save()
  roundRectPath(ctx, POLE_RECT.x, POLE_RECT.y, POLE_RECT.w, POLE_RECT.h, 12)
  ctx.clip()
  // 地面。
  ctx.fillStyle = '#2a2a3a'
  ctx.fillRect(POLE_RECT.x, BASE_Y, POLE_RECT.w, POLE_RECT.h)
  for (let i = 0; i < POLES; i += 1) {
    const p = state.poles[i]!
    const cx = poleX(i, state.front)
    if (cx < POLE_RECT.x - POLE_W || cx > POLE_RECT.x + POLE_RECT.w + POLE_W) continue
    if (p.gap) {
      ctx.fillStyle = 'rgba(247,118,142,0.18)'
      ctx.fillRect(cx - POLE_W / 2 + 2, BASE_Y - 6, POLE_W - 4, 6)
      continue
    }
    const top = BASE_Y - (p.h + 1) * H_PX
    ctx.fillStyle = '#8a5a2b'
    ctx.fillRect(cx - 10, top, 20, BASE_Y - top)
    ctx.fillStyle = '#b07a3c'
    ctx.fillRect(cx - 14, top - 6, 28, 8)
    if (p.lettuce) {
      ctx.fillStyle = THEME.good
      ctx.beginPath()
      ctx.arc(cx, top - 20, 9, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#4a8f4f'
      ctx.beginPath()
      ctx.arc(cx - 3, top - 23, 5, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  // 狮子:后腿桩与前腿桩之间画狮身。
  const fx = poleX(state.front, state.front)
  const fy = BASE_Y - (state.poles[state.front]!.h + 1) * H_PX - 6
  const rx = poleX(state.rear, state.front)
  const ry = BASE_Y - (state.poles[state.rear]!.h + 1) * H_PX - 6
  const bob = state.lock > 0 ? Math.sin(view.clockMs * 0.03) * 3 : 0
  ctx.strokeStyle = '#e0af68'
  ctx.lineWidth = 14
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(rx, ry - 14 + bob)
  ctx.lineTo(fx, fy - 14 + bob)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.lineCap = 'butt'
  // 狮头(前腿上方)。
  ctx.fillStyle = '#e8896a'
  ctx.beginPath()
  ctx.arc(fx, fy - 24 + bob, 15, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e0af68'
  ctx.beginPath()
  ctx.arc(fx + 4, fy - 30 + bob, 6, 0, Math.PI * 2)
  ctx.arc(fx - 6, fy - 30 + bob, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#1b1b26'
  ctx.beginPath()
  ctx.arc(fx + 6, fy - 26 + bob, 2, 0, Math.PI * 2)
  ctx.arc(fx - 3, fy - 26 + bob, 2, 0, Math.PI * 2)
  ctx.fill()
  // 腿。
  ctx.fillStyle = '#c8705a'
  ctx.fillRect(fx - 3, fy - 14 + bob, 6, 14)
  ctx.fillRect(rx - 3, ry - 14 + bob, 6, 14)
  ctx.restore()
}

function drawStatus(ctx: CanvasRenderingContext2D, state: LionState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 24
  const y2 = STATUS_RECT.y + 50
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('摔') >= 0 || state.notice.indexOf('脱拍') >= 0 || state.notice.indexOf('踩空') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  ctx.fillText(state.noticeTimer > 0 ? state.notice : (inBeat(state) ? '踩点!F 前腿 J 后腿' : '等鼓点…'), STATUS_RECT.x + 14, y1, 340)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('前腿 ' + (state.front + 1) + ' · 后腿 ' + (state.rear + 1) + ' · 绊 ' + state.stumble + '/3 · 采青 ' + state.picked, STATUS_RECT.x + 14, y2, 340)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y1, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 10 ? THEME.bad : THEME.text)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('F 前腿 · J 后腿 · 空格跳 · P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 14, y2)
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

export function resolveRenderPhase(state: LionState, view: LionView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染舞狮完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderLion(ctx: CanvasRenderingContext2D, state: LionState, view: LionView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawBeat(ctx, state)
  drawPoles(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '梅花桩上采遍青 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.heads <= 0 ? '狮子摔下桩了' : '锣鼓收了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
