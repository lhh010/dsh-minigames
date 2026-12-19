/**
 * 包饺子（dumpling）纯 Canvas 渲染层：厨房案台居中放当前饺子（皮 / 馅 / 褶），
 * 右侧订单队列卡带耐心条，左侧挤馅计（绿色目标带），底部捏褶扫动轨道与褶点标记。
 * 顶部 HUD（关卡 / 命 / 上桌 / 右锚得分）与右上角 60x24「说明」按钮。渲染末尾按
 * 显式阶段分支（playing / paused / win / over）绘制遮罩，最后在最顶层绘制帮助面板
 * （15-16px，8 行）与「说明」按钮。本模块纯绘制，不修改逻辑。
 */
import {
  THEME,
  accent,
  drawBackground,
  drawOverlay,
  hudPair,
  roundRectPath,
} from '../theme.ts'
import {
  FILL_MAX,
  LEVEL_COUNT,
  MAX_LIVES,
  MARKER_LO,
  MARKER_SPAN,
  VIEW_H,
  VIEW_W,
  bandHalfFor,
  pleatMarker,
  quotaFor,
  readPhase,
  type DumplingState,
  type Phase,
} from './engine.ts'

/** 顶部 HUD 条矩形。 */
export const HUD_RECT = { x: 16, y: 10, w: 556, h: 34 } as const
/** 右上角 60x24 说明按钮矩形。 */
export const HELP_RECT = { x: 584, y: 15, w: 60, h: 24 } as const
/** 左侧挤馅计卡片矩形。 */
export const FILL_RECT = { x: 16, y: 54, w: 120, h: 250 } as const
/** 中间案台（饺子）矩形。 */
export const BOARD_RECT = { x: 148, y: 54, w: 300, h: 250 } as const
/** 右侧订单队列卡片矩形。 */
export const QUEUE_RECT = { x: 460, y: 54, w: 164, h: 250 } as const
/** 底部捏褶轨道矩形。 */
export const TRACK_RECT = { x: 148, y: 316, w: 300, h: 22 } as const
/** 底部状态栏矩形。 */
export const STATUS_RECT = { x: 16, y: 346, w: 608, h: 40 } as const
/** 帮助覆盖面板矩形（仅 helpOpen 时绘于最顶层）。 */
export const HELP_PANEL = { x: 70, y: 60, w: 500, h: 280 } as const

/** 渲染层显式阶段分支。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

/** 视图态：暂停 / 帮助面板开关与累计毫秒（驱动扫动光标与闪光）。 */
export interface DumplingView {
  /** 是否暂停。 */
  paused: boolean
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 累计渲染毫秒数。 */
  clockMs: number
}

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '包饺子 · 规则与技巧',
  '1. 目标：按订单做饺子上桌，每关完成配额；走单 3 次即失败，共 5 关。',
  '2. 铺皮：点击案台铺一张皮。',
  '3. 挤馅：按住左键馅量上升（先快后慢），在绿色目标带内松手最准；',
  '   超过最大值会撑破皮，需重新铺皮。',
  '4. 捏褶：光标沿饺子边左右扫动，经过每个褶点标记时点击；',
  '   越靠近中心越完美，捏歪只掉质量不失败。捏满即自动上桌。',
  '5. 按键：点击案台铺皮 · 按住/松开左键挤馅 · 点击轨道捏褶 · P 暂停 · R 重开 · H 说明。',
]

/** 馅量计读数颜色（接近目标带变绿，超过目标带上限变红）。 */
function meterColor(state: DumplingState): string {
  const order = state.orders[0]
  if (order === undefined) return accent(0)
  const half = bandHalfFor(state.level)
  if (state.fillMeter > order.target + half) return THEME.bad
  if (Math.abs(state.fillMeter - order.target) <= half) return THEME.good
  return accent(0)
}

/** 卡片底板。 */
function drawCard(ctx: CanvasRenderingContext2D, r: { x: number, y: number, w: number, h: number }, radius: number): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
}

/** 顶部 HUD：关卡 / 命 / 上桌进度 / 右锚得分。 */
function drawHud(ctx: CanvasRenderingContext2D, state: DumplingState): void {
  drawCard(ctx, HUD_RECT, 8)
  const y = HUD_RECT.y + 22
  hudPair(ctx, 28, y, '关卡', String(state.level + 1) + '/' + String(LEVEL_COUNT), 'left', accent(5))
  hudPair(ctx, 150, y, '命', String(state.lives) + '/' + String(MAX_LIVES), 'left', state.lives <= 1 ? THEME.bad : THEME.text)
  hudPair(ctx, 260, y, '上桌', String(state.served) + '/' + String(quotaFor(state.level)), 'left', THEME.good)
  hudPair(ctx, HUD_RECT.x + HUD_RECT.w - 12, y, '得分', String(Math.round(state.score)), 'right', THEME.gold)
}

