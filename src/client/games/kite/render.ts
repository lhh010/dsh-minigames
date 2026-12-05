/**
 * 风筝游戏渲染:纯 canvas 绘制函数,无自身状态,按 state 字段显式
 * 分支(进行中/各失败原因/通关/暂停/帮助),帮助面板最后绘制在最上层。
 */
import type { KiteState } from './engine.ts'
import { GROUND_Y, ANCHOR_Y, LEVELS } from './engine.ts'
import { THEME, accent, glow, noGlow, roundRectPath, drawBackground, drawOverlay, hudPair, spaced } from '../theme.ts'

/** 帮助面板文案(≤8 行,渲染为 15px 正文)。 */
const HELP_LINES: ReadonlyArray<string> = [
  '移动鼠标:地面基座左右跟随',
  '↑ 放线 / ↓ 收线:调整风筝高度',
  '碰到浮灯得分,限时收齐过关',
  '风筝转满一圈得特技分',
  '躲开飞鸟,撞上即失败',
  '张力持续过高会断线',
  '线松弛且持续下降会失速',
  'P 暂停 · R 重开 · H 开合本说明',
]

/** 各失败/通关原因对应的标题与副标题。 */
const OVER_TEXT: Record<string, [string, string]> = {
  break: ['线断了', '张力太高把线绷断,R 或点击重开'],
  stall: ['失速坠地', '线太松且持续下降,R 或点击重开'],
  crash: ['坠地', '风筝栽到了地上,R 或点击重开'],
  bird: ['撞上飞鸟', 'R 或点击重开'],
  timeout: ['时间耗尽', '浮灯没收齐,R 或点击重开'],
  win: ['通关', '收齐了所有浮灯!'],
}

/**
 * 「说明」按钮的命中矩形(逻辑坐标)。
 * @param w - 逻辑画布宽。
 * @returns 按钮矩形。
 */
export function helpBtnRect(w: number): { x: number, y: number, w: number, h: number } {
  return { x: w - 72, y: 10, w: 60, h: 24 }
}

/** 画一根随风漂移的气流短线。 */
function drawStreaks(ctx: CanvasRenderingContext2D, w: number, wind: number, t: number): void {
  ctx.strokeStyle = 'rgba(226,226,238,0.14)'
  ctx.lineWidth = 1
  for (let i = 0; i < 8; i += 1) {
    const y = 64 + ((i * 53) % 220)
    const x = ((i * 137 + t * wind * 0.3) % (w + 60)) - 30
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 24, y)
    ctx.stroke()
  }
}

/** 画地面与放线的基座小人。 */
function drawGround(ctx: CanvasRenderingContext2D, w: number, h: number, anchorX: number): void {
  ctx.fillStyle = THEME.panel
  ctx.fillRect(0, GROUND_Y, w, h - GROUND_Y)
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, GROUND_Y)
  ctx.lineTo(w, GROUND_Y)
  ctx.stroke()
  // 基座小人:头 + 身 + 双臂举线。
  ctx.fillStyle = THEME.text
  ctx.beginPath()
  ctx.arc(anchorX, ANCHOR_Y - 30, 5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(anchorX, ANCHOR_Y - 25)
  ctx.lineTo(anchorX, ANCHOR_Y - 8)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(anchorX - 7, ANCHOR_Y - 22)
  ctx.lineTo(anchorX + 7, ANCHOR_Y - 24)
  ctx.stroke()
}

/** 画风筝线:松弛时下垂成弧,高张力时变红。 */
function drawLine(ctx: CanvasRenderingContext2D, state: KiteState): void {
  const ax = state.anchorX
  const ay = ANCHOR_Y - 24
  const d = Math.hypot(state.kx - ax, state.ky - ay)
  const sag = Math.min(70, Math.max(0, (state.L - d) * 0.6))
  const mx = (ax + state.kx) / 2
  const my = (ay + state.ky) / 2 + sag
  ctx.strokeStyle = state.tension > 0.7 ? THEME.bad : 'rgba(226,226,238,0.55)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.quadraticCurveTo(mx, my, state.kx, state.ky)
  ctx.stroke()
}

