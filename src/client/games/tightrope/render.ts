/**
 * 走钢丝渲染模块：纯 canvas 绘图函数，无自身持久状态。
 * 侧视绘制两岸高台、下垂钢丝、带平衡杆的行人、风旗与移动阵风波纹、
 * 顶部不重叠 HUD、底部进度条，按 playing/over/win/paused/help 显式分支，
 * 帮助面板始终在渲染函数末尾最顶层绘制。
 */
import {
  LEVELS,
  PLATFORM_W,
  ROPE_Y,
  START_LIVES,
  VIEW_H,
  VIEW_W,
  WARN_S,
  FALL_MS,
  levelConfig,
  type TightropeState,
} from './engine.ts'
import {
  THEME,
  accent,
  drawBackground,
  drawOverlay,
  glow,
  hudPair,
  noGlow,
  roundRectPath,
  type ParticleSystem,
} from '../theme.ts'

/** 界面矩形定义（逻辑像素）。 */
export interface UiRect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** 顶部左栏：关卡与生命（x: 12..160, y: 10..58）。 */
export const HUD_LEFT_RECT: UiRect = { x: 12, y: 10, w: 148, h: 48 }

/** 顶部中左栏：倾角平衡仪表（x: 176..328, y: 10..58）。 */
export const HUD_BALANCE_RECT: UiRect = { x: 176, y: 10, w: 152, h: 48 }

/** 顶部中右栏：阵风风旗与方向（x: 344..484, y: 10..58）。 */
export const HUD_WIND_RECT: UiRect = { x: 344, y: 10, w: 140, h: 48 }

/** 顶部右栏：得分与剩余时间（x: 500..640, y: 10..58）。 */
export const HUD_SCORE_RECT: UiRect = { x: 500, y: 10, w: 140, h: 48 }

/** 右上角帮助开关按钮，固定 60×24（x: 648..708, y: 10..34）。 */
export const HELP_BTN_RECT: UiRect = { x: 648, y: 10, w: 60, h: 24 }

/** 步态徽章，位于帮助按钮正下方（x: 648..708, y: 38..58）。 */
export const CAREFUL_RECT: UiRect = { x: 648, y: 38, w: 60, h: 20 }

/** 空中阵风预警/吹风横幅（x: 270..450, y: 72..108）。 */
export const WIND_FLAG_RECT: UiRect = { x: 270, y: 72, w: 180, h: 36 }

/** 底部过绳进度条容器（x: 120..600, y: 368..390）。 */
export const PROGRESS_RECT: UiRect = { x: 120, y: 368, w: 480, h: 22 }

/** 帮助面板矩形（模态，最后绘制，x: 140..580, y: 74..330）。 */
export const HELP_PANEL_RECT: UiRect = { x: 140, y: 74, w: 440, h: 256 }

/** 帮助面板说明文案（7 行 ≤ 8 行，15px 正文）。 */
const HELP_LINES: readonly string[] = [
  'A / D 或 ← / →：施加左右矫正力矩，稳住身体倾角',
  '按住 Shift：切换小碎步，大幅减轻晃动但耗费更多时间',
  '重力会持续放大未矫正的倾角，超阈摔落扣 1 命',
  '阵风提前 0.6 秒由风旗与箭头预警，请提前反压',
  '第 3 关起出现来回换向的移动阵风，需交替反压',
  '限时走完钢丝抵达对岸平台即过关，共 5 关',
  'H 或点击「说明」开合帮助 · P 暂停 · R 重开',
]

/** 计算侧视相机左边缘世界横坐标。 */
function cameraX(state: TightropeState): number {
  const cfg = levelConfig(state)
  const minCam = -PLATFORM_W - 20
  const maxCam = Math.max(minCam, cfg.len + PLATFORM_W + 20 - VIEW_W)
  const desired = state.x - 220
  return Math.max(minCam, Math.min(maxCam, desired))
}

/** 计算行人在钢丝上造成的局部下垂量（像素）。 */
function ropeSag(state: TightropeState): number {
  const cfg = levelConfig(state)
  const ratio = Math.max(0, Math.min(1, state.x / cfg.len))
  return Math.sin(ratio * Math.PI) * 7
}

