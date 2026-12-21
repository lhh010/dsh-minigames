/**
 * 鲑鱼洄游(salmonrun)纯 Canvas 渲染层:侧视河流,相机水平跟随鲑鱼;画回水湾(缓流区)、
 * 瀑布(竖墙 + 跃起窗口高亮)、熊(岸边,挥爪前显示预警弧)、鲑鱼(冲刺时尾迹)、体力条。
 * 顶部 HUD(关卡 / 命 / 进度 / 右锚得分)与右上角 60x24「说明」按钮。渲染末尾按显式
 * 阶段分支(playing / paused / win / over)绘制遮罩,最后在最顶层绘制帮助面板与按钮。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  BEAR_R,
  BEAR_WARN,
  LEVEL_COUNT,
  MAX_LIVES,
  RIVER_LEN,
  VIEW_H,
  VIEW_W,
  leapWindowFor,
  readPhase,
  type Phase,
  type SalmonState,
} from './engine.ts'

export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 河道视口矩形。 */
export const RIVER_RECT = { x: 16, y: 54, w: 608, h: 270 } as const
/** 底部状态栏。 */
export const STATUS_RECT = { x: 16, y: 332, w: 608, h: 54 } as const
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

/** 河道中线 y(视口内)。 */
const RIVER_MID = RIVER_RECT.y + RIVER_RECT.h / 2
/** 每逻辑 x 单位对应像素。 */
const PX_PER_X = 0.5
/** 每逻辑 y 单位对应像素。 */
const PX_PER_Y = 0.6

export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

export interface SalmonView {
  paused: boolean
  helpOpen: boolean
  clockMs: number
}

/** 世界 x → 屏幕 x(相机跟随鲑鱼,鲑鱼固定在视口 1/3 处)。 */
function sx(worldX: number, camX: number): number {
  return RIVER_RECT.x + (worldX - camX) * PX_PER_X
}

/** 世界 y(0 为河中线) → 屏幕 y。 */
function sy(worldY: number): number {
  return RIVER_MID - worldY * PX_PER_Y * 0.5
}

const HELP_LINES: readonly string[] = [
  '鲑鱼洄游 · 规则与技巧',
  '1. 目标:在时限内逆流游到最右的产卵场,共 5 关;被熊拍到 3 次或超时即失败。',
  '2. 冲刺:按住左键/空格逆流前进(耗体力);松开漂流会缓体力但被水往下推。',
  '   体力耗尽会力竭 1 秒无法冲刺——看体力条安排节奏。',
  '3. 回水湾(岸边浅色区):水流不推、体力恢复 ×3,是歇脚处。',
  '4. 瀑布:游到瀑布前的金色窗口内按跃(空格/上键)即可越过;到跟前再按。',
  '5. 熊:岸边红色弧是预警,1 秒后落爪——往河中心躲(y 向 0)或加速冲过。',
  '6. 按住左键/空格冲刺 · 到瀑布窗口按跃 · P 暂停 · R 重开 · H 说明。',
]

function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

function drawHud(ctx: CanvasRenderingContext2D, state: SalmonState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '命', String(state.lives) + '/' + String(MAX_LIVES), 'left', state.lives <= 1 ? THEME.bad : THEME.text)
  const pct = Math.round((state.x / RIVER_LEN) * 100)
  hudPair(ctx, 250, y, '进度', pct + '%', 'left', THEME.good)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 河道:水、两岸、回水湾、瀑布、产卵场、熊、鲑鱼。 */