/** 画菱形风筝与摆动的尾带。 */
function drawKite(ctx: CanvasRenderingContext2D, state: KiteState, t: number): void {
  ctx.save()
  ctx.translate(state.kx, state.ky)
  ctx.rotate(state.heading)
  const color = accent(0)
  glow(ctx, color, 12)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(20, 0)
  ctx.lineTo(0, 12)
  ctx.lineTo(-26, 0)
  ctx.lineTo(0, -12)
  ctx.closePath()
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = 'rgba(13,13,20,0.5)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(20, 0)
  ctx.lineTo(-26, 0)
  ctx.moveTo(0, 12)
  ctx.lineTo(0, -12)
  ctx.stroke()
  // 尾带:从尾部延伸的正弦飘带与两个结。
  ctx.strokeStyle = accent(2)
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(-26, 0)
  const wave = Math.sin(t / 180) * 6
  ctx.bezierCurveTo(-44, wave, -52, -wave, -70, wave)
  ctx.stroke()
  ctx.fillStyle = accent(3)
  ctx.beginPath()
  ctx.arc(-48, wave / 2, 3, 0, Math.PI * 2)
  ctx.arc(-64, -wave / 2, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 画浮灯:未收集发光,已收集变暗。 */
function drawLanterns(ctx: CanvasRenderingContext2D, state: KiteState): void {
  for (let i = 0; i < state.lanterns.length; i += 1) {
    const l = state.lanterns[i]!
    if (l.collected) {
      ctx.globalAlpha = 0.25
      ctx.strokeStyle = THEME.textMuted
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = 1
      continue
    }
    const color = accent(1 + (i % 3))
    glow(ctx, color, 14)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2)
    ctx.fill()
    noGlow(ctx)
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    ctx.beginPath()
    ctx.arc(l.x, l.y, 3, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(226,226,238,0.4)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(l.x, l.y + l.r)
    ctx.lineTo(l.x, l.y + l.r + 5)
    ctx.stroke()
  }
}

/** 画扑翼的飞鸟。 */
function drawBirds(ctx: CanvasRenderingContext2D, state: KiteState, t: number): void {
  ctx.strokeStyle = THEME.text
  ctx.lineWidth = 2
  for (let i = 0; i < state.birds.length; i += 1) {
    const b = state.birds[i]!
    const flap = Math.sin(t / 120 + i * 2) * 4
    ctx.beginPath()
    ctx.moveTo(b.x - 8, b.y - flap * 0.5)
    ctx.quadraticCurveTo(b.x, b.y + flap, b.x + 8, b.y - flap * 0.5)
    ctx.stroke()
  }
}

/** 画 HUD:分数/时间右锚定,张力表与浮灯进度居中,说明按钮右上。 */
function drawHud(ctx: CanvasRenderingContext2D, state: KiteState, w: number, t: number): void {
  hudPair(ctx, 170, 26, '分', String(state.score), 'right', THEME.gold)
  const timeColor = state.time < 10 ? THEME.bad : THEME.text
  hudPair(ctx, 170, 48, '时', Math.ceil(state.time) + 's', 'right', timeColor)

  // 张力表:固定宽度条,中段刻度,颜色随张力由绿变红。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('张力', 312, 26)
  const barX = 320
  const barW = 160
  roundRectPath(ctx, barX, 20, barW, 8, 4)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  if (state.tension > 0.04) {
    const ratio = Math.min(1, state.tension)
    ctx.fillStyle = ratio > 0.7 ? THEME.bad : ratio > 0.45 ? THEME.gold : THEME.good
    roundRectPath(ctx, barX, 20, barW * ratio, 8, 4)
    ctx.fill()
  }
  ctx.strokeStyle = 'rgba(226,226,238,0.35)'
  ctx.beginPath()
  ctx.moveTo(barX + barW / 2, 18)
  ctx.lineTo(barX + barW / 2, 30)
  ctx.stroke()

  // 浮灯进度(居中,数字变化不影响两侧布局)。
  const cfg = LEVELS[state.level - 1]!
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('灯 ' + state.collected + '/' + cfg.lanterns + ' · 第 ' + state.level + ' 关', 400, 48)

  // 风向箭头与风速(底部左侧,数值右锚定)。
  hudPair(ctx, 96, GROUND_Y - 12, '风', String(Math.round(state.wind)), 'right')
  ctx.strokeStyle = accent(6)
  ctx.lineWidth = 2
  const wy = GROUND_Y - 16
  const wlen = 14 + state.wind * 0.5
  ctx.beginPath()
  ctx.moveTo(110, wy)
  ctx.lineTo(110 + wlen, wy)
  ctx.lineTo(104 + wlen, wy - 4)
  ctx.stroke()

  // 说明按钮(60×24,固定矩形)。
  const btn = helpBtnRect(w)
  roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 6)
  ctx.fillStyle = state.help ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = state.help ? '#10101a' : THEME.text
  ctx.fillText(state.help ? '关闭' : '说明', btn.x + btn.w / 2, btn.y + 16)
  void t
}

/** 画帮助面板:必须最后调用,保证盖在所有内容之上。 */
function drawHelp(ctx: CanvasRenderingContext2D, w: number): void {
  const px = w / 2 - 200
  roundRectPath(ctx, px, 66, 400, 262, 10)
  ctx.fillStyle = 'rgba(30,30,42,0.96)'
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('风筝玩法', w / 2, 96)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, w / 2, 124 + i * 26)
  }
}

/**
 * 渲染一帧:进行中画场景与 HUD,结束后画对应文案遮罩,帮助面板最后。
 * @param ctx - 2d 上下文。
 * @param state - 游戏状态。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 挂载起累计毫秒(动画相位)。
 */
export function renderKite(ctx: CanvasRenderingContext2D, state: KiteState, w: number, h: number, t: number): void {
  drawBackground(ctx, w, h)
  drawStreaks(ctx, w, state.wind, t)
  drawGround(ctx, w, h, state.anchorX)
  drawLanterns(ctx, state)
  drawBirds(ctx, state, t)
  drawLine(ctx, state)
  drawKite(ctx, state, t)
  drawHud(ctx, state, w, t)
  if (state.over !== null) {
    const entry = OVER_TEXT[state.over] ?? OVER_TEXT.win!
    const title = state.over === 'win' ? '通 关' : spaced(entry[0])
    drawOverlay(ctx, w, h, title, entry[1], state.over === 'win' ? THEME.gold : THEME.bad)
  } else if (state.paused) {
    drawOverlay(ctx, w, h, spaced('已暂停'), 'P 继续放风筝')
  }
  if (state.help) drawHelp(ctx, w)
}