/** 绘制远景山影、雾层与高空视差线。 */
function drawScenery(ctx: CanvasRenderingContext2D, camX: number): void {
  // 远景建筑/山峰剪影，低视差随相机缓慢移动。
  const parallax = camX * 0.22
  ctx.fillStyle = 'rgba(26,26,40,0.85)'
  ctx.beginPath()
  ctx.moveTo(0, VIEW_H)
  for (let i = -1; i <= 10; i += 1) {
    const px = i * 96 - (parallax % 96)
    const peakY = 235 + ((i * 37 + 19) % 45)
    ctx.lineTo(px, peakY)
    ctx.lineTo(px + 48, peakY + 34)
  }
  ctx.lineTo(VIEW_W + 120, VIEW_H)
  ctx.closePath()
  ctx.fill()

  // 谷底薄雾渐变带。
  ctx.fillStyle = 'rgba(122,162,247,0.05)'
  ctx.fillRect(0, 315, VIEW_W, 85)
}

/** 绘制气流短线与第 3 关起的移动阵风风带。 */
function drawWindEffects(ctx: CanvasRenderingContext2D, state: TightropeState, t: number): void {
  const cfg = levelConfig(state)
  if (state.gustPhase === 'blow' && Math.abs(state.wind) > 0.05) {
    const dir = state.wind >= 0 ? 1 : -1
    const strength = Math.min(1, Math.abs(state.wind) / cfg.gust)
    // 移动阵风：绘制一道扫过钢丝的半透明风幕波带。
    if (cfg.movingGust) {
      const bandX = state.gustInitDir >= 0
        ? 40 + state.gustProgress * (VIEW_W - 80)
        : VIEW_W - 40 - state.gustProgress * (VIEW_W - 80)
      ctx.fillStyle = dir > 0 ? 'rgba(125,207,255,0.10)' : 'rgba(255,158,100,0.10)'
      ctx.fillRect(bandX - 36, 114, 72, 240)
      ctx.strokeStyle = dir > 0 ? accent(5) : accent(6)
      ctx.lineWidth = 1.5
      ctx.globalAlpha = 0.45
      ctx.beginPath()
      ctx.moveTo(bandX, 120)
      ctx.lineTo(bandX, 348)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
    // 随风飞掠的气流线条。
    ctx.strokeStyle = dir > 0 ? accent(5) : accent(6)
    ctx.lineWidth = 1.6
    ctx.globalAlpha = 0.25 + 0.35 * strength
    for (let i = 0; i < 10; i += 1) {
      const y = 116 + ((i * 23) % 210)
      const speed = 260 + (i % 3) * 70
      const raw = (i * 97 + (t / 1000) * speed * dir) % (VIEW_W + 80)
      const x = ((raw + VIEW_W + 80) % (VIEW_W + 80)) - 40
      const len = 26 + strength * 28
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + len * dir, y)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  } else if (state.gustPhase === 'warn') {
    // 预警期：在来风一侧边缘给出淡淡呼吸光晕。
    const pulse = 0.06 + 0.06 * Math.sin(t / 70)
    ctx.fillStyle = 'rgba(224,175,104,' + pulse.toFixed(3) + ')'
    const edgeX = state.windDir >= 0 ? 0 : VIEW_W - 28
    ctx.fillRect(edgeX, 112, 28, 246)
  }
}

/** 绘制起点与终点高台、钢丝锚桩和终点旗帜。 */
function drawPlatformsAndRope(ctx: CanvasRenderingContext2D, state: TightropeState, camX: number, t: number): void {
  const cfg = levelConfig(state)
  const leftStart = -PLATFORM_W - camX
  const leftEnd = 0 - camX
  const rightStart = cfg.len - camX

  // 左起点高台与塔身。
  ctx.fillStyle = THEME.panel
  ctx.fillRect(leftStart, ROPE_Y, PLATFORM_W, VIEW_H - ROPE_Y)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.strokeRect(leftStart, ROPE_Y, PLATFORM_W, VIEW_H - ROPE_Y)
  ctx.fillStyle = accent(0)
  ctx.fillRect(leftStart, ROPE_Y, PLATFORM_W, 5)

  // 右终点高台与塔身。
  ctx.fillStyle = THEME.panel
  ctx.fillRect(rightStart, ROPE_Y, PLATFORM_W, VIEW_H - ROPE_Y)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.strokeRect(rightStart, ROPE_Y, PLATFORM_W, VIEW_H - ROPE_Y)
  ctx.fillStyle = THEME.good
  ctx.fillRect(rightStart, ROPE_Y, PLATFORM_W, 5)

  // 终点旗杆与飘动旗帜。
  const flagX = rightStart + 36
  const wave = Math.sin(t / 150) * 3
  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(flagX, ROPE_Y)
  ctx.lineTo(flagX, ROPE_Y - 54)
  ctx.stroke()
  ctx.fillStyle = THEME.good
  ctx.beginPath()
  ctx.moveTo(flagX, ROPE_Y - 54)
  ctx.lineTo(flagX + 26, ROPE_Y - 45 + wave)
  ctx.lineTo(flagX, ROPE_Y - 36)
  ctx.closePath()
  ctx.fill()

  // 钢丝：从左锚点经行人脚底微垂至右锚点。
  const walkerSX = state.x - camX
  const footY = state.phase === 'fall' ? ROPE_Y : ROPE_Y + ropeSag(state)
  ctx.strokeStyle = 'rgba(226,226,238,0.85)'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(leftEnd, ROPE_Y + 2)
  if (state.phase === 'fall') {
    ctx.lineTo(rightStart, ROPE_Y + 2)
  } else {
    ctx.lineTo(walkerSX, footY + 2)
    ctx.lineTo(rightStart, ROPE_Y + 2)
  }
  ctx.stroke()

  // 两端钢丝固定铆钉。
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.arc(leftEnd, ROPE_Y + 2, 4, 0, Math.PI * 2)
  ctx.arc(rightStart, ROPE_Y + 2, 4, 0, Math.PI * 2)
  ctx.fill()
}

/** 绘制侧视钢丝行人：按 walk / fall / clear 分支呈现姿态与平衡杆。 */
function drawWalker(ctx: CanvasRenderingContext2D, state: TightropeState, camX: number): void {
  const cfg = levelConfig(state)
  const sx = state.x - camX
  const baseY = ROPE_Y + ropeSag(state)
  const dangerRatio = Math.min(1, Math.abs(state.lean) / cfg.fall)

  ctx.save()
  if (state.phase === 'fall') {
    const p = 1 - Math.max(0, state.phaseT / FALL_MS)
    const dropY = p * p * 150
    const driftX = state.fallDir * p * 38
    ctx.translate(sx + driftX, ROPE_Y + dropY)
    ctx.rotate(state.lean + state.fallDir * p * 2.2)
  } else {
    ctx.translate(sx, baseY)
    ctx.rotate(state.lean)
  }

  // 步态双腿：小碎步步幅减半。
  const strideAmp = state.phase === 'clear' ? 0 : (state.careful ? 4.5 : 9)
  const swing = Math.sin(state.stepPhase * Math.PI * 2) * strideAmp
  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(0, -22)
  ctx.lineTo(-swing, 0)
  ctx.moveTo(0, -22)
  ctx.lineTo(swing, 0)
  ctx.stroke()

  // 躯干与服装高光（倾角接近阈值时偏红预警）。
  const bodyColor = state.phase === 'clear'
    ? THEME.good
    : (dangerRatio > 0.72 ? THEME.bad : accent(0))
  glow(ctx, bodyColor, 8)
  ctx.strokeStyle = bodyColor
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(0, -22)
  ctx.lineTo(0, -48)
  ctx.stroke()
  noGlow(ctx)

  // 头部与飘带。
  ctx.fillStyle = THEME.text
  ctx.beginPath()
  ctx.arc(0, -57, 8, 0, Math.PI * 2)
  ctx.fill()
  // 头巾飘带随风向甩动。
  const scarfDir = state.windDir !== 0 ? state.windDir : -1
  ctx.strokeStyle = accent(4)
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, -59)
  ctx.quadraticCurveTo(scarfDir * 10, -61, scarfDir * 18, -54)
  ctx.stroke()

  // 手臂与长平衡杆（倾角响应玩家力矩输入）。
  const poleTilt = state.lastTorque * 0.24
  ctx.save()
  ctx.translate(0, -39)
  ctx.rotate(poleTilt)
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(-42, 0)
  ctx.lineTo(42, 0)
  ctx.stroke()
  ctx.fillStyle = accent(5)
  ctx.beginPath()
  ctx.arc(-42, 0, 3.5, 0, Math.PI * 2)
  ctx.arc(42, 0, 3.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.restore()
}

/** 绘制单个半透明 HUD 卡片背景。 */
function drawHudBox(ctx: CanvasRenderingContext2D, r: UiRect, border: string = THEME.panelEdge): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 8)
  ctx.fillStyle = 'rgba(30,30,42,0.88)'
  ctx.fill()
  ctx.strokeStyle = border
  ctx.lineWidth = 1
  ctx.stroke()
}

