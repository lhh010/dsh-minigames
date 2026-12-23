/**
 * 鲁班锁(lubanlock)纯 Canvas 渲染层:6 根木条按轴/槽位摆成十字咬合的俯视示意(x 轴两根
 * 横放、y 轴两根竖放、z 轴两根居中叠放),可推出的发蓝光,被卡的灰暗且悬停时显示卡住它
 * 的木条,提示高亮金色,刚推出的向外滑出并淡去。顶部 HUD(关卡 / 已出 / 步数 / 提示 / 右锚
 * 得分)与右上角 60x24「说明」按钮。渲染末尾按显式阶段分支绘制遮罩,最后在最顶层绘制帮助
 * 面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  BARS,
  LEVEL_COUNT,
  VIEW_H,
  VIEW_W,
  blockersOf,
  canPush,
  readPhase,
  type Bar,
  type LockState,
  type Phase,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 锁的区域中心。 */
const CX = 320
const CY = 190
/** 木条尺寸。 */
const BAR_L = 180
const BAR_W = 36
export const STATUS_RECT = { x: 16, y: 340, w: 608, h: 50 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface LockView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
  /** 悬停的木条(-1 无)。 */
  hover: number
}

/** 木条矩形(未推出时)。 */
export function barRect(b: Bar): { x: number, y: number, w: number, h: number } {
  // 同轴两根:slot 0 在上/左,slot 1 在下/右;三轴错开叠放。
  const off = b.slot === 0 ? -BAR_W - 4 : BAR_W + 4
  if (b.axis === 'x') return { x: CX - BAR_L / 2, y: CY + off - BAR_W / 2, w: BAR_L, h: BAR_W }
  if (b.axis === 'y') return { x: CX + off - BAR_W / 2, y: CY - BAR_L / 2, w: BAR_W, h: BAR_L }
  // z 轴:两根并排横放在中央,略窄以示在另一层。
  return { x: CX - BAR_L / 2 + 20, y: CY - 14 + b.slot * 28, w: BAR_L - 40, h: 24 }
}

/** 点击命中:返回木条编号,没有返回 -1。 */
export function barAt(s: LockState, x: number, y: number): number {
  // z 轴在上层,先测。
  const order = [...s.bars].sort((a, b) => (a.axis === 'z' ? -1 : 0) - (b.axis === 'z' ? -1 : 0))
  for (const b of order) {
    if (b.out) continue
    const r = barRect(b)
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return b.id
  }
  return -1
}

const HELP_LINES: readonly string[] = [
  '鲁班锁 · 规则与技巧',
  '1. 目标:把 6 根互相咬合的木条全部推出,共 5 关。步数上限 12(最优 6 步),用完失败。',
  '2. 规则:每根木条被另外几根卡住,只有卡它的都推出去后它才能动。点不动的会提示被谁卡住。',
  '3. 发蓝光的木条现在能推;灰的还卡着。悬停一根灰木条,卡它的木条会闪红。',
  '4. 提示(H):高亮最优下一步,每关 3 次。',
  '5. 诀窍:先推没人卡的(无依赖),一层一层往外剥;越往后层数越多,顺序越难看出。',
  '6. 按键:点击木条或按数字 1-6 · H 提示 · P 暂停 · R 重开 · 说明',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: LockState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '已出', state.pushed + '/' + BARS, 'left', THEME.good)
  hudPair(ctx, 250, y, '步数', state.moves + '/' + state.limit, 'left', state.moves >= state.limit - 3 ? THEME.bad : THEME.text)
  hudPair(ctx, 370, y, '提示', String(state.hints), 'left', state.hints > 0 ? THEME.gold : THEME.textMuted)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 画一根木条。 */
