/**
 * 拉坯陶艺渲染：左侧转轮（实线当前坯体 + 虚线目标轮廓 + 旋转纹理
 * 线 + 工作带高亮 + 裂纹红显），右侧目标曲线预览（容差带绿区），中间
 * 操作提示与进窑按钮。纯绘制 + 布局导出（index.ts 用同一份布局做命中
 * 测试）。说明按钮与帮助面板画在整个渲染函数最末尾，保证任何阶段都
 * 盖在棋盘与 overlay 之上。
 */
import { THEME, accent, glow, noGlow, roundRectPath, drawBackground, drawOverlay, hudPair } from '../theme.ts'
import { CRACK_MARGIN, levelConfig, evaluateError, type PotteryState } from './engine.ts'

/** 逻辑画布尺寸（fitCanvas 负责自适应缩放）。 */
export const LOGICAL_W = 720
export const LOGICAL_H = 480

/** 一个矩形（逻辑坐标）。 */
export interface Rect { x: number, y: number, w: number, h: number }

/** 转轮几何：中轴 x、顶/底 y、命中区。 */
const AXIS_X = 190
const TOP_Y = 70
const BOT_Y = 434
/** 转轮命中区（index.ts 判按住推坯）。 */
export const WHEEL_HIT: Rect = { x: 40, y: 60, w: 292, h: 380 }

/** 右侧目标预览面板。 */
export const PREVIEW: Rect = { x: 484, y: 70, w: 216, h: 364 }
const PREV_AXIS_X = 560
const PREV_SCALE = 0.72

/** 进窑按钮（中列底部）。 */
export const KILN_BTN: Rect = { x: 344, y: 396, w: 104, h: 34 }
/** 说明按钮（60x24，右下角）。 */
export const HELP_BTN: Rect = { x: 636, y: 446, w: 60, h: 24 }

/** 渲染选项：阶段标志（每个状态都有画面）、动画时钟、帮助面板。 */
export interface RenderOptions {
  /** 暂停（P）。 */
  paused: boolean
  /** 烧制失败结束。 */
  over: boolean
  /** 全关通关。 */
  win: boolean
  /** 毫秒时钟（旋转纹理线动画用）。 */
  timeMs: number
  /** 说明面板是否展开。 */
  helpOpen: boolean
}

/** 点是否在矩形内。 */
function inside(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h
}

/** 转轮命中（index.ts 判按住推坯）。 */
export function wheelHit(x: number, y: number): boolean {
  return inside(WHEEL_HIT, x, y)
}

/** 进窑按钮命中。 */
export function kilnButtonHit(x: number, y: number): boolean {
  return inside(KILN_BTN, x, y)
}

/** 说明按钮命中。 */
export function helpButtonHit(x: number, y: number): boolean {
  return inside(HELP_BTN, x, y)
}

/** 第 i 带的中心 y 与带高（主视图）。 */
function bandY(state: PotteryState, i: number): { y: number, h: number } {
  const h = (BOT_Y - TOP_Y) / state.bands.length
  return { y: BOT_Y - (i + 1) * h, h }
}

/** 坯体轮廓路径（左右镜像，index 0 = 底部）。 */
function profilePath(ctx: CanvasRenderingContext2D, state: PotteryState, radiusAt: (i: number) => number): void {
  const n = state.bands.length
  ctx.beginPath()
  // 左侧自底向顶。
  for (let i = 0; i < n; i += 1) {
    const b = bandY(state, i)
    const r = radiusAt(i)
    if (i === 0) ctx.moveTo(AXIS_X - r, b.y + b.h)
    else ctx.lineTo(AXIS_X - r, b.y + b.h / 2)
  }
  // 顶面横线。
  const top = bandY(state, n - 1)
  ctx.lineTo(AXIS_X + radiusAt(n - 1), top.y + top.h / 2)
  // 右侧自顶向底。
  for (let i = n - 1; i >= 0; i -= 1) {
    const b = bandY(state, i)
    ctx.lineTo(AXIS_X + radiusAt(i), b.y + b.h / 2)
  }
  ctx.closePath()
}

