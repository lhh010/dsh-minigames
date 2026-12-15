/**
 * 萤火虫（firefly）纯 Canvas 渲染层：俯视夜间池塘（深蓝水面、涟漪、芦苇），
 * 未亮灯笼为暗色纸灯笼并显示燃料进度弧，点亮后暖黄发光；青蛙为绿身双目，
 * 伸舌时画粉色舌头与红色虚线舌程；萤火虫为随闪烁相位呼吸的黄色光点，并画出
 * 它们到诱饵的吸引细线；诱饵为白色光点，外圈弧线表示虫群兴趣（厌倦度）。顶部
 * HUD（关卡、灯笼、萤火虫、右锚时间与得分）、右上角 60x24「说明」按钮、底部
 * 状态栏（左动态提示限宽 + 右锚快捷键）。渲染末尾按显式阶段分支绘制遮罩
 * （playing / paused / over / win），最后在最顶层绘制帮助面板（15-16px，8 行）
 * 与「说明」按钮。本模块纯绘制，不修改游戏逻辑状态，不含反引号模板字符串。
 */
import { THEME, accent, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath } from '../theme.ts'
import {
  FROG_RADIUS,
  LANTERN_NEED,
  LANTERN_RADIUS,
  LEVEL_COUNT,
  LIGHT_RANGE,
  POND,
  PULL_RANGE,
  VIEW_H,
  VIEW_W,
  type FireflyState,
} from './engine.ts'

/** 逻辑矩形描述。 */
export interface Rect {
  /** 左上角 x。 */
  x: number
  /** 左上角 y。 */
  y: number
  /** 宽度。 */
  w: number
  /** 高度。 */
  h: number
}

/** 顶部 HUD 面板矩形（12..644 x 10..44）。 */
export const HUD_RECT: Rect = { x: 12, y: 10, w: 632, h: 34 }
/** 右上角 60x24 说明按钮矩形（656..716 x 10..34，与 HUD 间距 12px）。 */
export const HELP_RECT: Rect = { x: 656, y: 10, w: 60, h: 24 }
/** 底部状态栏矩形（12..716 x 446..470）。 */
export const STATUS_RECT: Rect = { x: 12, y: 446, w: 704, h: 24 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，40..680 x 60..420）。 */
export const HELP_PANEL: Rect = { x: 40, y: 60, w: 640, h: 360 }

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'over' | 'win'

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '萤火虫 · 规则与技巧',
  '1. 目标：点亮全部灯笼过关，共 5 关；超时或萤火虫不够即失败。',
  '2. 诱饵：移动鼠标把萤火虫引到未亮灯笼旁，空格 / 点击点灯，一盏需 3 只。',
  '3. 厌倦：诱饵静止太久虫群失去兴趣（外圈变短），小幅画圈才能维持吸引。',
  '4. 青蛙：红虚线圈内会被舌头吃掉，诱饵靠近会震晕 1 秒，带着虫群绕开。',
  '5. 走太快会甩掉虫群；飞出池塘的萤火虫丢失，总数有限，别浪费。',
  '6. 第 5 关：6 盏灯笼、4 只青蛙，厌倦更快、萤火虫余量更少。',
  '7. 按键：空格 / 点击 点灯 · P 暂停 · R 重开 · H 说明。',
]

/** 水面色。 */
const WATER = '#0f2436'
/** 水面描边色。 */
const WATER_EDGE = '#2a4a63'
/** 萤火虫光色。 */
const FLY_COLOR = '#ffe066'
/** 诱饵光色。 */
const LURE_COLOR = '#f5f3ff'

