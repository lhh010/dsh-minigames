/**
 * 纸飞机纯渲染函数:只读 state 绘制办公室横卷场景、HUD、状态遮罩与帮助面板,
 * 不持有模块级可变状态。按 playing / paused / over / win / help 显式分支
 * 调度;60x24「说明」按钮与帮助面板在函数最末尾绘制于最顶层。
 */
import type {
  Clip,
  CrashReason,
  Obstacle,
  PaperPlaneState,
  Thermal,
} from './engine.ts'
import {
  BEST_GLIDE_SPEED,
  CEIL_ALT,
  FLOOR_Y,
  LEVELS,
  MAX_SPEED,
  STALL_SPEED,
  VIEW_H,
  VIEW_W,
  thermalLift,
  toMeters,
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

/** 逻辑像素矩形(用于 HUD 布局与按钮点击命中)。 */
export interface UiRect {
  /** 左上角横坐标。 */
  x: number
  /** 左上角纵坐标。 */
  y: number
  /** 矩形宽度。 */
  w: number
  /** 矩形高度。 */
  h: number
}

/** 可选渲染附带参数(由 index 层传入)。 */
export interface RenderOpts {
  /** 粒子系统(场景之后、遮罩之前绘制)。 */
  particles?: ParticleSystem
  /** 本帧粒子推进毫秒数。 */
  dtMs?: number
}

/** 渲染状态分支标签。 */
type RenderMode = 'playing' | 'paused' | 'over' | 'win'

/** 飞机在屏幕上的固定横坐标(留出右侧视野观察前方热气流与障碍)。 */
export const PLANE_SCREEN_X = 180
/** 天花板在屏幕上的纵坐标(FLOOR_Y - CEIL_ALT = 70)。 */
export const CEIL_SCREEN_Y = FLOOR_Y - CEIL_ALT

/** 全部 HUD 与辅助面板矩形表(同屏活跃矩形两两严格不重叠)。 */
export const HUD_RECTS = {
  level: { x: 10, y: 10, w: 84, h: 28 },
  score: { x: 102, y: 10, w: 112, h: 28 },
  speed: { x: 222, y: 10, w: 184, h: 28 },
  dist: { x: 414, y: 10, w: 136, h: 28 },
  throws: { x: 558, y: 10, w: 162, h: 28 },
  help: { x: 728, y: 12, w: 60, h: 24 },
  progress: { x: 10, y: 462, w: 356, h: 28 },
  clips: { x: 376, y: 462, w: 122, h: 28 },
  pitch: { x: 508, y: 462, w: 112, h: 28 },
  status: { x: 630, y: 462, w: 158, h: 28 },
  flash: { x: 260, y: 74, w: 280, h: 30 },
  crashBanner: { x: 240, y: 196, w: 320, h: 52 },
  helpPanel: { x: 180, y: 112, w: 440, h: 286 },
} as const

/** 帮助面板正文(7 行,≤8 行,15px 字号)。 */
const HELP_LINES: ReadonlyArray<string> = [
  '↑ / W 抬头爬升(减速)，↓ / S 低头俯冲(加速)',
  '也可按住或移动鼠标上下位置控制机头俯仰',
  '纸飞机无动力：保持绿线最佳滑翔速可飞得最远',
  '空速跌入红区会失速下坠，立即压低机头加速脱险',
  '飞入橙色上升热气流柱可免费爬升，接力飞向终点',
  '避开飞鸟、吊扇与办公桌，收集漂浮回形针拿加分',
  'P 暂停 · R 重开 · H 或右上角「说明」开关本面板',
]

/** 坠毁或落地原因短文案。 */
const CRASH_TEXT: Record<Exclude<CrashReason, null>, string> = {
  floor: '已落地，准备重新起掷',
  bird: '撞上飞鸟，消耗 1 次投掷',
  fan: '撞上吊扇，消耗 1 次投掷',
  desk: '撞上办公桌，消耗 1 次投掷',
}

/**
 * 返回右上角 60x24「说明」按钮的逻辑坐标矩形。
 * @returns 按钮矩形。
 */
export function helpBtnRect(): UiRect {
  return HUD_RECTS.help
}

/**
 * 计算水平相机左边缘对应的世界横坐标。
 * @param state - 游戏状态。
 * @returns 相机左边缘世界横坐标。
 */
export function cameraX(state: PaperPlaneState): number {
  return state.x - PLANE_SCREEN_X
}

/**
 * 将世界横坐标换算为屏幕横坐标。
 * @param wx - 世界横坐标。
 * @param camX - 相机左边缘世界横坐标。
 * @returns 屏幕横坐标。
 */
export function worldToScreenX(wx: number, camX: number): number {
  return wx - camX
}

/**
 * 将世界离地高度换算为屏幕纵坐标(y 向下)。
 * @param alt - 离地高度。
 * @returns 屏幕纵坐标。
 */
export function altToScreenY(alt: number): number {
  return FLOOR_Y - alt
}

/** 推导当前帧的渲染状态分支。 */
function resolveMode(state: PaperPlaneState): RenderMode {
  if (state.over === 'win') return 'win'
  if (state.over !== null) return 'over'
  if (state.paused) return 'paused'
  return 'playing'
}

/** 绘制办公室背景视差窗户、天花板灯带与地板刻度。 */
function drawOffice(ctx: CanvasRenderingContext2D, state: PaperPlaneState, camX: number): void {
  // 顶部 HUD 与底部 HUD 背景暗条。
  ctx.fillStyle = 'rgba(12,12,20,0.72)'
  ctx.fillRect(0, 0, VIEW_W, CEIL_SCREEN_Y - 12)

  // 远景办公室大窗(0.35 倍速视差滚动)。
  const winPeriod = 220
  const parallax = camX * 0.35
  const firstWin = Math.floor(parallax / winPeriod) - 1
  for (let i = firstWin; i <= firstWin + 6; i += 1) {
    const wx = i * winPeriod - parallax
    roundRectPath(ctx, wx + 22, CEIL_SCREEN_Y + 26, 156, 176, 6)
    ctx.fillStyle = 'rgba(26,30,48,0.68)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(52,52,74,0.65)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    // 窗外城市剪影与窗格分隔线。
    const seedH = 34 + (((i * 53) & 31) % 36)
    ctx.fillStyle = 'rgba(18,20,34,0.85)'
    ctx.fillRect(wx + 32, CEIL_SCREEN_Y + 202 - seedH, 44, seedH)
    ctx.fillRect(wx + 86, CEIL_SCREEN_Y + 202 - (seedH + 18), 38, seedH + 18)
    ctx.fillRect(wx + 132, CEIL_SCREEN_Y + 202 - (seedH - 8), 36, Math.max(16, seedH - 8))
    ctx.strokeStyle = 'rgba(52,52,74,0.48)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(wx + 100, CEIL_SCREEN_Y + 26)
    ctx.lineTo(wx + 100, CEIL_SCREEN_Y + 202)
    ctx.moveTo(wx + 22, CEIL_SCREEN_Y + 114)
    ctx.lineTo(wx + 178, CEIL_SCREEN_Y + 114)
    ctx.stroke()
  }

  // 办公室墙面腰线。
  ctx.strokeStyle = 'rgba(52,52,74,0.35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, FLOOR_Y - 110)
  ctx.lineTo(VIEW_W, FLOOR_Y - 110)
  ctx.stroke()

  // 天花板结构梁与嵌入式灯光条。
  ctx.fillStyle = '#202232'
  ctx.fillRect(0, CEIL_SCREEN_Y - 12, VIEW_W, 12)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, CEIL_SCREEN_Y)
  ctx.lineTo(VIEW_W, CEIL_SCREEN_Y)
  ctx.stroke()
  const lampStep = 260
  const firstLamp = Math.floor(camX / lampStep) - 1
  for (let i = firstLamp; i <= firstLamp + 5; i += 1) {
    const lx = worldToScreenX(i * lampStep + 80, camX)
    if (lx < -90 || lx > VIEW_W + 90) continue
    ctx.fillStyle = 'rgba(125,207,255,0.45)'
    ctx.fillRect(lx, CEIL_SCREEN_Y - 4, 68, 4)
  }

  // 地板与下方 HUD 托底。
  ctx.fillStyle = '#191a26'
  ctx.fillRect(0, FLOOR_Y, VIEW_W, VIEW_H - FLOOR_Y)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, FLOOR_Y)
  ctx.lineTo(VIEW_W, FLOOR_Y)
  ctx.stroke()

  // 地板距离刻度线(每 20m = 200px)。
  const tickStep = 200
  const firstTick = Math.max(0, Math.floor(camX / tickStep))
  ctx.strokeStyle = 'rgba(226,226,238,0.22)'
  ctx.lineWidth = 1.5
  for (let i = firstTick; i <= firstTick + 6; i += 1) {
    const tx = worldToScreenX(i * tickStep, camX)
    if (tx < 0 || tx > VIEW_W) continue
    ctx.beginPath()
    ctx.moveTo(tx, FLOOR_Y)
    ctx.lineTo(tx, FLOOR_Y + 8)
    ctx.stroke()
  }

  // 起点起掷台标线。
  const startX = worldToScreenX(0, camX)
  if (startX >= -80 && startX <= VIEW_W + 40) {
    ctx.strokeStyle = 'rgba(122,162,247,0.35)'
    ctx.lineWidth = 1.5
    ctx.setLineDash([5, 5])
    ctx.beginPath()
    ctx.moveTo(startX, CEIL_SCREEN_Y + 4)
    ctx.lineTo(startX, FLOOR_Y)
    ctx.stroke()
    ctx.setLineDash([])
    roundRectPath(ctx, startX - 48, FLOOR_Y - 58, 44, 58, 4)
    ctx.fillStyle = '#24273b'
    ctx.fill()
    ctx.strokeStyle = THEME.panelEdge
    ctx.lineWidth = 1
    ctx.stroke()
  }
  void state
}