/** 左侧挤馅计：竖直进度条 + 绿色目标带 + 当前订单馅量目标。 */
function drawFillMeter(ctx: CanvasRenderingContext2D, state: DumplingState): void {
  drawCard(ctx, FILL_RECT, 10)
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('馅量', FILL_RECT.x + FILL_RECT.w / 2, FILL_RECT.y + 20)
  const bx = FILL_RECT.x + 42
  const by = FILL_RECT.y + 32
  const bw = 36
  const bh = FILL_RECT.h - 52
  roundRectPath(ctx, bx, by, bw, bh, 8)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  const order = state.orders[0]
  if (order !== undefined) {
    const half = bandHalfFor(state.level)
    const lo = Math.max(0, order.target - half)
    const hi = Math.min(FILL_MAX, order.target + half)
    const gy = by + bh - (hi / FILL_MAX) * bh
    const gh = ((hi - lo) / FILL_MAX) * bh
    ctx.fillStyle = 'rgba(158,206,106,0.28)'
    ctx.fillRect(bx + 2, gy, bw - 4, gh)
  }
  if (state.fillMeter > 0 && state.skin) {
    const fh = (Math.min(FILL_MAX, state.fillMeter) / FILL_MAX) * bh
    roundRectPath(ctx, bx + 4, by + bh - fh, bw - 8, Math.max(4, fh), 5)
    ctx.fillStyle = meterColor(state)
    ctx.fill()
  }
  ctx.strokeStyle = THEME.panelEdge
  roundRectPath(ctx, bx, by, bw, bh, 8)
  ctx.stroke()
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  if (order !== undefined) {
    ctx.fillStyle = THEME.text
    ctx.fillText('目标 ' + Math.round(order.target * 100) + '%', FILL_RECT.x + FILL_RECT.w / 2, by + bh + 16)
  }
}

/** 中间案台：按制作阶段画皮 / 馅 / 褶点；扫动光标在轨道上。 */
function drawBoard(ctx: CanvasRenderingContext2D, state: DumplingState, view: DumplingView): void {
  drawCard(ctx, BOARD_RECT, 12)
  const cx = BOARD_RECT.x + BOARD_RECT.w / 2
  const cy = BOARD_RECT.y + BOARD_RECT.h / 2 - 6
  const stageText = state.stage === 'dough' ? '点击案台铺皮' : state.stage === 'fill' ? (state.holding ? '松手定馅' : '按住左键挤馅') : '经过褶点时点击'
  if (!state.skin) {
    ctx.setLineDash([6, 5])
    ctx.strokeStyle = accent(0)
  } else {
    ctx.setLineDash([])
    ctx.strokeStyle = '#d9c9a3'
  }
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.ellipse(cx, cy, 104, 62, 0, 0, Math.PI * 2)
  ctx.fillStyle = state.skin ? '#efe3c4' : 'rgba(239,227,196,0.08)'
  ctx.fill()
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1
  if (state.skin && state.fillMeter > 0) {
    const r = 14 + 62 * Math.min(FILL_MAX, state.fillMeter) * 0.75
    ctx.beginPath()
    ctx.ellipse(cx, cy + 4, r * 1.25, r * 0.8, 0, 0, Math.PI * 2)
    ctx.fillStyle = '#b07a3c'
    ctx.fill()
  }
 if (state.stage === 'pleat') {
   const total = state.pleats.total
   for (let i = 0; i < total; i += 1) {
     const m = pleatMarker(i, total)
     const ang = Math.PI * (0.15 + 0.7 * m)
     const px = cx + Math.cos(Math.PI - ang) * 104
     const py = cy - Math.sin(ang) * 62
     const done = i < state.pleats.index
      if (done) {
        // 已捏好的褶:从皮边向馅心的一道褶皱纹 + 绿色小点,一眼看出进度。
        const inx = cx + Math.cos(Math.PI - ang) * 66
        const iny = cy - Math.sin(ang) * 38
        ctx.strokeStyle = THEME.good
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(inx, iny)
        ctx.stroke()
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(px, py, 5.5, 0, Math.PI * 2)
        ctx.fillStyle = THEME.good
        ctx.fill()
      } else {
        const next = i === state.pleats.index
        if (next) {
          // 下一个要捏的褶点:金色脉冲光环。
          const pulse = 7 + Math.sin(view.clockMs * 0.01) * 3
          ctx.beginPath()
          ctx.arc(px, py, pulse, 0, Math.PI * 2)
          ctx.strokeStyle = THEME.gold
          ctx.lineWidth = 2
          ctx.stroke()
          ctx.lineWidth = 1
        }
        ctx.beginPath()
        ctx.arc(px, py, 5, 0, Math.PI * 2)
        ctx.fillStyle = next ? THEME.gold : accent(3)
        ctx.fill()
      }
   }
 }
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(stageText, cx, BOARD_RECT.y + BOARD_RECT.h - 16, BOARD_RECT.w - 24)
}