/** 画转轮：底座、主轴、目标虚线、实线坯体、旋转纹理、工作带、裂纹。 */
function drawWheel(ctx: CanvasRenderingContext2D, state: PotteryState, opts: RenderOptions): void {
  // 底座。
  roundRectPath(ctx, AXIS_X - 150, BOT_Y, 300, 18, 9)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  // 主轴。
  ctx.strokeStyle = THEME.panelEdge
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(AXIS_X, TOP_Y - 8)
  ctx.lineTo(AXIS_X, BOT_Y)
  ctx.stroke()
  ctx.setLineDash([])

  // 目标轮廓（虚线，左右镜像）。
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.5
  ctx.setLineDash([6, 5])
  profilePath(ctx, state, i => state.target[i]!)
  ctx.stroke()
  ctx.setLineDash([])

  // 实线坯体。
  profilePath(ctx, state, i => state.bands[i]!)
  ctx.fillStyle = '#c98a5e'
  ctx.fill()
  ctx.strokeStyle = '#e0b48a'
  ctx.lineWidth = 2
  ctx.stroke()

  // 旋转纹理线：每带三条斜线，相位随时间平移，模拟转动。
  const n = state.bands.length
  ctx.strokeStyle = 'rgba(74,44,26,0.5)'
  ctx.lineWidth = 1
  const phase = (opts.timeMs / 1000) * 26
  ctx.beginPath()
  for (let i = 0; i < n; i += 1) {
    const b = bandY(state, i)
    const r = state.bands[i]!
    for (let k = 0; k < 3; k += 1) {
      const u = (((phase + k * 40 + i * 13) % 120) + 120) % 120 / 120
      const x = AXIS_X - r + u * r * 2
      ctx.moveTo(x, b.y + b.h)
      ctx.lineTo(x + 8, b.y)
    }
  }
  ctx.stroke()

  // 工作带高亮 + 上下箭头。
  if (!opts.paused && !opts.over && !opts.win) {
    const b = bandY(state, state.workBand)
    ctx.fillStyle = 'rgba(122,162,247,0.22)'
    ctx.fillRect(AXIS_X - 160, b.y, 320, b.h)
    ctx.strokeStyle = accent(0)
    ctx.lineWidth = 1
    ctx.strokeRect(AXIS_X - 160, b.y + 0.5, 320, b.h - 1)
    ctx.fillStyle = accent(0)
    ctx.font = 'bold 14px system-ui, sans-serif'
    ctx.textAlign = 'center'
    if (state.workBand > 0) ctx.fillText('▲', AXIS_X - 175, b.y + b.h / 2 + 5)
    if (state.workBand < n - 1) ctx.fillText('▼', AXIS_X + 175, b.y + b.h / 2 + 5)
  }

  // 裂纹：红显 + 警示线。
  for (let i = 0; i < n; i += 1) {
    if (state.crack[i]! <= 0.02) continue
    const b = bandY(state, i)
    const r = state.bands[i]!
    ctx.globalAlpha = 0.25 + state.crack[i]! * 0.55
    ctx.fillStyle = THEME.bad
    ctx.fillRect(AXIS_X - r, b.y, r * 2, b.h)
    ctx.strokeStyle = THEME.bad
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(AXIS_X - r * 0.6, b.y + b.h)
    ctx.lineTo(AXIS_X - r * 0.2, b.y)
    ctx.moveTo(AXIS_X + r * 0.5, b.y + b.h)
    ctx.lineTo(AXIS_X + r * 0.1, b.y)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
}

/** 右侧目标预览：容差带绿区 + 目标虚线 + 误差读数（右锚定）。 */
function drawPreview(ctx: CanvasRenderingContext2D, state: PotteryState): void {
  const cfg = levelConfig(state.level)
  roundRectPath(ctx, PREVIEW.x, PREVIEW.y, PREVIEW.w, PREVIEW.h, 10)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()

  const n = state.bands.length
  const h = (PREVIEW.y + PREVIEW.h - 20 - (PREVIEW.y + 34)) / n
  const yOf = (i: number): number => PREVIEW.y + PREVIEW.h - 20 - (i + 1) * h
  // 容差带（绿区，左右镜像）。
  ctx.fillStyle = 'rgba(158,206,106,0.16)'
  for (let i = 0; i < n; i += 1) {
    const r = state.target[i]! * PREV_SCALE
    ctx.fillRect(PREV_AXIS_X - r - cfg.tolerance * PREV_SCALE, yOf(i), (r + cfg.tolerance * PREV_SCALE) * 2, h + 0.5)
  }
  // 目标虚线。
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.5
  ctx.setLineDash([5, 4])
  ctx.beginPath()
  for (let i = 0; i < n; i += 1) {
    const r = state.target[i]! * PREV_SCALE
    const y = yOf(i) + h / 2
    if (i === 0) ctx.moveTo(PREV_AXIS_X - r, y)
    else ctx.lineTo(PREV_AXIS_X - r, y)
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    const r = state.target[i]! * PREV_SCALE
    ctx.lineTo(PREV_AXIS_X + r, yOf(i) + h / 2)
  }
  ctx.stroke()
  ctx.setLineDash([])
  // 当前坯体迷你投影（实线，直读偏差）。
  ctx.strokeStyle = '#e0b48a'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  for (let i = 0; i < n; i += 1) {
    const r = state.bands[i]! * PREV_SCALE
    const y = yOf(i) + h / 2
    if (i === 0) ctx.moveTo(PREV_AXIS_X - r, y)
    else ctx.lineTo(PREV_AXIS_X - r, y)
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    ctx.lineTo(PREV_AXIS_X + state.bands[i]! * PREV_SCALE, yOf(i) + h / 2)
  }
  ctx.stroke()

  // 标题（左）与误差读数（右锚定，动态定宽），同一行净距 > 20px。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('目标曲线', PREVIEW.x + 12, PREVIEW.y + 22)
  hudPair(ctx, PREVIEW.x + PREVIEW.w - 10, PREVIEW.y + 22, '误差', evaluateError(state).toFixed(1), 'right')
}

/** 中列：操作提示 + 进窑按钮。 */
function drawControls(ctx: CanvasRenderingContext2D, state: PotteryState): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('按住坯体：外推', 336, 150)
  ctx.fillText('松手：自然收缩', 336, 174)
  ctx.fillText('↑/↓ 滚轮：换带', 336, 198)
  ctx.fillText('推过虚线 ' + CRACK_MARGIN + 'px', 336, 222)
  ctx.fillText('会开裂，松劲修复', 336, 246)

  const firedLeft = 3 - state.fired
  roundRectPath(ctx, KILN_BTN.x, KILN_BTN.y, KILN_BTN.w, KILN_BTN.h, 8)
  ctx.fillStyle = '#b4633a'
  glow(ctx, '#e0af68', 10)
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = '#e0af68'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#fff3e6'
  ctx.font = '600 14px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('进窑 ' + state.fired + '/3', KILN_BTN.x + KILN_BTN.w / 2, KILN_BTN.y + 22)
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('剩 ' + firedLeft + ' 件', KILN_BTN.x + KILN_BTN.w / 2, KILN_BTN.y + KILN_BTN.h + 16)
}