/** 绘制单根上升热气流柱与向上飘动气流波纹。 */
function drawThermal(ctx: CanvasRenderingContext2D, th: Thermal, camX: number, t: number): void {
  const sx = worldToScreenX(th.x, camX)
  if (sx + th.w < -10 || sx > VIEW_W + 10) return
  const topY = altToScreenY(th.y1)
  const botY = altToScreenY(th.y0)
  const h = botY - topY
  if (h <= 0) return

  roundRectPath(ctx, sx, topY, th.w, h, 8)
  ctx.fillStyle = 'rgba(255,158,100,0.13)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,158,100,0.44)'
  ctx.lineWidth = 1.2
  ctx.setLineDash([6, 6])
  ctx.stroke()
  ctx.setLineDash([])

  // 底部暖风出风口格栅示意。
  if (th.y0 < 64) {
    roundRectPath(ctx, sx + 10, FLOOR_Y - 6, th.w - 20, 6, 2)
    ctx.fillStyle = 'rgba(255,158,100,0.45)'
    ctx.fill()
  }

  // 上升气流人字箭头动画。
  const spacing = 42
  const phase = ((t * (48 + th.strength * 0.35)) % spacing + spacing) % spacing
  ctx.strokeStyle = 'rgba(224,175,104,0.7)'
  ctx.lineWidth = 1.6
  const cols = th.w >= 145 ? 2 : 1
  for (let c = 0; c < cols; c += 1) {
    const cx = sx + (th.w / (cols + 1)) * (c + 1)
    for (let y = botY - phase; y > topY + 14; y -= spacing) {
      ctx.beginPath()
      ctx.moveTo(cx - 10, y + 4)
      ctx.lineTo(cx, y - 5)
      ctx.lineTo(cx + 10, y + 4)
      ctx.stroke()
    }
  }
}