/** 右侧订单队列：队首放大，后续缩略；耐心条随等待变短。 */
function drawQueue(ctx: CanvasRenderingContext2D, state: DumplingState): void {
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
    ctx.fillText('馅 ' + Math.round(o.target * 100) + '% · 褶 ' + o.pleats, QUEUE_RECT.x + 18, ry + 20, QUEUE_RECT.w - 36)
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

/** 底部捏褶轨道：左右扫动光标 + 褶点刻度 + 完美/不错窗口示意。 */
function drawTrack(ctx: CanvasRenderingContext2D, state: DumplingView & { state: DumplingState }): void {
  const s = state.state
  roundRectPath(ctx, TRACK_RECT.x, TRACK_RECT.y, TRACK_RECT.w, TRACK_RECT.h, 11)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  const x0 = TRACK_RECT.x + 12
  const x1 = TRACK_RECT.x + TRACK_RECT.w - 12
  const span = x1 - x0
  if (s.stage === 'pleat') {
    for (let i = 0; i < s.pleats.total; i += 1) {
      const mx = x0 + pleatMarker(i, s.pleats.total) * span
      ctx.fillStyle = i < s.pleats.index ? THEME.good : accent(3)
      ctx.fillRect(mx - 1.5, TRACK_RECT.y + 4, 3, TRACK_RECT.h - 8)
    }
  }
  const active = s.stage === 'pleat'
  const cursorX = x0 + (active ? s.sweep.t : 0.5 + 0.5 * Math.sin(state.clockMs / 600)) * span
  ctx.beginPath()
  ctx.moveTo(cursorX, TRACK_RECT.y - 4)
  ctx.lineTo(cursorX - 6, TRACK_RECT.y - 12)
  ctx.lineTo(cursorX + 6, TRACK_RECT.y - 12)
  ctx.closePath()
  ctx.fillStyle = active ? THEME.gold : THEME.textMuted
  ctx.fill()
}

/** 底部状态栏：阶段提示短讯（限宽）+ 右锚快捷键。 */
function drawStatus(ctx: CanvasRenderingContext2D, state: DumplingState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 25
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.noticeTimer > 0 ? (state.notice.indexOf('撑破') >= 0 || state.notice.indexOf('走单') >= 0 ? THEME.bad : THEME.good) : THEME.textMuted
  ctx.fillText(state.noticeTimer > 0 ? state.notice : 'P 暂停 · R 重开 · H 说明', STATUS_RECT.x + 14, y, 300)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点击案台铺皮 · 按住挤馅 · 点击捏褶', STATUS_RECT.x + STATUS_RECT.w - 14, y, 260)
}

/** 关卡横幅（开局淡出）。 */
function drawBanner(ctx: CanvasRenderingContext2D, state: DumplingState): void {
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

/** 帮助覆盖面板（15-16px 大字，共 8 行；仅在 helpOpen 时绘于最顶层）。 */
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
  ctx.fillStyle = THEME.text
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 36 + i * 30, HELP_PANEL.w - 48)
  }
}

/** 右上角 60x24 说明按钮（永远绘于整帧最后，保证任何阶段可点）。 */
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

/** 判定逻辑坐标是否落在说明按钮内。 */
export function helpButtonHit(x: number, y: number): boolean {
  return x >= HELP_RECT.x && x <= HELP_RECT.x + HELP_RECT.w && y >= HELP_RECT.y && y <= HELP_RECT.y + HELP_RECT.h
}

/** 判定逻辑坐标是否落在案台内。 */
export function boardHit(x: number, y: number): boolean {
  return x >= BOARD_RECT.x && x <= BOARD_RECT.x + BOARD_RECT.w && y >= BOARD_RECT.y && y <= BOARD_RECT.y + BOARD_RECT.h
}

/** 判定逻辑坐标是否落在捏褶轨道内（含上方光标区域）。 */
export function trackHit(x: number, y: number): boolean {
  return x >= TRACK_RECT.x && x <= TRACK_RECT.x + TRACK_RECT.w && y >= TRACK_RECT.y - 14 && y <= TRACK_RECT.y + TRACK_RECT.h
}

/** 由逻辑阶段与视图态解析显式渲染分支。 */
export function resolveRenderPhase(state: DumplingState, view: DumplingView): RenderPhase {
  const phase: Phase = readPhase(state)
  if (phase === 'win' || phase === 'over') return phase
  if (view.paused) return 'paused'
  return 'playing'
}

/**
 * 渲染包饺子完整一帧。
 * 绘制顺序：背景 → HUD → 挤馅计 → 案台 → 订单队列 → 捏褶轨道 → 状态栏 → 横幅 →
   按显式阶段分支（playing / paused / win / over）绘制遮罩 → 最末尾绘制帮助面板
   （helpOpen 时）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态（暂停 / 帮助 / 时钟）。
 */
export function renderDumpling(ctx: CanvasRenderingContext2D, state: DumplingState, view: DumplingView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
 drawFillMeter(ctx, state)
 drawBoard(ctx, state, view)
 drawQueue(ctx, state)
  drawTrack(ctx, { ...view, state })
  drawStatus(ctx, state)
  drawBanner(ctx, state)
  const mode = resolveRenderPhase(state, view)
  if (mode === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  } else if (mode === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五关全通', '点击或按 R 再来一局', THEME.gold)
  } else if (mode === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '走单太多', '点击或按 R 重来', THEME.bad)
  } else if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