/** 说明按钮（渲染末尾、最上层）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  roundRectPath(ctx, HELP_BTN.x, HELP_BTN.y, HELP_BTN.w, HELP_BTN.h, 6)
  ctx.fillStyle = open ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = open ? '#15151b' : THEME.text
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(open ? '关闭' : '说明', HELP_BTN.x + HELP_BTN.w / 2, HELP_BTN.y + 16)
}

const HELP_LINES = [
  '转轮上的坯体沿中轴对称，按高度分成若干带。',
  '按住鼠标（左/右任一侧）把当前带向外推，半径变大。',
  '松手后超过目标的部分会自然收缩回落。',
  '↑/↓ 或滚轮上下切换当前工作带。',
  '把实线坯体推到贴合虚线目标曲线即成形。',
  '推得远超目标（' + CRACK_MARGIN + 'px 以上）会开裂：松劲可修复。',
  '成形后点「进窑」或按 K 烧制记分，每关烧 3 件。',
  '三件平均误差低于阈值过关；共 5 关，容差逐关变窄。',
]

/** 帮助面板（渲染最末尾、盖在一切之上，任何阶段可开合）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const w = 680
  const h = 420
  const x = (LOGICAL_W - w) / 2
  const y = (LOGICAL_H - h) / 2
  roundRectPath(ctx, x, y, w, h, 10)
  ctx.fillStyle = 'rgba(20,20,30,0.96)'
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 20px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('拉坯陶艺 规则说明', LOGICAL_W / 2, y + 40)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, x + 28, y + 82 + i * 30)
  }
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点右下角「说明」或按 H 关闭 · 暂停/结束时也能看', LOGICAL_W / 2, y + h - 18)
}

/**
 * 整幅渲染：背景 → HUD → 转轮 → 预览 → 中列 → 底部提示 → 粒子 →
 * 暂停/结束/通关 overlay → 说明按钮 → 帮助面板（最后两步永远最上层）。
 * 按 opts 的状态字段显式分支，每个状态都有画面。
 */