function drawBar(ctx: CanvasRenderingContext2D, state: LockState, b: Bar, view: LockView): void {
  const r = barRect(b)
  const legal = canPush(state, b.id)
  const isHint = state.hintBar === b.id
  const isHover = view.hover === b.id
  const flashRed = view.hover >= 0 && blockersOf(state, view.hover).includes(b.id)
  // 刚推出:向外滑并淡出。
  let slide = 0
  let alpha = 1
  if (b.out) {
    if (state.justOut !== b.id) return
    const k = state.justOutT / 0.6
    alpha = k
    slide = (1 - k) * 80
  }
  ctx.globalAlpha = alpha
  const dx = b.axis === 'x' ? slide : 0
  const dy = b.axis === 'y' ? -slide : 0
  const dz = b.axis === 'z' ? -slide * 0.7 : 0
  // 光晕。
  if (!b.out && (isHint || legal)) {
    ctx.fillStyle = isHint ? 'rgba(224,175,104,0.45)' : 'rgba(125,207,255,0.22)'
    roundRectPath(ctx, r.x + dx + dz - 6, r.y + dy + dz - 6, r.w + 12, r.h + 12, 10)
    ctx.fill()
  }
  // 本体。
  const colors = ['#a0703c', '#b0804a', '#905830', '#c09058', '#8a6038', '#b88850']
  ctx.fillStyle = flashRed ? '#c05a5a' : b.out ? '#6a5a4a' : colors[b.id]!
  roundRectPath(ctx, r.x + dx + dz, r.y + dy + dz, r.w, r.h, 6)
  ctx.fill()
  ctx.strokeStyle = isHover ? THEME.text : '#4a3a2a'
  ctx.lineWidth = isHover ? 2 : 1
  ctx.stroke()
  ctx.lineWidth = 1
  // 木纹。
  ctx.strokeStyle = 'rgba(0,0,0,0.12)'
  const horiz = b.axis !== 'y'
  for (let i = 1; i < 3; i += 1) {
    ctx.beginPath()
    if (horiz) {
      ctx.moveTo(r.x + dx + dz + 8, r.y + dy + dz + (i * r.h) / 3)
      ctx.lineTo(r.x + dx + dz + r.w - 8, r.y + dy + dz + (i * r.h) / 3)
    } else {
      ctx.moveTo(r.x + dx + dz + (i * r.w) / 3, r.y + dy + dz + 8)
      ctx.lineTo(r.x + dx + dz + (i * r.w) / 3, r.y + dy + dz + r.h - 8)
    }
    ctx.stroke()
  }
  // 编号。
  ctx.font = 'bold 14px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#1b1b26'
  ctx.fillText(String(b.id + 1), r.x + dx + dz + r.w / 2, r.y + dy + dz + r.h / 2)
  ctx.textBaseline = 'alphabetic'
 // 轴向箭头(可推时)。
 if (!b.out && legal) {
   ctx.fillStyle = isHint ? THEME.gold : '#7dcfff'
    const x0 = r.x + dx + dz
    const y0 = r.y + dy + dz
    const cx = x0 + r.w / 2
    const cy = y0 + r.h / 2
    if (b.axis === 'z') {
      // z 轴垂直于纸面:画同心圆圈(⊥ 符号)表示「朝外推出」,不能用平面箭头。
      ctx.lineWidth = 2
      ctx.strokeStyle = isHint ? THEME.gold : '#7dcfff'
      ctx.beginPath()
      ctx.arc(cx, cy, 10, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx, cy, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.lineWidth = 1
    } else {
      // x/y 轴:箭头画在木条两端的外侧(半长 + 14),指向外——表示沿轴可推出。
      const gap = 14
      const len = 12
      const half = 6
      for (const side of [-1, 1]) {
        ctx.beginPath()
        if (b.axis === 'x') {
          const tip = cx + side * (r.w / 2 + gap + len)
          const base = cx + side * (r.w / 2 + gap)
          ctx.moveTo(tip, cy)
          ctx.lineTo(base, cy - half)
          ctx.lineTo(base, cy + half)
        } else {
          const tip = cy + side * (r.h / 2 + gap + len)
          const base = cy + side * (r.h / 2 + gap)
          ctx.moveTo(cx, tip)
          ctx.lineTo(cx - half, base)
          ctx.lineTo(cx + half, base)
        }
        ctx.closePath()
        ctx.fill()
      }
    }
 }
  ctx.globalAlpha = 1
}

function drawLock(ctx: CanvasRenderingContext2D, state: LockState, view: LockView): void {
  // 底座阴影。
  roundRectPath(ctx, CX - 140, CY - 140, 280, 280, 20)
  ctx.fillStyle = 'rgba(0,0,0,0.18)'
  ctx.fill()
  // 画序:非悬停的先画,悬停最后(在上层)。
  for (const b of state.bars) if (b.id !== view.hover) drawBar(ctx, state, b, view)
  const hv = state.bars[view.hover]
  if (hv !== undefined) drawBar(ctx, state, hv, view)
}

function drawStatus(ctx: CanvasRenderingContext2D, state: LockState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y1 = STATUS_RECT.y + 20
  const y2 = STATUS_RECT.y + 40
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('卡') >= 0 || state.notice.indexOf('用完') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.gold) : THEME.textMuted
  const tip = state.hintBar >= 0 ? '金光就是最优下一步' : '蓝光能推,灰的还卡着'
  ctx.fillText(state.noticeTimer > 0 ? state.notice : tip, STATUS_RECT.x + 14, y1, 420)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('蓝箭头 = 推出方向 · 推出后它卡的木条就松了', STATUS_RECT.x + 14, y2, 420)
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

export function resolveRenderPhase(state: LockState, view: LockView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染鲁班锁完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderLock(ctx: CanvasRenderingContext2D, state: LockState, view: LockView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawLock(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关尽解', '六根归位 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '步数用完了', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