/** 绘制终点目标线与旗帜标牌。 */
function drawTargetGate(ctx: CanvasRenderingContext2D, state: PaperPlaneState, camX: number): void {
  const sx = worldToScreenX(state.target, camX)
  if (sx < -80 || sx > VIEW_W + 80) return
  glow(ctx, THEME.good, 12)
  ctx.strokeStyle = THEME.good
  ctx.lineWidth = 2.5
  ctx.setLineDash([10, 6])
  ctx.beginPath()
  ctx.moveTo(sx, CEIL_SCREEN_Y)
  ctx.lineTo(sx, FLOOR_Y)
  ctx.stroke()
  ctx.setLineDash([])
  noGlow(ctx)
  if (sx > 76 && sx < VIEW_W - 76) {
    roundRectPath(ctx, sx - 52, CEIL_SCREEN_Y + 12, 104, 22, 6)
    ctx.fillStyle = 'rgba(20,34,26,0.92)'
    ctx.fill()
    ctx.strokeStyle = THEME.good
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.font = '600 12px system-ui, sans-serif'
    ctx.fillStyle = THEME.good
    ctx.fillText('终点 ' + toMeters(state.target) + 'm', sx, CEIL_SCREEN_Y + 27)
  }
}

/** 绘制一枚漂浮的回形针。 */
function drawClip(ctx: CanvasRenderingContext2D, clip: Clip, camX: number, t: number, idx: number): void {
  if (clip.taken) return
  const sx = worldToScreenX(clip.x, camX)
  if (sx < -24 || sx > VIEW_W + 24) return
  const sy = altToScreenY(clip.y) + Math.sin(t * 4.2 + idx * 1.3) * 3
  ctx.save()
  ctx.translate(sx, sy)
  ctx.rotate(-0.45)
  glow(ctx, THEME.gold, 10)
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.roundRect(-8, -4.5, 16, 9, 4.5)
  ctx.stroke()
  ctx.strokeStyle = '#fff2c2'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.roundRect(-4.5, -2.5, 10, 5, 2.5)
  ctx.stroke()
  noGlow(ctx)
  ctx.restore()
}