export function renderPottery(
  ctx: CanvasRenderingContext2D,
  state: PotteryState,
  opts: RenderOptions,
  particles?: { tick(ctx: CanvasRenderingContext2D, dtMs: number): void },
  dtMs = 16,
): void {
  drawBackground(ctx, LOGICAL_W, LOGICAL_H)
  ctx.textBaseline = 'alphabetic'

  // HUD 行：四组文字同一水平带，相邻组净距均 > 20px。
  hudPair(ctx, 24, 26, '关卡', state.level + '/' + 5)
  hudPair(ctx, 150, 26, '作品', (state.fired + 1) + '/' + 3)
  const cfg = levelConfig(state.level)
  const avg = state.results.length > 0
    ? state.results.reduce((a, b) => a + b, 0) / state.results.length
    : 0
  hudPair(ctx, LOGICAL_W - 24, 26, '平均误差', avg.toFixed(1) + '/' + cfg.threshold.toFixed(1), 'right')

  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('实线 = 当前坯体 · 虚线 = 目标轮廓', 24, 52)
  // 得分（右锚定动态文本，与左侧提示同行净距 > 20px）。
  hudPair(ctx, LOGICAL_W - 24, 52, '得分', String(state.score), 'right')

  drawWheel(ctx, state, opts)
  drawPreview(ctx, state)
  drawControls(ctx, state)

  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('↑/↓ 滚轮换带 · 按住推进 · K 进窑 · H 说明 · P 暂停 · R 重开', 280, 470)

  particles?.tick(ctx, dtMs)

  if (opts.over) {
    drawOverlay(ctx, LOGICAL_W, LOGICAL_H, '烧裂了', '平均误差超阈 · 按 R 重开本关', THEME.bad)
  } else if (opts.win) {
    drawOverlay(ctx, LOGICAL_W, LOGICAL_H, '出师了', '五关全部达标 · 按 R 再来一轮', THEME.good)
  } else if (opts.paused) {
    drawOverlay(ctx, LOGICAL_W, LOGICAL_H, '暂停', '按 P 继续拉坯', THEME.gold)
  }

  drawHelpButton(ctx, opts.helpOpen)
  if (opts.helpOpen) drawHelpPanel(ctx)
}