/** 点是否落在矩形内部。 */
function inside(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export function helpButtonHit(x: number, y: number): boolean {
  return inside(HELP_RECT, x, y)
}

/**
 * 根据逻辑状态解析显式渲染阶段。
 * @param state - 对局状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: FireflyState): RenderPhase {
  if (state.paused && state.phase === 'playing') return 'paused'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'over') return 'over'
  return 'playing'
}

/** 将秒数格式化为等宽分秒文本（如 01:45）。 */
function formatTime(sec: number): string {
  const whole = Math.max(0, Math.ceil(sec))
  const m = Math.floor(whole / 60)
  const s = whole % 60
  const mm = m < 10 ? '0' + m : String(m)
  const ss = s < 10 ? '0' + s : String(s)
  return mm + ':' + ss
}

/** 绘制通用圆角底板。 */
function drawCard(ctx: CanvasRenderingContext2D, rect: Rect, r = 10): void {
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, r)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 虚线圆。 */
function dashedCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.beginPath()
  ctx.setLineDash([6, 6])
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
}

/** 顶部 HUD：左三项 + 右锚时间与得分（同水平带净距均 >= 20px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: FireflyState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 32
  const lit = state.lanterns.filter((l) => l.lit).length
  hudPair(ctx, 20, y, '关卡', state.level + '/' + LEVEL_COUNT, 'left', THEME.text)
  hudPair(ctx, 120, y, '灯笼', lit + '/' + state.lanterns.length, 'left', accent(3))
  hudPair(ctx, 260, y, '萤火虫', String(state.fireflies.length), 'left', FLY_COLOR)
  hudPair(ctx, 520, y, '时间', formatTime(state.time), 'right', state.time < 10 ? THEME.bad : THEME.text)
  hudPair(ctx, 632, y, '得分', String(state.score), 'right', THEME.gold)
}

/** 池塘：深蓝水面 + 确定性涟漪 + 四边芦苇。 */
function drawPond(ctx: CanvasRenderingContext2D): void {
  roundRectPath(ctx, POND.x, POND.y, POND.w, POND.h, 18)
  ctx.fillStyle = WATER
  ctx.fill()
  ctx.strokeStyle = WATER_EDGE
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.lineWidth = 1
  // 确定性涟漪：按索引取伪随机位置与半径。
  ctx.strokeStyle = 'rgba(125,207,255,0.12)'
  for (let i = 0; i < 14; i += 1) {
    const fx = Math.sin(i * 12.9898) * 0.5 + 0.5
    const fy = Math.sin(i * 78.233 + 1.7) * 0.5 + 0.5
    const cx = POND.x + 60 + fx * (POND.w - 120)
    const cy = POND.y + 50 + fy * (POND.h - 100)
    const r = 14 + (i % 4) * 9
    ctx.beginPath()
    ctx.ellipse(cx, cy, r, r * 0.38, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  // 芦苇：上下边各一排短竖线。
  ctx.strokeStyle = '#3f6b4a'
  ctx.lineWidth = 2
  for (let i = 0; i < 26; i += 1) {
    const rx = POND.x + 18 + i * 26 + (i % 3) * 5
    const top = i % 2 === 0
    const ry = top ? POND.y + 2 : POND.y + POND.h - 2
    ctx.beginPath()
    ctx.moveTo(rx, ry)
    ctx.lineTo(rx + (top ? 4 : -4), ry + (top ? 16 : -16))
    ctx.stroke()
  }
  ctx.lineWidth = 1
}

/** 灯笼：暗色纸灯笼 + 燃料弧；点亮后暖黄发光；诱饵附近的未亮灯笼显示吸收半径。 */
function drawLanterns(ctx: CanvasRenderingContext2D, state: FireflyState): void {
  let nearest: { x: number, y: number, d: number } | null = null
  for (const l of state.lanterns) {
    if (l.lit) continue
    const d = Math.hypot(l.x - state.lure.x, l.y - state.lure.y)
    if (nearest === null || d < nearest.d) nearest = { x: l.x, y: l.y, d }
  }
  if (nearest !== null && nearest.d < 220) {
    ctx.strokeStyle = nearest.d <= LIGHT_RANGE ? 'rgba(224,175,104,0.75)' : 'rgba(224,175,104,0.28)'
    dashedCircle(ctx, nearest.x, nearest.y, LANTERN_RADIUS)
  }
  for (const l of state.lanterns) {
    const pulse = l.flash > 0 ? 0.6 + Math.sin(l.flash * 30) * 0.4 : 1
    if (l.lit) {
      glow(ctx, THEME.gold, 26 * pulse)
    }
    // 灯笼体。
    roundRectPath(ctx, l.x - 11, l.y - 15, 22, 30, 9)
    ctx.fillStyle = l.lit ? THEME.gold : '#3a3448'
    ctx.fill()
    noGlow(ctx)
    ctx.strokeStyle = l.lit ? '#fff2c2' : THEME.panelEdge
    ctx.stroke()
    // 上下盖。
    ctx.fillStyle = '#1b1b26'
    ctx.fillRect(l.x - 6, l.y - 18, 12, 4)
    ctx.fillRect(l.x - 6, l.y + 14, 12, 4)
    if (!l.lit) {
      // 燃料进度弧（0..LANTERN_NEED）。
      ctx.strokeStyle = THEME.gold
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(l.x, l.y, 17, -Math.PI / 2, -Math.PI / 2 + (Math.min(1, l.fuel / LANTERN_NEED) * Math.PI * 2))
      ctx.stroke()
      ctx.lineWidth = 1
    }
  }
}

/** 青蛙：绿身双目、红色虚线舌程；伸舌时画舌头。 */
function drawFrogs(ctx: CanvasRenderingContext2D, state: FireflyState): void {
  for (const f of state.frogs) {
    ctx.strokeStyle = 'rgba(247,118,142,0.35)'
    dashedCircle(ctx, f.x, f.y, FROG_RADIUS)
    if (f.snap > 0) {
      const dx = state.lure.x - f.x
      const dy = state.lure.y - f.y
      const d = Math.hypot(dx, dy)
      const len = d > 1 && d <= FROG_RADIUS * 1.5 ? Math.min(FROG_RADIUS, d) : FROG_RADIUS
      const ux = d > 1 ? dx / d : 0
      const uy = d > 1 ? dy / d : -1
      ctx.strokeStyle = '#f7768e'
      ctx.lineWidth = 4
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(f.x, f.y)
      ctx.lineTo(f.x + ux * len, f.y + uy * len)
      ctx.stroke()
      ctx.lineCap = 'butt'
      ctx.lineWidth = 1
      ctx.fillStyle = '#f7768e'
      ctx.beginPath()
      ctx.arc(f.x + ux * len, f.y + uy * len, 5, 0, Math.PI * 2)
      ctx.fill()
    }
    // 身体与眼睛。
    ctx.fillStyle = '#3d7a4f'
    ctx.beginPath()
    ctx.ellipse(f.x, f.y, 15, 12, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#6fbf84'
    ctx.stroke()
    ctx.fillStyle = '#e2e2ee'
    ctx.beginPath()
    ctx.arc(f.x - 6, f.y - 9, 4, 0, Math.PI * 2)
    ctx.arc(f.x + 6, f.y - 9, 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#15151b'
    ctx.beginPath()
    ctx.arc(f.x - 6, f.y - 9, 2, 0, Math.PI * 2)
    ctx.arc(f.x + 6, f.y - 9, 2, 0, Math.PI * 2)
    ctx.fill()
  }
}

/** 萤火虫：到诱饵的吸引细线 + 呼吸光点。 */
function drawFireflies(ctx: CanvasRenderingContext2D, state: FireflyState): void {
  const lure = state.lure
  const interest = (1 - lure.habit) * (lure.stun > 0 ? 0.3 : 1)
  for (const f of state.fireflies) {
    const d = Math.hypot(f.x - lure.x, f.y - lure.y)
    if (d < PULL_RANGE && interest > 0.02) {
      const fall = 1 / (1 + (d / PULL_RANGE) * (d / PULL_RANGE))
      ctx.strokeStyle = 'rgba(245,243,255,' + (0.35 * fall * interest).toFixed(3) + ')'
      ctx.beginPath()
      ctx.moveTo(f.x, f.y)
      ctx.lineTo(lure.x, lure.y)
      ctx.stroke()
    }
  }
  for (const f of state.fireflies) {
    const blink = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(f.blink * 4 + f.charge * 9))
    ctx.globalAlpha = blink
    glow(ctx, FLY_COLOR, 9)
    ctx.fillStyle = FLY_COLOR
    ctx.beginPath()
    ctx.arc(f.x, f.y, 2.4, 0, Math.PI * 2)
    ctx.fill()
    noGlow(ctx)
    ctx.globalAlpha = 1
  }
}

/** 诱饵：白色光点 + 外圈兴趣弧（随厌倦缩短，厌倦高时变红）；眩晕时变灰。 */
function drawLure(ctx: CanvasRenderingContext2D, state: FireflyState): void {
  const lure = state.lure
  const stunned = lure.stun > 0
  const interest = 1 - lure.habit
  ctx.globalAlpha = stunned ? 0.5 : 1
  glow(ctx, stunned ? '#8f8fa8' : LURE_COLOR, 20)
  ctx.fillStyle = stunned ? '#8f8fa8' : LURE_COLOR
  ctx.beginPath()
  ctx.arc(lure.x, lure.y, 5, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  ctx.globalAlpha = 1
  // 兴趣弧：底环暗色 + 当前兴趣亮色。
  ctx.strokeStyle = 'rgba(226,226,238,0.18)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(lure.x, lure.y, 13, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = stunned ? THEME.bad : lure.habit > 0.6 ? THEME.bad : lure.habit > 0.3 ? THEME.gold : accent(2)
  ctx.beginPath()
  ctx.arc(lure.x, lure.y, 13, -Math.PI / 2, -Math.PI / 2 + interest * Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 底部状态栏提示文案。 */
function statusText(state: FireflyState): string {
  if (state.lure.stun > 0) return '被青蛙舌头震晕了！'
  if (state.lure.habit > 0.6) return '虫群快对静止的诱饵失去兴趣了，画圈晃动！'
  return '引萤火虫到未亮灯笼旁，空格 / 点击点灯；绕开青蛙'
}

/** 底部状态栏：左动态提示（限宽防碰）+ 右锚快捷键（净距 >= 20px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: FireflyState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 17
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.lure.stun > 0 || state.lure.habit > 0.6 ? THEME.bad : THEME.text
  ctx.fillText(statusText(state), STATUS_RECT.x + 12, y, 430)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('空格 点灯 · P 暂停 · R 重开', STATUS_RECT.x + STATUS_RECT.w - 12, y)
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
  ctx.fillText(HELP_LINES[0]!, VIEW_W / 2, HELP_PANEL.y + 34)
  ctx.textAlign = 'left'
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 44 + i * 38, HELP_PANEL.w - 48)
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

/**
 * 渲染萤火虫完整一帧。
 * 绘制顺序：背景 → HUD → 池塘 → 灯笼 → 青蛙 → 萤火虫 → 诱饵 → 状态栏 →
 * 按显式阶段分支（playing / paused / over / win）绘制遮罩 → 最末尾绘制帮助
 * 面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
 */
export function renderFirefly(ctx: CanvasRenderingContext2D, state: FireflyState): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawPond(ctx)
  drawLanterns(ctx, state)
  drawFrogs(ctx, state)
  drawFireflies(ctx, state)
  drawLure(ctx, state)
  drawStatusBar(ctx, state)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase = resolveRenderPhase(state)
  if (phase === 'playing') {
    // 进行中：无遮罩，完整显示池塘与虫群。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · R 重开')
  } else if (phase === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '满塘灯火', '五关灯笼全部点亮 · 总分 ' + state.score + ' · 点击或按 R 再来一轮', THEME.gold)
  } else if (phase === 'over') {
    const why = state.over === 'timeout' ? '时间耗尽' : '萤火虫不够点亮剩余灯笼'
    drawOverlay(ctx, VIEW_W, VIEW_H, '夜色渐深', '第 ' + state.level + ' 关 · ' + why + ' · 总分 ' + state.score + ' · 点击或按 R 重来', THEME.bad)
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (state.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, state.helpOpen)
}