/** 绘制单个障碍:巡逻飞鸟、旋转吊扇或办公桌。 */
function drawObstacle(ctx: CanvasRenderingContext2D, o: Obstacle, camX: number, t: number, idx: number): void {
  const sx = worldToScreenX(o.x, camX)
  if (sx + o.w < -30 || sx - o.w > VIEW_W + 30) return
  const sy = altToScreenY(o.y)

  if (o.kind === 'desk') {
    const left = sx - o.w / 2
    const top = sy - o.h / 2
    // 办公桌双腿与桌面。
    ctx.fillStyle = '#2a2c40'
    ctx.fillRect(left + 6, top + 10, 8, o.h - 10)
    ctx.fillRect(left + o.w - 14, top + 10, 8, o.h - 10)
    ctx.fillStyle = '#222436'
    ctx.fillRect(left + 14, top + 14, o.w - 28, o.h - 24)
    roundRectPath(ctx, left, top + 6, o.w, 10, 3)
    ctx.fillStyle = '#5b4c42'
    ctx.fill()
    ctx.strokeStyle = '#8b7566'
    ctx.lineWidth = 1.2
    ctx.stroke()
    // 桌上显示器剪影(顶部贴合碰撞盒上沿)。
    roundRectPath(ctx, sx - 16, top, 32, 8, 2)
    ctx.fillStyle = '#36405c'
    ctx.fill()
    ctx.strokeStyle = accent(0)
    ctx.lineWidth = 1
    ctx.stroke()
    return
  }

  if (o.kind === 'fan') {
    const top = CEIL_SCREEN_Y
    const hubY = sy + 6
    // 天花板吊杆。
    ctx.strokeStyle = '#7f85a3'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(sx, top)
    ctx.lineTo(sx, hubY - 6)
    ctx.stroke()
    // 旋转扇叶(侧视投影宽度随相位周期变化)。
    const spin = Math.cos(t * 14 + idx * 1.7)
    const spanA = Math.max(10, Math.abs(spin) * (o.w / 2))
    const spanB = Math.max(10, Math.abs(Math.sin(t * 14 + idx * 1.7)) * (o.w / 2))
    glow(ctx, THEME.bad, 8)
    ctx.fillStyle = '#c45d74'
    roundRectPath(ctx, sx - spanA, hubY - 4, spanA * 2, 7, 3)
    ctx.fill()
    noGlow(ctx)
    ctx.fillStyle = 'rgba(247,118,142,0.55)'
    roundRectPath(ctx, sx - spanB, hubY - 2, spanB * 2, 4, 2)
    ctx.fill()
    // 电机罩。
    ctx.fillStyle = '#414868'
    ctx.beginPath()
    ctx.arc(sx, hubY, 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = THEME.bad
    ctx.lineWidth = 1.4
    ctx.stroke()
    return
  }

  // 巡逻飞鸟:朝向运动方向,双翼随时间拍动。
  const dir = o.vx >= 0 ? 1 : -1
  const flap = Math.sin(t * 15 + idx * 2.1) * 7
  ctx.save()
  ctx.translate(sx, sy)
  ctx.scale(dir, 1)
  glow(ctx, THEME.bad, 8)
  ctx.fillStyle = THEME.bad
  ctx.beginPath()
  ctx.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  // 拍动的翅膀。
  ctx.strokeStyle = '#ffc2ce'
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.moveTo(-4, -1)
  ctx.quadraticCurveTo(0, -10 + flap, 7, -2 + flap * 0.4)
  ctx.stroke()
  // 鸟喙与眼睛。
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.moveTo(11, -2)
  ctx.lineTo(17, 0)
  ctx.lineTo(11, 2)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#10101a'
  ctx.beginPath()
  ctx.arc(6, -1.5, 1.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 绘制折纸飞镖纸飞机、机翼折痕与速度尾迹。 */
function drawPlane(ctx: CanvasRenderingContext2D, state: PaperPlaneState): void {
  const sx = PLANE_SCREEN_X
  const sy = altToScreenY(state.y)
  const inThermal = thermalLift(state) > 0

  // 飞行尾迹气流线(坠落期不绘)。
  if (state.phase === 'flying') {
    const trailLen = 18 + Math.min(44, state.v * 0.14)
    ctx.strokeStyle = state.stalled
      ? 'rgba(247,118,142,0.55)'
      : inThermal
        ? 'rgba(158,206,106,0.58)'
        : 'rgba(125,207,255,0.42)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(sx - 12 * Math.cos(state.pitch), sy + 12 * Math.sin(state.pitch))
    ctx.lineTo(sx - trailLen * Math.cos(state.pitch), sy + trailLen * Math.sin(state.pitch))
    ctx.stroke()
  }

  ctx.save()
  ctx.translate(sx, sy)
  ctx.rotate(-state.pitch)
  if (state.stalled && Math.floor(state.t * 14) % 2 === 0) {
    ctx.globalAlpha = 0.72
  }

  const aura = state.stalled ? THEME.bad : inThermal ? THEME.good : accent(5)
  glow(ctx, aura, state.stalled ? 16 : 11)

  // 纸飞机主上翼(亮白蓝)。
  ctx.fillStyle = '#eef3ff'
  ctx.beginPath()
  ctx.moveTo(18, 0)
  ctx.lineTo(-14, -9)
  ctx.lineTo(-10, -1)
  ctx.closePath()
  ctx.fill()
  noGlow(ctx)

  // 机腹折面(浅阴影区分立体折痕)。
  ctx.fillStyle = '#b8c7eb'
  ctx.beginPath()
  ctx.moveTo(18, 0)
  ctx.lineTo(-10, -1)
  ctx.lineTo(-13, 6)
  ctx.closePath()
  ctx.fill()

  // 下垂龙骨折角。
  ctx.fillStyle = '#7f92bf'
  ctx.beginPath()
  ctx.moveTo(6, 0)
  ctx.lineTo(-10, -1)
  ctx.lineTo(-7, 7)
  ctx.closePath()
  ctx.fill()

  // 折纸边线。
  ctx.strokeStyle = state.stalled ? THEME.bad : '#6378ab'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(18, 0)
  ctx.lineTo(-14, -9)
  ctx.lineTo(-10, -1)
  ctx.lineTo(-13, 6)
  ctx.closePath()
  ctx.stroke()

  ctx.restore()
  ctx.globalAlpha = 1
}

/** 绘制一只通用 HUD 圆角卡片底板。 */
function drawCard(ctx: CanvasRenderingContext2D, r: UiRect, edge: string = THEME.panelEdge): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 7)
  ctx.fillStyle = 'rgba(30,30,42,0.9)'
  ctx.fill()
  ctx.strokeStyle = edge
  ctx.lineWidth = 1
  ctx.stroke()
}

/** 绘制迷你纸飞机投掷图标(用于剩余投掷次数显示)。 */
function drawMiniPlane(ctx: CanvasRenderingContext2D, cx: number, cy: number, active: boolean): void {
  ctx.fillStyle = active ? accent(5) : 'rgba(226,226,238,0.16)'
  ctx.beginPath()
  ctx.moveTo(cx + 7, cy)
  ctx.lineTo(cx - 6, cy - 4.5)
  ctx.lineTo(cx - 4, cy)
  ctx.lineTo(cx - 6, cy + 4.5)
  ctx.closePath()
  ctx.fill()
}

/** 绘制全部顶底 HUD 卡片:动态数字全部右锚定或固定宽居中,同带文本净距均 ≥28px。 */
function drawHud(ctx: CanvasRenderingContext2D, state: PaperPlaneState, mode: RenderMode): void {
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

  // 3. 空速表卡片(左标 + 固定宽进度条含失速红区与最佳滑翔刻度 + 右锚定数值)。
  const spR = HUD_RECTS.speed
  drawCard(ctx, spR, state.stalled ? THEME.bad : THEME.panelEdge)
  ctx.textAlign = 'left'
  ctx.fillStyle = state.stalled ? THEME.bad : THEME.textMuted
  ctx.fillText('速', spR.x + 10, 29)
  const barX = spR.x + 28
  const barW = 104
  const barY = 18
  const barH = 12
  roundRectPath(ctx, barX, barY, barW, barH, 4)
  ctx.fillStyle = '#12121c'
  ctx.fill()
  // 失速红区底色。
  const stallW = (STALL_SPEED / MAX_SPEED) * barW
  roundRectPath(ctx, barX, barY, stallW, barH, 4)
  ctx.fillStyle = 'rgba(247,118,142,0.28)'
  ctx.fill()
  // 当前空速填充条。
  const spRatio = Math.max(0, Math.min(1, state.v / MAX_SPEED))
  if (spRatio > 0.01) {
    const nearBest = Math.abs(state.v - BEST_GLIDE_SPEED) <= 32
    ctx.fillStyle = state.stalled ? THEME.bad : nearBest ? THEME.good : accent(5)
    roundRectPath(ctx, barX, barY, barW * spRatio, barH, 4)
    ctx.fill()
  }
  // 最佳滑翔速度绿刻度线。
  const bestX = barX + (BEST_GLIDE_SPEED / MAX_SPEED) * barW
  ctx.strokeStyle = THEME.good
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(bestX, barY - 2)
  ctx.lineTo(bestX, barY + barH + 2)
  ctx.stroke()
  ctx.textAlign = 'right'
  ctx.fillStyle = state.stalled ? THEME.bad : THEME.text
  ctx.fillText(String(Math.round(state.v)), spR.x + spR.w - 8, 29)

  // 4. 距离卡片(右锚定)。
  const diR = HUD_RECTS.dist
  drawCard(ctx, diR)
  ctx.textAlign = 'right'
  ctx.fillStyle = accent(5)
  ctx.fillText('距 ' + toMeters(state.dist) + '/' + toMeters(state.target) + 'm', diR.x + diR.w - 10, 29)

  // 5. 投掷次数卡片(左标 + 5 架迷你纸飞机图标)。
  const thR = HUD_RECTS.throws
  drawCard(ctx, thR)
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('投掷', thR.x + 10, 29)
  for (let i = 0; i < state.maxThrows; i += 1) {
    drawMiniPlane(ctx, thR.x + 52 + i * 22, 24, i < state.throws)
  }

  // 6. 左下角航程进度条卡片(左标 + 固定宽轨道含最远点刻度 + 右锚定百分比)。
  const prR = HUD_RECTS.progress
  drawCard(ctx, prR)
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('航程', prR.x + 10, 481)
  const pTrackX = prR.x + 46
  const pTrackW = 248
  roundRectPath(ctx, pTrackX, 470, pTrackW, 12, 4)
  ctx.fillStyle = '#12121c'
  ctx.fill()
  const distRatio = Math.max(0, Math.min(1, state.dist / Math.max(1, state.target)))
  if (distRatio > 0.005) {
    roundRectPath(ctx, pTrackX, 470, pTrackW * distRatio, 12, 4)
    ctx.fillStyle = THEME.good
    ctx.fill()
  }
  const bestRatio = Math.max(0, Math.min(1, state.bestDist / Math.max(1, state.target)))
  if (bestRatio > 0.01) {
    const bx = pTrackX + pTrackW * bestRatio
    ctx.strokeStyle = THEME.gold
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(bx, 468)
    ctx.lineTo(bx, 484)
    ctx.stroke()
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText(Math.round(distRatio * 100) + '%', prR.x + prR.w - 10, 481)

  // 7. 底部回形针计数卡片(几何图标 + 右锚定文案)。
  const clR = HUD_RECTS.clips
  drawCard(ctx, clR)
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.roundRect(clR.x + 10, 472, 12, 7, 3.5)
  ctx.stroke()
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.gold
  ctx.fillText('回形针 ' + state.clipsTaken + '/' + state.clips.length, clR.x + clR.w - 10, 481)

  // 8. 底部仰角读数卡片(右锚定)。
  const piR = HUD_RECTS.pitch
  drawCard(ctx, piR)
  const deg = Math.round((state.pitch * 180) / Math.PI)
  const degStr = (deg > 0 ? '+' : '') + deg + '°'
  ctx.textAlign = 'right'
  ctx.fillStyle = deg > 12 ? THEME.gold : deg < -12 ? accent(5) : THEME.text
  ctx.fillText('仰角 ' + degStr, piR.x + piR.w - 10, 481)

  // 9. 右下角飞行状态提示卡片(固定宽居中)。
  const stR = HUD_RECTS.status
  drawCard(ctx, stR)
  ctx.textAlign = 'center'
  let statusLabel = '平稳滑翔'
  let statusColor: string = THEME.textMuted
  if (state.phase === 'down') {
    statusLabel = '准备重掷'
    statusColor = THEME.gold
  } else if (state.stalled) {
    statusLabel = '失速！压头加速'
    statusColor = THEME.bad
  } else if (thermalLift(state) > 0) {
    statusLabel = '热气流爬升'
    statusColor = THEME.good
  } else if (Math.abs(state.v - BEST_GLIDE_SPEED) <= 28) {
    statusLabel = '最佳滑翔速'
    statusColor = THEME.good
  } else if (state.pitch < -0.18) {
    statusLabel = '俯冲提速'
    statusColor = accent(5)
  } else if (state.pitch > 0.12) {
    statusLabel = '抬头爬升'
    statusColor = THEME.gold
  }
  ctx.fillStyle = statusColor
  ctx.fillText(statusLabel, stR.x + stR.w / 2, 481)

  // 10. 关卡开场短提示条(仅 playing 且未开帮助时显示)。
  if (state.flash > 0 && mode === 'playing' && !state.help) {
    const flR = HUD_RECTS.flash
    ctx.globalAlpha = Math.min(1, state.flash)
    drawCard(ctx, flR, accent(0))
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.text
    ctx.fillText('第 ' + state.level + ' 关 · 目标 ' + toMeters(state.target) + 'm', flR.x + flR.w / 2, 94)
    ctx.globalAlpha = 1
  }

  // 11. 单次投掷落地或撞障碍后的短暂重掷提示条。
  if (state.phase === 'down' && mode === 'playing' && !state.help && state.lastCrash !== null) {
    const crR = HUD_RECTS.crashBanner
    drawCard(ctx, crR, THEME.bad)
    ctx.textAlign = 'center'
    ctx.font = '600 14px system-ui, sans-serif'
    ctx.fillStyle = THEME.bad
    ctx.fillText(CRASH_TEXT[state.lastCrash], crR.x + crR.w / 2, crR.y + 22)
    ctx.font = '500 12px system-ui, sans-serif'
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('剩余投掷 ' + state.throws + ' 次 · 即将重新起掷', crR.x + crR.w / 2, crR.y + 42)
  }
}

/** 绘制右上角 60x24「说明/关闭」按钮(始终位于最顶层)。 */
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

/** 绘制帮助面板(必须在渲染函数最末尾调用,覆盖于全部画面之上)。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const p = HUD_RECTS.helpPanel
  roundRectPath(ctx, p.x, p.y, p.w, p.h, 10)
  ctx.fillStyle = 'rgba(24,24,36,0.97)'
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('纸飞机玩法说明', p.x + p.w / 2, p.y + 34)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, p.x + p.w / 2, p.y + 66 + i * 29)
  }
}

/**
 * 渲染纸飞机一帧:办公室场景 → 热气流与终点 → 回形针与障碍 → 纸飞机 → 粒子 → HUD → 状态遮罩 → 帮助按钮 → 帮助面板。
 * @param ctx - 2D 渲染上下文。
 * @param state - 游戏状态。
 * @param opts - 可选粒子系统与帧时长参数。
 */
export function renderPaperPlane(
  ctx: CanvasRenderingContext2D,
  state: PaperPlaneState,
  opts?: RenderOpts,
): void {
  const camX = cameraX(state)
  const mode = resolveMode(state)

  drawBackground(ctx, VIEW_W, VIEW_H)
  drawOffice(ctx, state, camX)
  for (const th of state.thermals) drawThermal(ctx, th, camX, state.t)
  drawTargetGate(ctx, state, camX)
  for (let i = 0; i < state.clips.length; i += 1) {
    drawClip(ctx, state.clips[i]!, camX, state.t, i)
  }
  for (let i = 0; i < state.obstacles.length; i += 1) {
    drawObstacle(ctx, state.obstacles[i]!, camX, state.t, i)
  }
  drawPlane(ctx, state)
  if (opts?.particles !== undefined) {
    opts.particles.tick(ctx, opts.dtMs ?? 0)
  }
  drawHud(ctx, state, mode)

  // 显式按状态分支渲染遮罩(playing / paused / over / win)。
  switch (mode) {
    case 'playing':
      break
    case 'paused':
      drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续飞行 · 点击「说明」随时查看规则', THEME.gold)
      break
    case 'over':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '投掷用尽',
        '最远 ' + toMeters(state.bestDist) + 'm / 目标 ' + toMeters(state.target) + 'm · 按空格 / R 或点击重开',
        THEME.bad,
      )
      break
    case 'win':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '全部通关',
        '飞跃全部 5 间办公室！总分 ' + Math.floor(state.score) + ' · 按空格 / R 再来一局',
        THEME.good,
      )
      break
  }

  // 60x24「说明」按钮与帮助面板在函数最末尾绘制(help 显式分支,永居最顶层)。
  drawHelpButton(ctx, state.help)
  if (state.help) {
    drawHelpPanel(ctx)
  }
}
