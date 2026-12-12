/**
 * 热气球漂航纯渲染函数:只读 state 绘制场景、HUD、状态遮罩与帮助面板,
 * 不持有模块级可变状态。显式按 playing / paused / over / win / help 分支
 * 调度;60x24「说明」按钮与帮助面板在函数最末尾绘制于最顶层。
 */
import type { AirColumn, BalloonOver, BalloonState, StormCloud } from './engine.ts'
import {
  BALLOON_R,
  BALLOON_SCREEN_Y,
  GROUND_SCREEN_Y,
  LEVELS,
  SIDE_MARGIN,
  START_LIVES,
  VIEW_H,
  VIEW_W,
  inRiser,
  inSink,
  toMeters,
  windAt,
} from './engine.ts'
import {
  THEME,
  accent,
  drawBackground,
  drawOverlay,
  glow,
  noGlow,
  roundRectPath,
  type ParticleSystem,
} from '../theme.ts'

/** 渲染矩形定义(用于 HUD 布局与点击命中)。 */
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

/** 额外渲染选项(由 index 层传入)。 */
export interface RenderOpts {
  /** 粒子系统(可选,在场景之后、遮罩之前绘制)。 */
  particles?: ParticleSystem
  /** 本帧粒子推进毫秒数。 */
  dtMs?: number
}

/** 渲染调度阶段标签。 */
type RenderMode = 'playing' | 'paused' | 'over' | 'win'

/** 顶部 HUD 与辅助控件矩形表(全部两两不重叠)。 */
export const HUD_RECTS = {
  level: { x: 10, y: 10, w: 84, h: 28 },
  score: { x: 102, y: 10, w: 112, h: 28 },
  fuel: { x: 222, y: 10, w: 192, h: 28 },
  time: { x: 422, y: 10, w: 86, h: 28 },
  lives: { x: 516, y: 10, w: 94, h: 28 },
  alt: { x: 618, y: 10, w: 102, h: 28 },
  help: { x: 728, y: 12, w: 60, h: 24 },
  altimeter: { x: 766, y: 54, w: 22, h: 384 },
  wind: { x: 10, y: 462, w: 156, h: 28 },
  status: { x: 618, y: 462, w: 170, h: 28 },
  flash: { x: 270, y: 56, w: 260, h: 32 },
  helpPanel: { x: 180, y: 96, w: 440, h: 278 },
} as const

/** 帮助面板说明正文(7 行,≤8 行,15px 字号)。 */
const HELP_LINES: ReadonlyArray<string> = [
  '按住空格 / 鼠标：点燃燃烧器爬升（消耗燃料）',
  '松开：熄火自然下沉，无排气阀与压舱物',
  '进入橙色上升热气流柱可免费攀升并节省燃料',
  '避开紫色下沉气流与横向漂移的风暴云',
  '水平风随高度分层转向，注意留在左右边界内',
  '撞风暴云或飘出边界各扣 1 命；5 关难度递进',
  'P 暂停 · R 重开 · H 或右上角按钮开关本说明',
]

/** 各终局原因对应的遮罩标题与副标题。 */
const OVER_COPY: Record<Exclude<BalloonOver, null>, [string, string]> = {
  fuel: ['燃料耗尽', '失去升力落回地面，按空格 / R 或点击重开'],
  cloud: ['遭遇风暴', '生命耗尽，按空格 / R 或点击重开'],
  out: ['偏离航道', '飘出边界耗尽生命，按空格 / R 或点击重开'],
  timeout: ['时间耗尽', '未能在限时内到达目标高度，按空格 / R 重开'],
  win: ['漂航通关', '成功征服全部 5 层空域！按空格 / R 再来一局'],
}

/**
 * 返回右上角 60x24「说明」按钮的逻辑坐标矩形。
 * @returns 按钮矩形。
 */
export function helpBtnRect(): UiRect {
  return HUD_RECTS.help
}

/**
 * 计算当前相机的基准世界高度(逻辑像素)。
 * @param state - 游戏状态。
 * @returns 相机底部对应的世界高度。
 */
export function cameraAlt(state: BalloonState): number {
  return Math.max(0, state.y - (GROUND_SCREEN_Y - BALLOON_SCREEN_Y))
}

/**
 * 将世界高度映射为屏幕纵坐标(y 向下)。
 * @param alt - 世界离地高度。
 * @param camY - 相机基准高度。
 * @returns 屏幕纵坐标。
 */
export function altToScreenY(alt: number, camY: number): number {
  return GROUND_SCREEN_Y - (alt - camY)
}