/** 绘制小风旗与方向箭头图标。 */
function drawWindGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: number,
  color: string,
  moving: boolean,
): void {
  const d = dir >= 0 ? 1 : -1
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 2
  // 方向主箭杆。
  ctx.beginPath()
  ctx.moveTo(cx - 18 * d, cy)
  ctx.lineTo(cx + 16 * d, cy)
  ctx.stroke()
  // 箭头尖。
  ctx.beginPath()
  ctx.moveTo(cx + 20 * d, cy)
  ctx.lineTo(cx + 11 * d, cy - 5)
  ctx.lineTo(cx + 11 * d, cy + 5)
  ctx.closePath()
  ctx.fill()
  // 移动阵风额外画反向副箭示警。
  if (moving) {
    ctx.globalAlpha = 0.65
    ctx.beginPath()
    ctx.moveTo(cx - 20 * d, cy + 6)
    ctx.lineTo(cx - 12 * d, cy + 3)
    ctx.lineTo(cx - 12 * d, cy + 9)
    ctx.closePath()
    ctx.fill()
    ctx.globalAlpha = 1
  }
}

/** 绘制顶部四卡 HUD、步态徽章与底部进度条（所有矩形两两不重叠）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: TightropeState): void {
  const cfg = levelConfig(state)
  ctx.textBaseline = 'alphabetic'

  // 1) 左卡：关卡与生命。
  drawHudBox(ctx, HUD_LEFT_RECT)
  hudPair(ctx, HUD_LEFT_RECT.x + HUD_LEFT_RECT.w - 10, 28, '关卡', state.level + '/' + LEVELS.length, 'right', accent(0))
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('生命', HUD_LEFT_RECT.x + 44, 48)
  for (let i = 0; i < START_LIVES; i += 1) {
    const cx = HUD_LEFT_RECT.x + 64 + i * 24
    const cy = 44
    const alive = i < state.lives
    ctx.beginPath()
    ctx.arc(cx, cy, 6, 0, Math.PI * 2)
    ctx.fillStyle = alive ? THEME.bad : 'rgba(226,226,238,0.16)'
    ctx.fill()
  }

  // 2) 中左卡：固定宽度倾角仪表。
  const ratio = Math.max(-1, Math.min(1, state.lean / cfg.fall))
  const absRatio = Math.abs(ratio)
  drawHudBox(ctx, HUD_BALANCE_RECT, absRatio > 0.72 ? THEME.bad : THEME.panelEdge)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('倾角', HUD_BALANCE_RECT.x + HUD_BALANCE_RECT.w / 2, 26)
  const barX = HUD_BALANCE_RECT.x + 14
  const barW = HUD_BALANCE_RECT.w - 28
  const barY = 36
  const barH = 10
  roundRectPath(ctx, barX, barY, barW, barH, 5)
  ctx.fillStyle = THEME.bgBottom
  ctx.fill()
  // 两端危险区色块。
  ctx.fillStyle = 'rgba(247,118,142,0.35)'
  ctx.fillRect(barX + 2, barY + 1, 18, barH - 2)
  ctx.fillRect(barX + barW - 20, barY + 1, 18, barH - 2)
  // 中心零刻度。
  const midX = barX + barW / 2
  ctx.strokeStyle = 'rgba(226,226,238,0.45)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(midX, barY - 2)
  ctx.lineTo(midX, barY + barH + 2)
  ctx.stroke()
  // 当前倾角游标。
  const needleX = midX + ratio * (barW / 2 - 5)
  const needleColor = absRatio > 0.72 ? THEME.bad : (absRatio > 0.45 ? THEME.gold : THEME.good)
  glow(ctx, needleColor, 6)
  ctx.fillStyle = needleColor
  ctx.beginPath()
  ctx.arc(needleX, barY + barH / 2, 5, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)

  // 3) 中右卡：风况与预警指示。
  const windBorder = state.gustPhase === 'warn'
    ? THEME.gold
    : (state.gustPhase === 'blow' ? accent(5) : THEME.panelEdge)
  drawHudBox(ctx, HUD_WIND_RECT, windBorder)
  const windCx = HUD_WIND_RECT.x + HUD_WIND_RECT.w / 2
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  if (state.gustPhase === 'idle') {
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('风平', windCx, 26)
    ctx.strokeStyle = 'rgba(226,226,238,0.3)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(windCx - 16, 42)
    ctx.lineTo(windCx + 16, 42)
    ctx.stroke()
  } else if (state.gustPhase === 'warn') {
    ctx.fillStyle = THEME.gold
    ctx.fillText(cfg.movingGust ? '移风预警' : '阵风预警', windCx, 26)
    drawWindGlyph(ctx, windCx, 41, state.windDir, THEME.gold, cfg.movingGust)
  } else {
    const blowColor = state.windDir >= 0 ? accent(5) : accent(6)
    ctx.fillStyle = blowColor
    ctx.fillText(cfg.movingGust ? '移动阵风' : '侧向阵风', windCx, 26)
    drawWindGlyph(ctx, windCx, 41, state.windDir, blowColor, cfg.movingGust)
  }

  // 4) 右卡：得分与时间（全部右锚定，数字位数变化不抖动）。
  drawHudBox(ctx, HUD_SCORE_RECT)
  const scoreRight = HUD_SCORE_RECT.x + HUD_SCORE_RECT.w - 10
  hudPair(ctx, scoreRight, 28, '得分', String(Math.floor(state.score)), 'right', THEME.gold)
  const timeColor = state.time < 5 ? THEME.bad : THEME.text
  hudPair(ctx, scoreRight, 48, '时间', Math.ceil(state.time) + 's', 'right', timeColor)

  // 5) 步态徽章（位于帮助按钮下方）。
  roundRectPath(ctx, CAREFUL_RECT.x, CAREFUL_RECT.y, CAREFUL_RECT.w, CAREFUL_RECT.h, 5)
  ctx.fillStyle = state.careful ? 'rgba(158,206,106,0.22)' : 'rgba(30,30,42,0.88)'
  ctx.fill()
  ctx.strokeStyle = state.careful ? THEME.good : THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = state.careful ? THEME.good : THEME.textMuted
  ctx.fillText(state.careful ? '碎步' : '常步', CAREFUL_RECT.x + CAREFUL_RECT.w / 2, CAREFUL_RECT.y + 14)

  // 6) 底部固定宽度进度条（左侧标签、中间轨道、右侧右锚定百分比）。
  roundRectPath(ctx, PROGRESS_RECT.x, PROGRESS_RECT.y, PROGRESS_RECT.w, PROGRESS_RECT.h, 8)
  ctx.fillStyle = 'rgba(30,30,42,0.86)'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('进度', PROGRESS_RECT.x + 12, PROGRESS_RECT.y + 15)
  const pBarX = PROGRESS_RECT.x + 50
  const pBarW = PROGRESS_RECT.w - 116
  const pBarY = PROGRESS_RECT.y + 7
  const pRatio = Math.max(0, Math.min(1, state.x / cfg.len))
  roundRectPath(ctx, pBarX, pBarY, pBarW, 8, 4)
  ctx.fillStyle = THEME.bgBottom
  ctx.fill()
  if (pRatio > 0.01) {
    roundRectPath(ctx, pBarX, pBarY, pBarW * pRatio, 8, 4)
    ctx.fillStyle = accent(0)
    ctx.fill()
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText(Math.floor(pRatio * 100) + '%', PROGRESS_RECT.x + PROGRESS_RECT.w - 12, PROGRESS_RECT.y + 15)
}

/** 绘制空中风旗预警/吹风横幅（非重叠独立区域 WIND_FLAG_RECT）。 */
function drawWindBanner(ctx: CanvasRenderingContext2D, state: TightropeState): void {
  if (state.gustPhase === 'idle') return
  const cfg = levelConfig(state)
  const r = WIND_FLAG_RECT
  const isWarn = state.gustPhase === 'warn'
  const color = isWarn ? THEME.gold : (state.windDir >= 0 ? accent(5) : accent(6))

  roundRectPath(ctx, r.x, r.y, r.w, r.h, 8)
  ctx.fillStyle = 'rgba(24,24,34,0.92)'
  ctx.fill()
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.stroke()

  // 左侧小风旗 + 箭头。
  const poleX = r.x + 18
  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(poleX, r.y + 27)
  ctx.lineTo(poleX, r.y + 8)
  ctx.stroke()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(poleX, r.y + 8)
  ctx.lineTo(poleX + 12 * (state.windDir >= 0 ? 1 : -1), r.y + 13)
  ctx.lineTo(poleX, r.y + 18)
  ctx.closePath()
  ctx.fill()
  drawWindGlyph(ctx, r.x + 56, r.y + 17, state.windDir, color, cfg.movingGust)

  // 右侧右锚定文字（与图形分区清晰，同带无其他文字）。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = color
  const label = isWarn
    ? (Math.max(0, state.gustT).toFixed(1) + 's 来风')
    : (cfg.movingGust ? '来回移动风' : (state.windDir >= 0 ? '向右强风' : '向左强风'))
  ctx.fillText(label, r.x + r.w - 12, r.y + 21)

  // 预警倒计时细条。
  if (isWarn) {
    const frac = Math.max(0, Math.min(1, state.gustT / WARN_S))
    ctx.fillStyle = THEME.gold
    ctx.fillRect(r.x + 10, r.y + r.h - 4, (r.w - 20) * frac, 2)
  }
}