function drawRiver(ctx: CanvasRenderingContext2D, state: SalmonState, view: SalmonView): void {
  drawCard(ctx, RIVER_RECT, 12)
  ctx.save()
  roundRectPath(ctx, RIVER_RECT.x, RIVER_RECT.y, RIVER_RECT.w, RIVER_RECT.h, 12)
  ctx.clip()
  // 水面。
  ctx.fillStyle = '#1b3a5a'
  ctx.fillRect(RIVER_RECT.x, RIVER_RECT.y, RIVER_RECT.w, RIVER_RECT.h)
  const camX = Math.max(0, Math.min(RIVER_LEN, state.x)) - (RIVER_RECT.w / PX_PER_X) / 3
  // 流线(表现水流向左)。
  ctx.strokeStyle = 'rgba(125,207,255,0.18)'
  ctx.lineWidth = 1
  for (let i = 0; i < 9; i += 1) {
    const yy = RIVER_RECT.y + 30 + i * 26
    const off = ((view.clockMs * 0.04 + i * 37) % 80)
    ctx.beginPath()
    for (let xx = -80; xx < RIVER_RECT.w + 80; xx += 40) {
      ctx.moveTo(RIVER_RECT.x + xx - off, yy)
      ctx.lineTo(RIVER_RECT.x + xx - off + 22, yy)
    }
    ctx.stroke()
  }
  // 两岸。
  ctx.fillStyle = '#3a3250'
  ctx.fillRect(RIVER_RECT.x, RIVER_RECT.y, RIVER_RECT.w, 28)
  ctx.fillRect(RIVER_RECT.x, RIVER_RECT.y + RIVER_RECT.h - 28, RIVER_RECT.w, 28)
  // 回水湾:岸边浅色区。
  for (const e of state.eddies) {
    const x0 = sx(e.x0, camX)
    const x1 = sx(e.x1, camX)
    ctx.fillStyle = 'rgba(158,206,106,0.22)'
    if (e.y < 0) ctx.fillRect(x0, RIVER_RECT.y + 28, x1 - x0, 70)
    else ctx.fillRect(x0, RIVER_RECT.y + RIVER_RECT.h - 98, x1 - x0, 70)
    ctx.fillStyle = THEME.good
    ctx.font = '600 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('回水湾', (x0 + x1) / 2, e.y < 0 ? RIVER_RECT.y + 44 : RIVER_RECT.y + RIVER_RECT.h - 36)
  }
  // 瀑布:竖墙,跃起窗口内金色高亮。
  for (const f of state.falls) {
    const fx = sx(f.x, camX)
    if (fx < RIVER_RECT.x - 40 || fx > RIVER_RECT.x + RIVER_RECT.w + 40) continue
    const inWin = Math.abs(f.x - state.x) <= leapWindowFor(state.level)
    ctx.fillStyle = '#9fd3e8'
    ctx.fillRect(fx - 6, RIVER_RECT.y + 28, 12, RIVER_RECT.h - 56)
    ctx.fillStyle = 'rgba(255,255,255,0.5)'
    ctx.fillRect(fx - 2, RIVER_RECT.y + 28, 4, RIVER_RECT.h - 56)
    if (inWin && !state.leaping) {
      const pulse = 0.5 + Math.sin(view.clockMs * 0.012) * 0.3
      ctx.fillStyle = 'rgba(224,175,104,' + pulse.toFixed(2) + ')'
      const wx0 = sx(f.x - leapWindowFor(state.level), camX)
      const wx1 = sx(f.x + leapWindowFor(state.level), camX)
      ctx.fillRect(wx0, RIVER_RECT.y + 28, wx1 - wx0, RIVER_RECT.h - 56)
      ctx.fillStyle = THEME.gold
      ctx.font = 'bold 14px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('按跃！', fx, RIVER_RECT.y + 50)
    }
  }
  // 产卵场(最右)。
  const gx = sx(RIVER_LEN - 40, camX)
  if (gx < RIVER_RECT.x + RIVER_RECT.w + 40) {
    ctx.fillStyle = 'rgba(224,175,104,0.25)'
    ctx.fillRect(gx, RIVER_RECT.y + 28, 40, RIVER_RECT.h - 56)
    ctx.fillStyle = THEME.gold
    ctx.font = '600 12px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText('产卵场', gx + 6, RIVER_RECT.y + 48)
  }
  // 熊:岸边,预警期画弧。
  for (const b of state.bears) {
    const bx = sx(b.x, camX)
    if (bx < RIVER_RECT.x - 60 || bx > RIVER_RECT.x + RIVER_RECT.w + 60) continue
    const by = sy(b.y)
    const top = b.y < 0
    ctx.fillStyle = '#6b4a2b'
    ctx.beginPath()
    ctx.arc(bx, top ? RIVER_RECT.y + 22 : RIVER_RECT.y + RIVER_RECT.h - 22, 13, 0, Math.PI * 2)
    ctx.fill()
    if (b.timer < 0) {
      const k = 1 + b.timer / BEAR_WARN
      ctx.strokeStyle = k < 0.6 ? THEME.gold : THEME.bad
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(bx, by, BEAR_R * PX_PER_Y * 0.5, 0, Math.PI * 2)
      ctx.stroke()
      ctx.lineWidth = 1
    }
  }
  // 鲑鱼。
  const px = sx(state.x, camX)
  const py = sy(state.y) - (state.leaping ? Math.sin((1 - state.leapT / 0.6) * Math.PI) * 40 : 0)
  if (state.thrusting) {
    ctx.strokeStyle = 'rgba(125,207,255,0.35)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(px - 30, py)
    ctx.lineTo(px - 8, py)
    ctx.stroke()
    ctx.lineWidth = 1
  }
  ctx.fillStyle = state.tired > 0 ? THEME.textMuted : '#e8896a'
  ctx.beginPath()
  ctx.ellipse(px, py, 16, 8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(px - 14, py)
  ctx.lineTo(px - 26, py - 8)
  ctx.lineTo(px - 26, py + 8)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#1b1b26'
  ctx.beginPath()
  ctx.arc(px + 8, py - 2, 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 底部:体力条 + 时限 + 提示 + 快捷键。 */
function drawStatus(ctx: CanvasRenderingContext2D, state: SalmonState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 22
  hudPair(ctx, STATUS_RECT.x + 14, y, '体力', '', 'left')
  const bx = STATUS_RECT.x + 52
  const bw = 200
  roundRectPath(ctx, bx, y - 8, bw, 12, 6)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  const sw = Math.round(bw * Math.max(0, Math.min(1, state.stamina / 100)))
  if (sw > 2) {
    roundRectPath(ctx, bx, y - 8, sw, 12, 6)
    ctx.fillStyle = state.stamina < 25 ? THEME.bad : state.stamina < 50 ? THEME.gold : THEME.good
    ctx.fill()
  }
  ctx.strokeStyle = THEME.panelEdge
  roundRectPath(ctx, bx, y - 8, bw, 12, 6)
  ctx.stroke()
  hudPair(ctx, STATUS_RECT.x + STATUS_RECT.w - 14, y, '时间', String(Math.max(0, Math.ceil(state.limit - state.time))) + 's', 'right', state.limit - state.time < 15 ? THEME.bad : THEME.text)
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  const bad = state.notice.indexOf('拍到') >= 0 || state.notice.indexOf('冲力') >= 0
  ctx.fillStyle = state.noticeTimer > 0 ? (bad ? THEME.bad : THEME.good) : THEME.textMuted
  ctx.fillText(state.noticeTimer > 0 ? state.notice : (state.tired > 0 ? '力竭了,歇一下' : '按住左键/空格冲刺'), STATUS_RECT.x + 14, STATUS_RECT.y + 44, 320)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('按住冲刺 · 到瀑布窗口按跃 · P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 14, STATUS_RECT.y + 44)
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
  ctx.font = '500 14px system-ui, sans-serif'
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillStyle = THEME.text
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 36 + i * 28, HELP_PANEL.w - 48)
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

export function resolveRenderPhase(state: SalmonState, view: SalmonView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染鲑鱼洄游完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export function renderSalmon(ctx: CanvasRenderingContext2D, state: SalmonState, view: SalmonView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawRiver(ctx, state, view)
  drawStatus(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '洄游成功', '到达产卵场 · 按 R 或点击再来一轮', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, state.lives <= 0 ? '被熊拍住了' : '没能赶上', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