/** 推导当前帧的渲染状态分支。 */
function resolveMode(state: BalloonState): RenderMode {
  if (state.over === 'win') return 'win'
  if (state.over !== null) return 'over'
  if (state.paused) return 'paused'
  return 'playing'
}

/** 绘制高空星点(随爬升高度逐渐明亮,纯确定性散列)。 */
function drawStars(ctx: CanvasRenderingContext2D, camY: number, t: number): void {
  const altFactor = Math.min(1, 0.25 + camY / 2200)
  ctx.fillStyle = THEME.text
  for (let i = 0; i < 36; i += 1) {
    const sx = ((i * 197 + 43) % (VIEW_W - 60)) + 30
    const worldStar = (i * 131 + 90) % 2800
    const sy = ((worldStar - camY * 0.22) % (VIEW_H - 80) + (VIEW_H - 80)) % (VIEW_H - 80) + 46
    const twinkle = 0.45 + 0.55 * Math.sin(t * 2.2 + i * 1.7)
    ctx.globalAlpha = altFactor * twinkle * 0.42
    ctx.fillRect(sx, sy, i % 3 === 0 ? 2 : 1.5, i % 3 === 0 ? 2 : 1.5)
  }
  ctx.globalAlpha = 1
}

/** 绘制远山剪影与起飞草地地面。 */
function drawGround(ctx: CanvasRenderingContext2D, camY: number): void {
  const gy = altToScreenY(0, camY)
  if (gy < -60 || gy > VIEW_H + 140) return
  // 远山剪影。
  ctx.fillStyle = '#1b1d2e'
  ctx.beginPath()
  ctx.moveTo(0, gy)
  ctx.lineTo(120, gy - 54)
  ctx.lineTo(250, gy - 18)
  ctx.lineTo(410, gy - 72)
  ctx.lineTo(560, gy - 26)
  ctx.lineTo(690, gy - 58)
  ctx.lineTo(VIEW_W, gy - 12)
  ctx.lineTo(VIEW_W, gy)
  ctx.closePath()
  ctx.fill()
  // 地面草坪与起飞平台。
  ctx.fillStyle = '#1d2729'
  ctx.fillRect(0, gy, VIEW_W, Math.max(0, VIEW_H - gy))
  ctx.fillStyle = '#2d443c'
  ctx.fillRect(0, gy, VIEW_W, 4)
  roundRectPath(ctx, VIEW_W / 2 - 44, gy - 3, 88, 7, 3)
  ctx.fillStyle = THEME.panelEdge
  ctx.fill()
}

/** 绘制随高度分层的水平风流线与方向小箭头。 */
function drawWindLayers(ctx: CanvasRenderingContext2D, state: BalloonState, camY: number): void {
  const step = 110
  const firstBand = Math.max(1, Math.floor(camY / step))
  const lastBand = Math.ceil((camY + VIEW_H) / step)
  ctx.lineWidth = 1.2
  for (let b = firstBand; b <= lastBand; b += 1) {
    const alt = b * step
    const sy = altToScreenY(alt, camY)
    if (sy < 46 || sy > VIEW_H - 44) continue
    const w = windAt(state, alt)
    const dir = w >= 0 ? 1 : -1
    const mag = Math.abs(w)
    if (mag < 4) continue
    ctx.strokeStyle = dir > 0 ? 'rgba(125,207,255,0.22)' : 'rgba(122,162,247,0.22)'
    for (let j = 0; j < 3; j += 1) {
      const raw = (j * 270 + b * 89 + state.t * w * 2.1) % (VIEW_W + 80)
      const sx = ((raw + VIEW_W + 80) % (VIEW_W + 80)) - 40
      const len = 18 + Math.min(28, mag * 0.55)
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(sx + dir * len, sy)
      ctx.lineTo(sx + dir * (len - 5), sy - 3)
      ctx.moveTo(sx + dir * len, sy)
      ctx.lineTo(sx + dir * (len - 5), sy + 3)
      ctx.stroke()
    }
  }
}