/** 绘制进行中的短暂阶段提示（过关或摔落）。 */
function drawPhaseNotice(ctx: CanvasRenderingContext2D, state: TightropeState): void {
  if (state.phase === 'clear') {
    ctx.font = 'bold 20px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.good
    ctx.fillText('抵达对岸 · 过关！', VIEW_W / 2, 148)
  } else if (state.phase === 'fall') {
    ctx.font = 'bold 20px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.bad
    ctx.fillText('失去平衡 · 剩余 ' + state.lives + ' 命', VIEW_W / 2, 148)
  }
}

/** 绘制右上角 60×24 帮助按钮（任何状态下均可见可点）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  const b = HELP_BTN_RECT
  roundRectPath(ctx, b.x, b.y, b.w, b.h, 6)
  ctx.fillStyle = open ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = open ? accent(0) : THEME.panelEdge
  ctx.lineWidth = 1.2
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = open ? THEME.bgBottom : THEME.text
  ctx.fillText(open ? '关闭' : '说明', b.x + b.w / 2, b.y + 16)
}

/** 绘制帮助面板：15-16px 字体、≤8 行，必须在渲染函数最末尾调用。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const r = HELP_PANEL_RECT
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 10)
  ctx.fillStyle = 'rgba(22,22,34,0.96)'
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('走钢丝玩法说明', r.x + r.w / 2, r.y + 30)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, r.x + r.w / 2, r.y + 62 + i * 27)
  }
}

/**
 * 判断逻辑坐标点是否命中 60×24 帮助按钮。
 * @param px - 逻辑横坐标。
 * @param py - 逻辑纵坐标。
 * @returns 命中返回 true。
 */
