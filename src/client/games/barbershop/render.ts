/**
 * 理发师(barbershop)纯 canvas 渲染层:侧面顾客头像、理发围布与旋转灯柱背景、
 * 径向发束与修剪/刮伤反馈、虚线目标发型轮廓、电动推子、防重叠 HUD 卡片、
 * 显式状态分支遮罩(playing/result/paused/over/win)以及置于渲染函数最末尾的
 * 60x24「说明」按钮与帮助面板。所有绘制仅读取入参,不修改逻辑状态。
 */
import {
  THEME, accent, drawBackground, drawOverlay, glow, noGlow, roundRectPath,
  type ParticleSystem,
} from '../theme.ts'
import {
  BANDS, BAND_STEP, BLADE_ARC, HAIR_END, HAIR_START, HEAD_X, HEAD_Y,
  LEVEL_COUNT, SCALP_R, STYLE_NAMES, VIEW_H, VIEW_W, bandAngle, levelOf,
  type BarbershopState,
} from './engine.ts'

/** 界面矩形定义(用于无重叠布局与点击命中)。 */
export interface UiRect {
  /** 左上角横坐标。 */
  x: number
  /** 左上角纵坐标。 */
  y: number
  /** 宽度。 */
  w: number
  /** 高度。 */
  h: number
}

/** 渲染附加界面状态(由 index 层维护)。 */
export interface RenderUi {
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 游戏是否暂停。 */
  paused: boolean
  /** 共享粒子池(可选,在场景后、遮罩前绘制)。 */
  particles?: ParticleSystem
  /** 本帧粒子推进毫秒数。 */
  dtMs?: number
}

/** 主画布显式渲染阶段标签。 */
type RenderMode = 'playing' | 'result' | 'paused' | 'over' | 'win'

/** 全部 HUD 与交互控件矩形表(同屏矩形严格两两不重叠)。 */
export const UI_RECTS = {
  level: { x: 12, y: 10, w: 92, h: 28 },
  style: { x: 112, y: 10, w: 122, h: 28 },
  error: { x: 242, y: 10, w: 136, h: 28 },
  time: { x: 386, y: 10, w: 84, h: 28 },
  score: { x: 478, y: 10, w: 82, h: 28 },
  help: { x: 568, y: 12, w: 60, h: 24 },
  meter: { x: 12, y: 382, w: 280, h: 28 },
  skin: { x: 300, y: 382, w: 126, h: 28 },
  dots: { x: 434, y: 382, w: 100, h: 28 },
  done: { x: 542, y: 382, w: 86, h: 28 },
  resultBanner: { x: 180, y: 158, w: 280, h: 92 },
  helpPanel: { x: 100, y: 58, w: 440, h: 304 },
} as const

/** 右上角 60x24「说明」按钮矩形。 */
export const HELP_RECT: UiRect = UI_RECTS.help
/** 右下角「交卷完成」按钮矩形。 */
export const DONE_RECT: UiRect = UI_RECTS.done

/** 顾客肤色方案(主色与阴影色)。 */
const SKIN_PALETTES: readonly [string, string][] = [
  ['#f0c4a0', '#d49d75'],
  ['#e3ad84', '#c1855b'],
  ['#c98c63', '#a36843'],
  ['#f4d1b6', '#d9aa89'],
]

/** 顾客发色方案(主色与发丝高光色)。 */
const HAIR_PALETTES: readonly [string, string][] = [
  ['#2a222b', '#443847'],
  ['#4e3322', '#704b33'],
  ['#783924', '#a45337'],
  ['#8c6c34', '#b8924d'],
  ['#243147', '#3a4f73'],
]

