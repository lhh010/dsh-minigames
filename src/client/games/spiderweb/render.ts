/**
 * 蛛网结网(spiderweb)纯 Canvas 渲染层:夜花园,中央蛛巢、一圈锚点、丝网(辐条 + 螺旋,断丝虚线),
 * 苍蝇(粘住后抖动)与甲虫(深色)。点击锚点拉辐条、点击两辐条间的环段连螺旋。
 * 顶部 HUD(关卡 / 蛛丝 / 配额 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式
 * 阶段分支(playing / paused / win / over)绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT,
  RINGS,
  VIEW_H,
  VIEW_W,
  hasRadial,
  readPhase,
  ringPoint,
  type Phase,
  type Thread,
  type WebState,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
export const FIELD_RECT = { x: 16, y: 54, w: 608, h: 256 } as const
export const STATUS_RECT = { x: 16, y: 318, w: 608, h: 68 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

/** 场地中心与单位圆半径(像素)。 */
const CX = FIELD_RECT.x + FIELD_RECT.w / 2
const CY = FIELD_RECT.y + FIELD_RECT.h / 2
const R = 110

/** 单位坐标 → 屏幕坐标。 */
function px(x: number): number {
  return CX + x * R
}
function py(y: number): number {
  return CY + y * R
}

/** 锚点 i 的屏幕坐标(点击命中用)。 */
export function anchorScreen(s: WebState, i: number): { x: number, y: number } {
  const a = s.anchors[i % s.anchors.length]!
  return { x: px(a.x * 0.9), y: py(a.y * 0.9) }
}

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface WebView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

/** 命中测试结果:点中锚点 / 点中两辐条间的环段。 */
export type Hit = { kind: 'anchor', i: number } | { kind: 'ring', i: number, ring: number } | null

/** 点击命中:先测锚点(半径 18),再测环段中点(半径 16)。 */
export function hitTest(s: WebState, x: number, y: number): Hit {
  for (let i = 0; i < s.anchors.length; i += 1) {
    const a = anchorScreen(s, i)
    if (Math.hypot(x - a.x, y - a.y) <= 18) return { kind: 'anchor', i }
  }
  for (let i = 0; i < s.anchors.length; i += 1) {
    if (!hasRadial(s, i) || !hasRadial(s, (i + 1) % s.anchors.length)) continue
    for (let ring = 0; ring < RINGS; ring += 1) {
      const p = ringPoint(s, i, ring)
      const q = ringPoint(s, (i + 1) % s.anchors.length, ring)
      const mx = px((p.x + q.x) / 2)
      const my = py((p.y + q.y) / 2)
      if (Math.hypot(x - mx, y - my) <= 16) return { kind: 'ring', i, ring }
    }
  }
  return null
}

const HELP_LINES: readonly string[] = [
  '蛛网结网 · 规则与技巧',
  '1. 目标:在时限内粘住本关配额的苍蝇,共 5 关;蛛丝有限,用完不能再拉。',
  '2. 拉辐条:点击一个锚点(枝头),从巢拉一根丝到那里——这是网的骨架(耗丝 10)。',
  '3. 连螺旋:点击两根相邻辐条之间的位置,在该环高连一段(耗丝 4,需两辐条都在)。',
  '   经典圆网:先拉 6 根辐条,再由内向外一圈圈连——苍蝇穿过任何一根丝都会粘住。',
  '4. 甲虫:深色的甲虫穿过丝会把它剪断(不退丝);看到断丝及时重拉。',
  '5. 按键:点击锚点拉辐条 · 点击环段连螺旋 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: WebState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '蛛丝', String(state.silk), 'left', state.silk < 10 ? THEME.bad : THEME.text)
  hudPair(ctx, 250, y, '粘住', state.caught + '/' + (3 + state.level), 'left', THEME.good)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

function drawThread(ctx: CanvasRenderingContext2D, s: WebState, t: Thread, view: WebView): void {
  let ax: number
  let ay: number
  let bx: number
  let by: number
  if (t.kind === 'radial') {
    const p = ringPoint(s, t.a, 0)
    ax = px(0)
    ay = py(0)
    bx = px(p.x)
    by = py(p.y)
  } else {
    const p = ringPoint(s, t.a, t.ring)
    const q = ringPoint(s, (t.a + 1) % s.anchors.length, t.ring)
    ax = px(p.x)
    ay = py(p.y)
    bx = px(q.x)
    by = py(q.y)
  }
  if (t.cut) {
    ctx.setLineDash([3, 5])
    ctx.strokeStyle = 'rgba(226,226,238,0.25)'
  } else {
    ctx.setLineDash([])
    ctx.strokeStyle = 'rgba(226,226,238,0.8)'
  }
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.lineTo(bx, by)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1
  void view
}

function drawField(ctx: CanvasRenderingContext2D, state: WebState, view: WebView): void {
  drawCard(ctx, FIELD_RECT, 12)
  // 夜色草地。
  ctx.fillStyle = '#141a24'
  roundRectPath(ctx, FIELD_RECT.x, FIELD_RECT.y, FIELD_RECT.w, FIELD_RECT.h, 12)
  ctx.fill()
  for (const t of state.threads) drawThread(ctx, state, t, view)
  // 锚点(枝头)。
  for (let i = 0; i < state.anchors.length; i += 1) {
    const a = anchorScreen(state, i)
    const has = hasRadial(state, i)
    ctx.fillStyle = has ? accent(3) : '#6b7280'
    ctx.beginPath()
    ctx.arc(a.x, a.y, has ? 7 : 5, 0, Math.PI * 2)
    ctx.fill()
    if (!has) {
      // 可拉辐条的锚点:呼吸光圈。
      const pulse = 9 + Math.sin(view.clockMs * 0.006 + i) * 2
      ctx.strokeStyle = 'rgba(125,207,255,0.35)'
      ctx.beginPath()
      ctx.arc(a.x, a.y, pulse, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
  // 巢。
  ctx.fillStyle = THEME.text
  ctx.beginPath()
  ctx.arc(px(0), py(0), 6, 0, Math.PI * 2)
  ctx.fill()
  // 虫。
  for (const b of state.bugs) {
    const bx = px(b.x)
    const by = py(b.y)
    const jig = b.stuck ? Math.sin(view.clockMs * 0.03) * 2 : 0
    ctx.fillStyle = b.kind === 'fly' ? '#e0af68' : '#5c4a6b'
    ctx.beginPath()
    ctx.arc(bx + jig, by, b.kind === 'fly' ? 4 : 6, 0, Math.PI * 2)
    ctx.fill()
    if (b.kind === 'beetle') {
      ctx.strokeStyle = '#2a1a2e'
      ctx.beginPath()
      ctx.moveTo(bx - 6, by)
      ctx.lineTo(bx + 6, by)
      ctx.stroke()
    }
  }
}

function drawStatus(ctx: CanvasRenderingContext2D, state: WebState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 24
  const y2 = STATUS_RECT.y + 50
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('剪断') >= 0 || state.notice.indexOf('不够') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.good) : THEME.textMuted
  ctx.fillText(state.noticeTimer > 0 ? state.notice : '点锚点拉辐条,点两辐条之间连螺旋', STATUS_RECT.x + 14, y1, 380)
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y1, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 10 ? THEME.bad : THEME.text)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('辐条 10 丝 · 螺旋 4 丝 · P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 14, y2)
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

export function resolveRenderPhase(state: WebState, view: WebView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染蛛网结网完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderWeb(ctx: CanvasRenderingContext2D, state: WebState, view: WebView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawField(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '蛛网满园 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '天亮了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