/** 绘制单根上升或下沉气流柱。 */
function drawColumn(ctx: CanvasRenderingContext2D, c: AirColumn, camY: number, t: number): void {
  const topY = altToScreenY(c.alt + c.h, camY)
  const botY = altToScreenY(c.alt, camY)
  if (botY < 40 || topY > VIEW_H) return
  const visTop = Math.max(40, topY)
  const visBot = Math.min(VIEW_H, botY)
  const visH = visBot - visTop
  if (visH <= 0) return
  const rising = c.strength > 0
  ctx.fillStyle = rising ? 'rgba(255,158,100,0.13)' : 'rgba(187,154,247,0.14)'
  roundRectPath(ctx, c.x, visTop, c.w, visH, 8)
  ctx.fill()
  ctx.strokeStyle = rising ? 'rgba(255,158,100,0.42)' : 'rgba(187,154,247,0.42)'
  ctx.lineWidth = 1.2
  ctx.setLineDash([6, 6])
  ctx.stroke()
  ctx.setLineDash([])
  // 流动箭头指示上升或下沉方向。
  const spacing = 36
  const speed = rising ? 46 + c.strength * 28 : -(40 + Math.abs(c.strength) * 26)
  const phase = ((t * speed) % spacing + spacing) % spacing
  ctx.strokeStyle = rising ? 'rgba(224,175,104,0.68)' : 'rgba(187,154,247,0.68)'
  ctx.lineWidth = 1.6
  const cx = c.x + c.w / 2
  for (let y = botY - phase; y > topY + 12; y -= spacing) {
    if (y < 48 || y > VIEW_H - 12) continue
    const tip = rising ? -7 : 7
    ctx.beginPath()
    ctx.moveTo(cx - 12, y - tip * 0.4)
    ctx.lineTo(cx, y + tip)
    ctx.lineTo(cx + 12, y - tip * 0.4)
    ctx.stroke()
  }
}

/** 绘制本关目标高度线与高度铭牌。 */
function drawTargetLine(ctx: CanvasRenderingContext2D, state: BalloonState, camY: number): void {
  const sy = altToScreenY(state.target, camY)
  if (sy < 44 || sy > VIEW_H - 42) return
  glow(ctx, THEME.good, 10)
  ctx.strokeStyle = THEME.good
  ctx.lineWidth = 2.5
  ctx.setLineDash([10, 6])
  ctx.beginPath()
  ctx.moveTo(SIDE_MARGIN, sy)
  ctx.lineTo(VIEW_W - 44, sy)
  ctx.stroke()
  ctx.setLineDash([])
  noGlow(ctx)
  // 仅当目标线远离顶部与底部 HUD 区域时绘制居中铭牌。
  if (sy > 72 && sy < 436) {
    roundRectPath(ctx, VIEW_W / 2 - 68, sy - 24, 136, 20, 6)
    ctx.fillStyle = 'rgba(20,34,26,0.88)'
    ctx.fill()
    ctx.strokeStyle = THEME.good
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.font = '600 12px system-ui, sans-serif'
    ctx.fillStyle = THEME.good
    ctx.fillText('目标 ' + toMeters(state.target) + 'm', VIEW_W / 2, sy - 10)
  }
}