/** 帮助面板正文(7 行,≤8 行,15px 字号)。 */
const HELP_LINES: readonly string[] = [
  '按住鼠标拖动推子，沿金色虚线修剪顾客头发',
  '推子经过处会把头发剪至刀头所在位置',
  '多剪（短于虚线）与漏剪（长于虚线）都计入误差',
  '切勿压入头皮，每刮伤一处额外惩罚 2% 误差',
  '点右下角「交卷完成」或按空格提前结算，超时自动结算',
  '共 8 关：容差递严、发型渐难，6-8 关为硬核高难关',
  'P 暂停 · R 重开 · 点「关闭」或任意处返回',
]

/**
 * 判断逻辑坐标点是否命中指定矩形。
 * @param rect 目标矩形。
 * @param x 逻辑横坐标。
 * @param y 逻辑纵坐标。
 * @returns 命中返回 true。
 */
export function hitRect(rect: UiRect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

/**
 * 绘制理发店背景镜框与左侧旋转理发灯柱。
 * @param ctx 2D 上下文。
 * @param t 时间戳 ms。
 */
function drawShopBackdrop(ctx: CanvasRenderingContext2D, t: number): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  // 柔和镜面边框(位于上下 HUD 之间的中区)。
  roundRectPath(ctx, 56, 48, 528, 324, 14)
  ctx.fillStyle = 'rgba(26,26,38,0.55)'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  // 镜面斜向反光条。
  ctx.save()
  roundRectPath(ctx, 56, 48, 528, 324, 14)
  ctx.clip()
  ctx.fillStyle = 'rgba(226,226,238,0.03)'
  ctx.beginPath()
  ctx.moveTo(96, 48)
  ctx.lineTo(148, 48)
  ctx.lineTo(74, 372)
  ctx.lineTo(22, 372)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  // 左侧经典红白蓝旋转灯柱。
  const px = 22
  const py = 124
  const pw = 20
  const ph = 172
  roundRectPath(ctx, px - 2, py - 10, pw + 4, 10, 4)
  ctx.fillStyle = '#5c647d'
  ctx.fill()
  roundRectPath(ctx, px - 2, py + ph, pw + 4, 10, 4)
  ctx.fill()
  ctx.save()
  roundRectPath(ctx, px, py, pw, ph, 6)
  ctx.fillStyle = '#e8e8f2'
  ctx.fill()
  ctx.clip()
  const shift = ((t * 0.035) % 32 + 32) % 32
  ctx.lineWidth = 7
  for (let y = py - 32 + shift; y < py + ph + 32; y += 32) {
    ctx.strokeStyle = '#e05a74'
    ctx.beginPath()
    ctx.moveTo(px - 6, y)
    ctx.lineTo(px + pw + 6, y + 14)
    ctx.stroke()
    ctx.strokeStyle = '#5f8be8'
    ctx.beginPath()
    ctx.moveTo(px - 6, y + 16)
    ctx.lineTo(px + pw + 6, y + 30)
    ctx.stroke()
  }
  ctx.restore()
  roundRectPath(ctx, px, py, pw, ph, 6)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
}

/**
 * 绘制侧面顾客的头颈、理发围布与面部轮廓(朝右)。
 * @param ctx 2D 上下文。
 * @param state 游戏状态。
 */