export function hitHelpButton(px: number, py: number): boolean {
  const b = HELP_BTN_RECT
  return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h
}

/**
 * 渲染走钢丝一帧：按 playing / over / win / paused / help 显式分支，
 * 帮助面板固定在函数最末尾绘制，保证始终处于最顶层。
 * @param ctx - 2d 绘图上下文。
 * @param state - 对局状态。
 * @param t - 累计动画时间（毫秒）。
 * @param particles - 可选粒子池，用于在场景后绘制爆发效果。
 * @param dtMs - 本帧经过毫秒数（用于粒子更新）。
 */
export function renderTightrope(
  ctx: CanvasRenderingContext2D,
  state: TightropeState,
  t: number,
  particles?: ParticleSystem,
  dtMs = 16,
): void {
  const camX = cameraX(state)
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawScenery(ctx, camX)
  drawWindEffects(ctx, state, t)
  drawPlatformsAndRope(ctx, state, camX, t)
  drawWalker(ctx, state, camX)
  if (particles !== undefined) particles.tick(ctx, dtMs)
  drawHud(ctx, state)

  // 显式按游戏状态分支绘制：通关 / 失败 / 暂停 / 进行中。
  if (state.over === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '全关通关', '最终得分 ' + Math.floor(state.score) + ' · 按 R 或点击再玩', THEME.gold)
  } else if (state.over === 'lives') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '摔落出局', '第 ' + state.level + ' 关 · 得分 ' + Math.floor(state.score) + ' · R 或点击重开', THEME.bad)
  } else if (state.over === 'timeout') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '时间耗尽', '第 ' + state.level + ' 关 · 得分 ' + Math.floor(state.score) + ' · R 或点击重开', THEME.bad)
  } else if (state.paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · 按 R 重开', THEME.text)
  } else {
    // playing 分支：行进中显示风旗预警，摔落或抵岸显示短暂阶段横幅。
    if (state.phase === 'walk') drawWindBanner(ctx, state)
    else drawPhaseNotice(ctx, state)
  }

  // 帮助按钮始终置于幕布之上便于点击；帮助面板固定最后绘制。
  drawHelpButton(ctx, state.help)
  if (state.help) drawHelpPanel(ctx)
}