/** 绘制一朵带闪电辉光的风暴云。 */
function drawCloud(ctx: CanvasRenderingContext2D, c: StormCloud, camY: number, t: number, idx: number): void {
  const sy = altToScreenY(c.alt, camY)
  if (sy < 20 || sy > VIEW_H + 40) return
  const rx = c.w / 2
  const ry = c.h / 2
  const flash = Math.sin(t * 7 + idx * 2.3) > 0.84
  if (flash) glow(ctx, THEME.bad, 12)
  ctx.fillStyle = '#2d2942'
  ctx.beginPath()
  ctx.ellipse(c.x, sy, rx * 0.92, ry * 0.95, 0, 0, Math.PI * 2)
  ctx.ellipse(c.x - rx * 0.45, sy + 2, rx * 0.56, ry * 0.8, 0, 0, Math.PI * 2)
  ctx.ellipse(c.x + rx * 0.45, sy + 2, rx * 0.56, ry * 0.8, 0, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = flash ? THEME.bad : '#564d78'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.ellipse(c.x, sy, rx * 0.92, ry * 0.95, 0, 0, Math.PI * 2)
  ctx.stroke()
  // 云底小电弧。
  ctx.strokeStyle = flash ? THEME.gold : 'rgba(247,118,142,0.72)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(c.x + 2, sy - 2)
  ctx.lineTo(c.x - 4, sy + 6)
  ctx.lineTo(c.x + 2, sy + 6)
  ctx.lineTo(c.x - 3, sy + 15)
  ctx.stroke()
}

/** 当气球接近左右危险边界时绘制边缘警戒辉光。 */
function drawSideWarnings(ctx: CanvasRenderingContext2D, state: BalloonState): void {
  const leftDist = state.x - SIDE_MARGIN
  const rightDist = VIEW_W - SIDE_MARGIN - state.x
  const pulse = 0.55 + 0.45 * Math.sin(state.t * 10)
  if (leftDist < 110) {
    const alpha = Math.max(0, (1 - leftDist / 110) * 0.45 * pulse)
    ctx.fillStyle = 'rgba(247,118,142,' + alpha.toFixed(3) + ')'
    ctx.fillRect(0, 44, SIDE_MARGIN, VIEW_H - 88)
  }
  if (rightDist < 110) {
    const alpha = Math.max(0, (1 - rightDist / 110) * 0.45 * pulse)
    ctx.fillStyle = 'rgba(247,118,142,' + alpha.toFixed(3) + ')'
    ctx.fillRect(VIEW_W - SIDE_MARGIN, 44, SIDE_MARGIN, VIEW_H - 88)
  }
}

/** 绘制热气球(球囊、火焰、吊绳、藤篮与无敌闪烁)。 */
function drawBalloon(ctx: CanvasRenderingContext2D, state: BalloonState, camY: number): void {
  const sy = altToScreenY(state.y, camY) - 24
  // 无敌期闪烁提示。
  if (state.invuln > 0 && Math.floor(state.t * 12) % 2 === 0) ctx.globalAlpha = 0.45
  ctx.save()
  ctx.translate(state.x, sy)
  const tilt = Math.max(-0.16, Math.min(0.16, state.vx * 0.0032))
  ctx.rotate(tilt)

  // 吊绳与藤篮。
  ctx.strokeStyle = 'rgba(226,226,238,0.65)'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(-6, 12)
  ctx.lineTo(-5, 22)
  ctx.moveTo(6, 12)
  ctx.lineTo(5, 22)
  ctx.stroke()
  roundRectPath(ctx, -8, 22, 16, 10, 2)
  ctx.fillStyle = '#9c6e46'
  ctx.fill()
  ctx.strokeStyle = '#d4a373'
  ctx.lineWidth = 1
  ctx.stroke()

  // 燃烧器火焰(仅点燃时绘制)。
  if (state.burner) {
    const flick = 3 + Math.sin(state.t * 42) * 2.5
    glow(ctx, accent(6), 14)
    ctx.fillStyle = accent(6)
    ctx.beginPath()
    ctx.moveTo(-4, 17)
    ctx.lineTo(0, 6 - flick)
    ctx.lineTo(4, 17)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#fff3b0'
    ctx.beginPath()
    ctx.moveTo(-2, 16)
    ctx.lineTo(0, 10 - flick * 0.5)
    ctx.lineTo(2, 16)
    ctx.closePath()
    ctx.fill()
    noGlow(ctx)
  }

  // 气球球囊主体与彩条纹。
  const glowColor = state.burner ? accent(6) : inRiser(state) ? THEME.good : accent(0)
  glow(ctx, glowColor, state.burner ? 16 : 10)
  ctx.fillStyle = accent(4)
  ctx.beginPath()
  ctx.arc(0, -6, BALLOON_R, Math.PI * 0.82, Math.PI * 2.18)
  ctx.lineTo(8, 12)
  ctx.lineTo(-8, 12)
  ctx.closePath()
  ctx.fill()
  noGlow(ctx)

  // 球囊竖向拼接色带。
  ctx.fillStyle = accent(3)
  ctx.beginPath()
  ctx.ellipse(0, -5, 9, 19, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = accent(0)
  ctx.beginPath()
  ctx.ellipse(0, -5, 3.6, 19, 0, 0, Math.PI * 2)
  ctx.fill()

  // 球囊轮廓高光。
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.arc(0, -6, BALLOON_R, Math.PI * 1.08, Math.PI * 1.48)
  ctx.stroke()

  ctx.restore()
  ctx.globalAlpha = 1
}

/** 绘制一只通用 HUD 卡片底板。 */
function drawCard(ctx: CanvasRenderingContext2D, r: UiRect, edge: string = THEME.panelEdge): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 7)
  ctx.fillStyle = 'rgba(30,30,42,0.88)'
  ctx.fill()
  ctx.strokeStyle = edge
  ctx.lineWidth = 1
  ctx.stroke()
}