function drawCustomerHead(ctx: CanvasRenderingContext2D, state: BarbershopState): void {
  const skinPair = SKIN_PALETTES[state.skinTone % SKIN_PALETTES.length] ?? SKIN_PALETTES[0]!
  const skin = skinPair[0]
  const shade = skinPair[1]

  // 理发椅子靠背(后侧)。
  roundRectPath(ctx, HEAD_X - 96, HEAD_Y + 72, 40, 86, 10)
  ctx.fillStyle = '#2b2c3f'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()

  // 颈部。
  ctx.fillStyle = shade
  ctx.fillRect(HEAD_X - 20, HEAD_Y + 42, 42, 44)

  // 理发围布与领口条。
  ctx.beginPath()
  ctx.moveTo(HEAD_X - 72, 370)
  ctx.quadraticCurveTo(HEAD_X - 58, HEAD_Y + 78, HEAD_X - 24, HEAD_Y + 74)
  ctx.lineTo(HEAD_X + 26, HEAD_Y + 74)
  ctx.quadraticCurveTo(HEAD_X + 66, HEAD_Y + 82, HEAD_X + 82, 370)
  ctx.closePath()
  ctx.fillStyle = '#2d3b59'
  ctx.fill()
  ctx.strokeStyle = '#475c85'
  ctx.lineWidth = 1.5
  ctx.stroke()
  // 白色颈部纸领。
  roundRectPath(ctx, HEAD_X - 26, HEAD_Y + 70, 54, 12, 5)
  ctx.fillStyle = '#e5e7f0'
  ctx.fill()

  // 侧面头部轮廓(圆颅 + 鼻梁/嘴唇/下巴侧影)。
  ctx.fillStyle = skin
  ctx.beginPath()
  ctx.arc(HEAD_X, HEAD_Y, SCALP_R, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(HEAD_X + 46, HEAD_Y - 30)
  ctx.quadraticCurveTo(HEAD_X + 58, HEAD_Y - 12, HEAD_X + 57, HEAD_Y - 2)
  ctx.lineTo(HEAD_X + 70, HEAD_Y + 10)
  ctx.quadraticCurveTo(HEAD_X + 71, HEAD_Y + 16, HEAD_X + 58, HEAD_Y + 18)
  ctx.quadraticCurveTo(HEAD_X + 62, HEAD_Y + 26, HEAD_X + 56, HEAD_Y + 31)
  ctx.quadraticCurveTo(HEAD_X + 60, HEAD_Y + 37, HEAD_X + 53, HEAD_Y + 42)
  ctx.quadraticCurveTo(HEAD_X + 50, HEAD_Y + 55, HEAD_X + 26, HEAD_Y + 56)
  ctx.lineTo(HEAD_X - 6, HEAD_Y + 52)
  ctx.closePath()
  ctx.fill()

  // 面部腮红。
  ctx.fillStyle = 'rgba(247,118,142,0.18)'
  ctx.beginPath()
  ctx.ellipse(HEAD_X + 36, HEAD_Y + 18, 10, 6, 0, 0, Math.PI * 2)
  ctx.fill()

  // 眼睛与眉毛(随刮伤或结算结果切换表情)。
  ctx.strokeStyle = '#241e26'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(HEAD_X + 36, HEAD_Y - 13)
  ctx.quadraticCurveTo(HEAD_X + 44, HEAD_Y - 17, HEAD_X + 52, HEAD_Y - 12)
  ctx.stroke()
  const hurt = state.skinPenalty > 0
  if (hurt && state.phase === 'cutting') {
    // 刮伤疼得眯眼。
    ctx.beginPath()
    ctx.moveTo(HEAD_X + 39, HEAD_Y - 5)
    ctx.lineTo(HEAD_X + 47, HEAD_Y - 1)
    ctx.lineTo(HEAD_X + 39, HEAD_Y + 3)
    ctx.stroke()
  } else if (state.phase === 'result' && state.passed) {
    // 过关开心弯眼。
    ctx.beginPath()
    ctx.arc(HEAD_X + 44, HEAD_Y, 5, Math.PI * 1.1, Math.PI * 1.9)
    ctx.stroke()
  } else {
    ctx.fillStyle = '#241e26'
    ctx.beginPath()
    ctx.ellipse(HEAD_X + 44, HEAD_Y - 2, 3, 4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(HEAD_X + 45, HEAD_Y - 3.5, 1.1, 0, Math.PI * 2)
    ctx.fill()
  }

  // 嘴角表情。
  ctx.strokeStyle = '#8b4e43'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  if (state.phase === 'result' && !state.passed || state.phase === 'over') {
    ctx.moveTo(HEAD_X + 44, HEAD_Y + 35)
    ctx.quadraticCurveTo(HEAD_X + 50, HEAD_Y + 30, HEAD_X + 55, HEAD_Y + 34)
  } else if (hurt) {
    ctx.moveTo(HEAD_X + 44, HEAD_Y + 33)
    ctx.lineTo(HEAD_X + 55, HEAD_Y + 33)
  } else {
    ctx.moveTo(HEAD_X + 43, HEAD_Y + 31)
    ctx.quadraticCurveTo(HEAD_X + 50, HEAD_Y + 36, HEAD_X + 56, HEAD_Y + 30)
  }
  ctx.stroke()

  // 耳朵(侧面靠中下)。
  ctx.fillStyle = skin
  ctx.beginPath()
  ctx.ellipse(HEAD_X - 4, HEAD_Y + 12, 9, 13, -0.15, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = shade
  ctx.lineWidth = 1.4
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(HEAD_X - 4, HEAD_Y + 12, 4.5, Math.PI * 0.4, Math.PI * 1.5)
  ctx.stroke()
}

/**
 * 绘制径向头发层、多剪缺口提示与头皮刮伤印记。
 * @param ctx 2D 上下文。
 * @param state 游戏状态。
 */
function drawHair(ctx: CanvasRenderingContext2D, state: BarbershopState): void {
  const pair = HAIR_PALETTES[state.hairTone % HAIR_PALETTES.length] ?? HAIR_PALETTES[0]!
  const baseColor = pair[0]
  const strandColor = pair[1]

  // 1. 多剪缺口红影(在目标轮廓之内但已被剪空的区域)。
  ctx.fillStyle = 'rgba(247,118,142,0.22)'
  for (let i = 0; i < BANDS; i += 1) {
    const cur = state.hairBands[i]!
    const tgt = state.targetOutline[i]!
    if (tgt - cur <= 2) continue
    const a0 = HAIR_START + i * BAND_STEP
    const a1 = a0 + BAND_STEP + 0.004
    ctx.beginPath()
    ctx.arc(HEAD_X, HEAD_Y, SCALP_R + tgt, a0, a1)
    ctx.arc(HEAD_X, HEAD_Y, SCALP_R + cur, a1, a0, true)
    ctx.closePath()
    ctx.fill()
  }

  // 2. 完整连续头发外轮廓多边形。
  ctx.beginPath()
  const innerR = SCALP_R - 4
  ctx.moveTo(HEAD_X + Math.cos(HAIR_START) * innerR, HEAD_Y + Math.sin(HAIR_START) * innerR)
  for (let i = 0; i < BANDS; i += 1) {
    const a = bandAngle(i)
    const r = SCALP_R + state.hairBands[i]!
    ctx.lineTo(HEAD_X + Math.cos(a) * r, HEAD_Y + Math.sin(a) * r)
  }
  ctx.lineTo(HEAD_X + Math.cos(HAIR_END) * innerR, HEAD_Y + Math.sin(HAIR_END) * innerR)
  ctx.arc(HEAD_X, HEAD_Y, innerR, HAIR_END, HAIR_START, true)
  ctx.closePath()
  ctx.fillStyle = baseColor
  ctx.fill()

  // 3. 径向发丝质感线条。
  ctx.strokeStyle = strandColor
  ctx.lineWidth = 1.2
  for (let i = 0; i < BANDS; i += 2) {
    const len = state.hairBands[i]!
    if (len < 6) continue
    const a = bandAngle(i)
    const c = Math.cos(a)
    const s = Math.sin(a)
    ctx.beginPath()
    ctx.moveTo(HEAD_X + c * (SCALP_R + 2), HEAD_Y + s * (SCALP_R + 2))
    ctx.lineTo(HEAD_X + c * (SCALP_R + len - 2), HEAD_Y + s * (SCALP_R + len - 2))
    ctx.stroke()
  }

  // 4. 头皮刮伤红痕。
  for (let i = 0; i < BANDS; i += 1) {
    if (!state.skinHit[i]) continue
    const a0 = HAIR_START + i * BAND_STEP
    const a1 = a0 + BAND_STEP
    ctx.strokeStyle = THEME.bad
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(HEAD_X, HEAD_Y, SCALP_R - 1, a0, a1)
    ctx.stroke()
  }
}

/**
 * 绘制金色虚线目标发型轮廓。
 * @param ctx 2D 上下文。
 * @param state 游戏状态。
 */
function drawTargetOutline(ctx: CanvasRenderingContext2D, state: BarbershopState): void {
  const ok = state.cutError <= levelOf(state.level).tolerance
  const lineColor = ok ? THEME.good : THEME.gold
  ctx.save()
  glow(ctx, lineColor, 8)
  ctx.strokeStyle = lineColor
  ctx.lineWidth = 2.4
  ctx.setLineDash([7, 5])
  ctx.beginPath()
  for (let i = 0; i < BANDS; i += 1) {
    const a = bandAngle(i)
    const r = SCALP_R + state.targetOutline[i]!
    const x = HEAD_X + Math.cos(a) * r
    const y = HEAD_Y + Math.sin(a) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()
  ctx.setLineDash([])
  noGlow(ctx)
  ctx.restore()

  // 发区起止端短标记。
  ctx.strokeStyle = lineColor
  ctx.lineWidth = 1.6
  const firstR = SCALP_R + (state.targetOutline[0] ?? 20)
  const lastR = SCALP_R + (state.targetOutline[BANDS - 1] ?? 20)
  ctx.beginPath()
  ctx.moveTo(HEAD_X + Math.cos(HAIR_START) * SCALP_R, HEAD_Y + Math.sin(HAIR_START) * SCALP_R)
  ctx.lineTo(HEAD_X + Math.cos(HAIR_START) * firstR, HEAD_Y + Math.sin(HAIR_START) * firstR)
  ctx.moveTo(HEAD_X + Math.cos(HAIR_END) * SCALP_R, HEAD_Y + Math.sin(HAIR_END) * SCALP_R)
  ctx.lineTo(HEAD_X + Math.cos(HAIR_END) * lastR, HEAD_Y + Math.sin(HAIR_END) * lastR)
  ctx.stroke()
}

/**
 * 绘制电动推子(刀头指向头皮圆心,按住推剪时齿口微振且指示灯亮)。
 * @param ctx 2D 上下文。
 * @param state 游戏状态。
 * @param t 时间戳 ms。
 */
function drawBlade(ctx: CanvasRenderingContext2D, state: BarbershopState, t: number): void {
  const bx = state.blade.x
  const by = state.blade.y
  const angle = Math.atan2(by - HEAD_Y, bx - HEAD_X)
  const dist = Math.hypot(bx - HEAD_X, by - HEAD_Y)
  const danger = dist < SCALP_R && state.blade.cutting
  const buzz = state.blade.cutting ? Math.sin(t * 0.09) * 1.4 : 0

  // 推剪工作圆弧指示。
  if (state.blade.cutting && dist >= SCALP_R - 4 && dist <= SCALP_R + 76) {
    ctx.strokeStyle = danger ? THEME.bad : accent(5)
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(HEAD_X, HEAD_Y, Math.max(SCALP_R, dist), angle - BLADE_ARC, angle + BLADE_ARC)
    ctx.stroke()
  }

  ctx.save()
  ctx.translate(bx, by)
  ctx.rotate(angle)
  if (danger) glow(ctx, THEME.bad, 12)
  else if (state.blade.cutting) glow(ctx, accent(5), 8)

  // 刀头金属梳齿(朝向原点方向 -x)。
  ctx.fillStyle = '#c8d0e4'
  ctx.fillRect(-3, -11 + buzz, 6, 22)
  ctx.fillStyle = '#8b95ad'
  for (let ty = -9; ty <= 7; ty += 4) {
    ctx.fillRect(-6, ty + buzz, 4, 2)
  }

  // 推子机身与防滑握柄。
  roundRectPath(ctx, 3, -9, 34, 18, 5)
  ctx.fillStyle = '#2d3145'
  ctx.fill()
  ctx.strokeStyle = danger ? THEME.bad : state.blade.cutting ? accent(5) : THEME.panelEdge
  ctx.lineWidth = 1.4
  ctx.stroke()
  // 机身彩色饰条。
  roundRectPath(ctx, 10, -5, 18, 10, 3)
  ctx.fillStyle = accent(0)
  ctx.fill()
  // 工作指示灯。
  ctx.beginPath()
  ctx.arc(31, 0, 2.5, 0, Math.PI * 2)
  ctx.fillStyle = danger ? THEME.bad : state.blade.cutting ? THEME.good : THEME.textMuted
  ctx.fill()

  noGlow(ctx)
  ctx.restore()
}

/**
 * 绘制单个 HUD 圆角卡片底板。
 * @param ctx 2D 上下文。
 * @param r 卡片矩形。
 * @param edge 边框色。
 * @param fill 底色。
 */
function drawCard(
  ctx: CanvasRenderingContext2D,
  r: UiRect,
  edge: string = THEME.panelEdge,
  fill: string = 'rgba(30,30,42,0.9)',
): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 7)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = edge
  ctx.lineWidth = 1
  ctx.stroke()
}

/**
 * 绘制顶底两排 HUD 卡片与「交卷完成」按钮(所有动态数字右锚定或固定宽居中)。
 * @param ctx 2D 上下文。
 * @param state 游戏状态。
 */
function drawHud(ctx: CanvasRenderingContext2D, state: BarbershopState): void {
  const spec = levelOf(state.level)
  const errInt = Math.round(state.cutError)
  const ok = state.cutError <= spec.tolerance
  ctx.font = '600 13px system-ui, sans-serif'

  // 顶部第 1 项:关卡(固定宽居中)。
  drawCard(ctx, UI_RECTS.level)
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('关卡 ' + state.level + '/' + LEVEL_COUNT, UI_RECTS.level.x + UI_RECTS.level.w / 2, 29)

  // 顶部第 2 项:当前目标发型(固定宽居中)。
  drawCard(ctx, UI_RECTS.style)
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.gold
  ctx.fillText(STYLE_NAMES[state.style], UI_RECTS.style.x + UI_RECTS.style.w / 2, 29)

  // 顶部第 3 项:当前误差/容差(右锚定)。
  drawCard(ctx, UI_RECTS.error, ok ? THEME.good : THEME.panelEdge)
  ctx.textAlign = 'right'
  ctx.fillStyle = ok ? THEME.good : errInt <= spec.tolerance + 10 ? THEME.gold : THEME.bad
  ctx.fillText('误差 ' + errInt + '%/' + spec.tolerance + '%', UI_RECTS.error.x + UI_RECTS.error.w - 10, 29)

  // 顶部第 4 项:倒计时(右锚定)。
  const urgent = state.time <= 6 && state.phase === 'cutting'
  drawCard(ctx, UI_RECTS.time, urgent ? THEME.bad : THEME.panelEdge)
  ctx.textAlign = 'right'
  ctx.fillStyle = urgent ? THEME.bad : THEME.text
  ctx.fillText('时 ' + Math.ceil(state.time) + 's', UI_RECTS.time.x + UI_RECTS.time.w - 10, 29)

  // 顶部第 5 项:总分(右锚定)。
  drawCard(ctx, UI_RECTS.score)
  ctx.textAlign = 'right'
  ctx.fillStyle = accent(5)
  ctx.fillText('分 ' + state.score, UI_RECTS.score.x + UI_RECTS.score.w - 10, 29)

  // 底部第 1 项:贴合度进度条 + 右锚定百分比。
  const m = UI_RECTS.meter
  drawCard(ctx, m)
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('贴合', m.x + 10, 401)
  const barX = m.x + 46
  const barW = 166
  roundRectPath(ctx, barX, 390, barW, 12, 4)
  ctx.fillStyle = '#12121c'
  ctx.fill()
  const fitRatio = Math.max(0, Math.min(1, 1 - state.cutError / 100))
  if (fitRatio > 0.01) {
    roundRectPath(ctx, barX, 390, barW * fitRatio, 12, 4)
    ctx.fillStyle = ok ? THEME.good : THEME.gold
    ctx.fill()
  }
  // 达标阈值刻度线。
  const passX = barX + barW * Math.max(0, Math.min(1, 1 - spec.tolerance / 100))
  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(passX, 387)
  ctx.lineTo(passX, 405)
  ctx.stroke()
  ctx.textAlign = 'right'
  ctx.fillStyle = ok ? THEME.good : THEME.text
  ctx.fillText(Math.round(fitRatio * 100) + '%', m.x + m.w - 10, 401)

  // 底部第 2 项:头皮刮伤计数(右锚定)。
  const sk = UI_RECTS.skin
  drawCard(ctx, sk, state.skinPenalty > 0 ? THEME.bad : THEME.panelEdge)
  ctx.textAlign = 'right'
  ctx.fillStyle = state.skinPenalty > 0 ? THEME.bad : THEME.textMuted
  ctx.fillText('刮伤 ' + state.skinPenalty + ' 处', sk.x + sk.w - 10, 401)

  // 底部第 3 项:5 关进度圆点(无文字)。
  const dt = UI_RECTS.dots
  drawCard(ctx, dt)
  for (let i = 0; i < LEVEL_COUNT; i += 1) {
    const cx = dt.x + 16 + i * 17
    const doneScore = state.levelScores[i]
    let dotColor: string = THEME.panelEdge
    if (doneScore !== undefined) {
      dotColor = doneScore > 0 ? THEME.good : THEME.bad
    } else if (i === state.level - 1) {
      dotColor = THEME.gold
    }
    ctx.beginPath()
    ctx.arc(cx, 396, 5, 0, Math.PI * 2)
    ctx.fillStyle = dotColor
    ctx.fill()
  }

  // 底部第 4 项:「交卷完成」按钮(达标时绿边高亮)。
  const dn = UI_RECTS.done
  const canFinish = state.phase === 'cutting'
  drawCard(
    ctx,
    dn,
    canFinish && ok ? THEME.good : THEME.panelEdge,
    canFinish && ok ? 'rgba(54,84,52,0.92)' : 'rgba(30,30,42,0.9)',
  )
  ctx.textAlign = 'center'
  ctx.fillStyle = canFinish ? (ok ? THEME.good : THEME.text) : THEME.textMuted
  ctx.fillText('交卷完成', dn.x + dn.w / 2, 401)
}

/**
 * 绘制关卡结算短横幅(仅 phase === result 时显示)。
 * @param ctx 2D 上下文。
 * @param state 游戏状态。
 */
function drawResultBanner(ctx: CanvasRenderingContext2D, state: BarbershopState): void {
  const r = UI_RECTS.resultBanner
  const edge = state.passed ? THEME.good : THEME.bad
  drawCard(ctx, r, edge, 'rgba(24,24,36,0.95)')
  ctx.textAlign = 'center'
  ctx.font = 'bold 20px system-ui, sans-serif'
  ctx.fillStyle = edge
  ctx.fillText(state.passed ? '顾客满意！' : '发型翻车了', r.x + r.w / 2, r.y + 32)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  const tol = levelOf(state.level).tolerance
  ctx.fillText(
    '误差 ' + Math.round(state.cutError) + '%（容差 ' + tol + '%） · 刮伤 ' + state.skinPenalty + ' 处',
    r.x + r.w / 2,
    r.y + 58,
  )
  ctx.fillStyle = THEME.textMuted
  const sub = state.passed
    ? (state.level >= LEVEL_COUNT ? '即将进入通关结算…' : '准备迎接下一位顾客…')
    : '未能满足顾客要求…'
  ctx.fillText(sub, r.x + r.w / 2, r.y + 80)
}

/**
 * 解析当前主画面状态分支。
 * @param state 游戏状态。
 * @param ui 附加界面状态。
 * @returns 显式渲染分支标签。
 */
function resolveRenderMode(state: BarbershopState, ui?: RenderUi): RenderMode {
  if (state.phase === 'over' || state.over) return 'over'
  if (state.phase === 'won') return 'win'
  if (ui?.paused) return 'paused'
  if (state.phase === 'result') return 'result'
  return 'playing'
}

/**
 * 绘制右上角 60x24「说明/关闭」按钮(位于所有遮罩之上)。
 * @param ctx 2D 上下文。
 * @param open 帮助面板是否展开。
 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  const btn = UI_RECTS.help
  roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 6)
  ctx.fillStyle = open ? THEME.gold : THEME.panel
  ctx.fill()
  ctx.strokeStyle = open ? THEME.gold : THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = open ? '#10101a' : THEME.text
  ctx.fillText(open ? '关闭' : '说明', btn.x + btn.w / 2, btn.y + 17)
}

/**
 * 绘制帮助面板(必须在主渲染函数最末尾调用,任何状态下皆置顶)。
 * @param ctx 2D 上下文。
 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13,13,20,0.58)'
  ctx.fillRect(0, 44, VIEW_W, VIEW_H - 44)
  const p = UI_RECTS.helpPanel
  roundRectPath(ctx, p.x, p.y, p.w, p.h, 10)
  ctx.fillStyle = 'rgba(26,26,38,0.97)'
  ctx.fill()
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.gold
  ctx.fillText('理发师玩法说明', p.x + p.w / 2, p.y + 34)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, p.x + p.w / 2, p.y + 72 + i * 32)
  }
}

/**
 * 理发师主渲染入口:场景 → 粒子 → HUD → 显式状态遮罩 → 帮助按钮 → 帮助面板。
 * @param ctx 2D 上下文。
 * @param state 游戏状态(只读)。
 * @param t 时间戳 ms(灯柱与推子动画)。
 * @param ui 帮助/暂停/粒子附加参数。
 */
export function renderBarbershop(
  ctx: CanvasRenderingContext2D,
  state: BarbershopState,
  t: number,
  ui?: RenderUi,
): void {
  drawShopBackdrop(ctx, t)
  drawCustomerHead(ctx, state)
  drawHair(ctx, state)
  drawTargetOutline(ctx, state)
  drawBlade(ctx, state, t)
  if (ui?.particles !== undefined) {
    ui.particles.tick(ctx, ui.dtMs ?? 0)
  }
  drawHud(ctx, state)

  // 显式状态分支渲染(playing / result / paused / over / win)。
  const mode = resolveRenderMode(state, ui)
  switch (mode) {
    case 'playing':
      break
    case 'result':
      drawResultBanner(ctx, state)
      break
    case 'paused':
      drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续理发 · 点击右上角「说明」查看规则', THEME.gold)
      break
    case 'over':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '理发失败',
        '总分 ' + state.score + ' · 按 R 或点击重新开张',
        THEME.bad,
      )
      break
    case 'win':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '金牌理发师',
        '全部 5 位顾客满意 · 总分 ' + state.score + ' · 点击再来一局',
        THEME.gold,
      )
      break
  }

  // 60x24「说明」按钮与帮助面板在函数最末尾绘制(显式 help 分支,永居顶层)。
  drawHelpButton(ctx, ui?.helpOpen === true)
  if (ui?.helpOpen === true) {
    drawHelpPanel(ctx)
  }
}