/** 绘制右侧纵向高度尺(固定矩形,展示当前高度与目标进度)。 */
function drawAltimeter(ctx: CanvasRenderingContext2D, state: BalloonState): void {
  const r = HUD_RECTS.altimeter
  drawCard(ctx, r)
  const trackX = r.x + 8
  const trackW = 6
  const topY = r.y + 12
  const botY = r.y + r.h - 12
  const span = botY - topY
  roundRectPath(ctx, trackX, topY, trackW, span, 3)
  ctx.fillStyle = '#12121c'
  ctx.fill()
  const ratio = Math.max(0, Math.min(1, state.y / Math.max(1, state.target)))
  const fillH = ratio * span
  if (fillH > 1) {
    roundRectPath(ctx, trackX, botY - fillH, trackW, fillH, 3)
    ctx.fillStyle = THEME.good
    ctx.fill()
  }
  // 气球当前高度光标点。
  const markerY = botY - fillH
  glow(ctx, THEME.gold, 8)
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.arc(r.x + r.w / 2, markerY, 5, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
}

/** 绘制全部 HUD 卡片:动态数字右锚定或固定宽居中,同带文本净距均 ≥28px。 */
function drawHud(ctx: CanvasRenderingContext2D, state: BalloonState): void {
  ctx.font = '600 13px system-ui, sans-serif'

  // 1. 关卡卡片(固定宽居中)。
  const lvR = HUD_RECTS.level
  drawCard(ctx, lvR)
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('第 ' + state.level + '/' + LEVELS.length + ' 关', lvR.x + lvR.w / 2, 29)

  // 2. 分数卡片(右锚定)。
  const scR = HUD_RECTS.score
  drawCard(ctx, scR)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.gold
  ctx.fillText('分 ' + Math.floor(state.score), scR.x + scR.w - 10, 29)

  // 3. 燃料条卡片(标签左固定、进度条固定宽、百分比右锚定)。
  const fuR = HUD_RECTS.fuel
  drawCard(ctx, fuR)
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('油', fuR.x + 10, 29)
  const barX = fuR.x + 30
  const barW = 108
  const fuelRatio = state.maxFuel > 0 ? Math.max(0, Math.min(1, state.fuel / state.maxFuel)) : 0
  roundRectPath(ctx, barX, 18, barW, 12, 4)
  ctx.fillStyle = '#12121c'
  ctx.fill()
  if (fuelRatio > 0.01) {
    const fuelColor = fuelRatio < 0.25 ? THEME.bad : fuelRatio < 0.5 ? THEME.gold : accent(6)
    roundRectPath(ctx, barX, 18, barW * fuelRatio, 12, 4)
    ctx.fillStyle = fuelColor
    ctx.fill()
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = fuelRatio < 0.25 ? THEME.bad : THEME.text
  ctx.fillText(Math.round(fuelRatio * 100) + '%', fuR.x + fuR.w - 8, 29)

  // 4. 倒计时卡片(右锚定)。
  const tmR = HUD_RECTS.time
  drawCard(ctx, tmR)
  ctx.textAlign = 'right'
  ctx.fillStyle = state.time < 12 ? THEME.bad : THEME.text
  ctx.fillText('时 ' + Math.ceil(state.time) + 's', tmR.x + tmR.w - 10, 29)

  // 5. 生命卡片(标签 + 3 枚圆点图标)。
  const liR = HUD_RECTS.lives
  drawCard(ctx, liR)
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('命', liR.x + 10, 29)
  for (let i = 0; i < START_LIVES; i += 1) {
    const alive = i < state.lives
    ctx.beginPath()
    ctx.arc(liR.x + 40 + i * 18, 24, 5.5, 0, Math.PI * 2)
    ctx.fillStyle = alive ? THEME.bad : 'rgba(226,226,238,0.16)'
    ctx.fill()
  }

  // 6. 高度数字卡片(右锚定)。
  const alR = HUD_RECTS.alt
  drawCard(ctx, alR)
  ctx.textAlign = 'right'
  ctx.fillStyle = accent(5)
  ctx.fillText(toMeters(state.y) + '/' + toMeters(state.target) + 'm', alR.x + alR.w - 10, 29)

  // 7. 右侧高度尺。
  drawAltimeter(ctx, state)

  // 8. 左下角风速与风向指示卡片(右锚定数字 + 方向箭头)。
  const wiR = HUD_RECTS.wind
  drawCard(ctx, wiR)
  ctx.textAlign = 'right'
  ctx.fillStyle = accent(5)
  ctx.fillText('风 ' + Math.abs(Math.round(state.wind)), wiR.x + 76, 480)
  const dir = state.wind >= 0 ? 1 : -1
  const arrowLen = 14 + Math.min(34, Math.abs(state.wind) * 0.65)
  const ax0 = dir > 0 ? wiR.x + 92 : wiR.x + 92 + arrowLen
  const ax1 = dir > 0 ? wiR.x + 92 + arrowLen : wiR.x + 92
  ctx.strokeStyle = accent(5)
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(ax0, 476)
  ctx.lineTo(ax1, 476)
  ctx.lineTo(ax1 - dir * 6, 472)
  ctx.moveTo(ax1, 476)
  ctx.lineTo(ax1 - dir * 6, 480)
  ctx.stroke()

  // 9. 右下角状态提示卡片(固定宽居中)。
  const stR = HUD_RECTS.status
  drawCard(ctx, stR)
  ctx.textAlign = 'center'
  let label = '自然下沉'
  let color: string = THEME.textMuted
  if (inRiser(state)) {
    label = '热气流免费上升'
    color = THEME.good
  } else if (inSink(state)) {
    label = '下沉气流警告'
    color = THEME.bad
  } else if (state.fuel <= 0) {
    label = '燃料耗尽'
    color = THEME.bad
  } else if (state.burner) {
    label = '燃烧器点火爬升'
    color = accent(6)
  }
  ctx.fillStyle = color
  ctx.fillText(label, stR.x + stR.w / 2, 480)

  // 10. 关卡开场短提示条(无遮罩且未开帮助时显示)。
  if (state.flash > 0 && state.over === null && !state.paused && !state.help) {
    const flR = HUD_RECTS.flash
    ctx.globalAlpha = Math.min(1, state.flash)
    drawCard(ctx, flR, accent(0))
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.text
    ctx.fillText('第 ' + state.level + ' 关 · 目标 ' + toMeters(state.target) + 'm', flR.x + flR.w / 2, 77)
    ctx.globalAlpha = 1
  }
}

/** 绘制右上角 60x24「说明/关闭」按钮(永远可见且可点击)。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  const btn = HUD_RECTS.help
  roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 6)
  ctx.fillStyle = open ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = open ? accent(0) : THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = open ? '#10101a' : THEME.text
  ctx.fillText(open ? '关闭' : '说明', btn.x + btn.w / 2, btn.y + 17)
}

/** 绘制帮助面板(必须在渲染函数最末尾调用,覆盖于一切画面之上)。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const p = HUD_RECTS.helpPanel
  roundRectPath(ctx, p.x, p.y, p.w, p.h, 10)
  ctx.fillStyle = 'rgba(26,26,38,0.97)'
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('热气球漂航玩法', p.x + p.w / 2, p.y + 32)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, p.x + p.w / 2, p.y + 64 + i * 28)
  }
}

/**
 * 渲染热气球漂航一帧:场景 → 粒子 → HUD → 状态分支遮罩 → 帮助按钮 → 帮助面板。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏状态。
 * @param opts - 可选粒子与时间步参数。
 */
export function renderBalloonDrift(
  ctx: CanvasRenderingContext2D,
  state: BalloonState,
  opts?: RenderOpts,
): void {
  const camY = cameraAlt(state)
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawStars(ctx, camY, state.t)
  drawWindLayers(ctx, state, camY)
  drawGround(ctx, camY)
  for (const col of state.thermals) drawColumn(ctx, col, camY, state.t)
  drawTargetLine(ctx, state, camY)
  for (let i = 0; i < state.clouds.length; i += 1) {
    drawCloud(ctx, state.clouds[i]!, camY, state.t, i)
  }
  drawSideWarnings(ctx, state)
  drawBalloon(ctx, state, camY)
  if (opts?.particles !== undefined) {
    opts.particles.tick(ctx, opts.dtMs ?? 0)
  }
  drawHud(ctx, state)

  // 显式按状态分支渲染遮罩(playing / paused / over / win)。
  const mode = resolveMode(state)
  switch (mode) {
    case 'playing':
      break
    case 'paused':
      drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续漂航 · 点击说明随时查看规则', THEME.gold)
      break
    case 'win': {
      const copy = OVER_COPY.win
      drawOverlay(ctx, VIEW_W, VIEW_H, copy[0], copy[1], THEME.good)
      break
    }
    case 'over': {
      const key = state.over ?? 'fuel'
      const copy = OVER_COPY[key]
      drawOverlay(ctx, VIEW_W, VIEW_H, copy[0], copy[1], THEME.bad)
      break
    }
  }

  // 按钮与帮助面板在函数最末尾绘制(help 显式分支,永远居最顶层)。
  drawHelpButton(ctx, state.help)
  if (state.help) {
    drawHelpPanel(ctx)
  }
}
