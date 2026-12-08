/**
 * 「灯塔引航」渲染层：纯 canvas 绘制，无 DOM、无状态副作用。海面、礁
 * 石、港口、灯塔与光束、船只、HUD、过关横幅与终局遮罩；「说明」按钮与
 * 帮助面板画在整个渲染函数的最末尾（最上层），任何阶段都可开合。对
 * state.phase 的每个取值（playing / levelClear / over / win）都有明确画面。
 */
import {
  BEAM_HALF, BEAM_RANGE, DOCK_R, ISLAND_R, LIGHTHOUSE,
  levelConfig, normAngle, type LighthouseState, type Ship,
} from './engine.ts'
import { THEME, accent, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath, spaced } from '../theme.ts'

/** 「说明」按钮矩形（逻辑坐标，index 层点击命中同源使用）。 */
export const HELP_RECT = { x: 560, y: 8, w: 60, h: 24 }

/** 帮助面板矩形（逻辑坐标）。 */
const HELP_PANEL = { x: 100, y: 120, w: 440, h: 240 }

/** 帮助面板行文案（15px、8 行）。 */
const HELP_LINES: string[] = [
  '你是灯塔：光束绕塔自动旋转，照亮航道。',
  '被照亮的船会修正航向，绕开礁石驶向港口。',
  '黑暗中的船按惯性直行，容易撞上礁石。',
  '←/→：微调光束角速度；点击海面：优先扫向该处。',
  '撞礁扣 1 条命（共 3 条），关卡超时也判负。',
  '每关引航足额的船进港即过关，共 5 关。',
  '关卡越高：船更快、礁石更多、光束更迟钝。',
  'H：帮助 / P：暂停 / 结束后点击或空格重开。',
]

/** 静态波纹（确定性的装饰，不依赖随机）。 */
const WAVES: { x: number; y: number; w: number }[] = [
  { x: 90, y: 110, w: 26 }, { x: 200, y: 60, w: 22 }, { x: 430, y: 90, w: 26 },
  { x: 540, y: 180, w: 20 }, { x: 120, y: 300, w: 24 }, { x: 500, y: 330, w: 26 },
  { x: 220, y: 400, w: 20 }, { x: 90, y: 200, w: 22 }, { x: 560, y: 60, w: 22 },
]

/** 画海面静态波纹。 */
function drawWaves(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = 'rgba(122,162,247,0.16)'
  ctx.lineWidth = 2
  for (const w of WAVES) {
    ctx.beginPath()
    ctx.arc(w.x, w.y, w.w, Math.PI * 0.15, Math.PI * 0.85)
    ctx.stroke()
  }
}

/** 画港口：金色泊位与停泊圈。 */
function drawPort(ctx: CanvasRenderingContext2D, state: LighthouseState): void {
  glow(ctx, THEME.gold, 14)
  ctx.fillStyle = THEME.gold
  roundRectPath(ctx, state.port.x - 30, state.port.y - 10, 60, 18, 4)
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = 'rgba(224,175,104,0.45)'
  ctx.setLineDash([5, 5])
  ctx.beginPath()
  ctx.arc(state.port.x, state.port.y, DOCK_R, Math.PI, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = '#15151b'
  ctx.font = 'bold 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('港', state.port.x, state.port.y + 4)
}

/** 画一块礁石的不规则轮廓。 */
function drawRock(ctx: CanvasRenderingContext2D, rock: { x: number; y: number; r: number; verts: number[] }): void {
  ctx.beginPath()
  for (let i = 0; i < rock.verts.length; i += 1) {
    const a = (i / rock.verts.length) * Math.PI * 2
    const px = rock.x + Math.cos(a) * rock.verts[i]!
    const py = rock.y + Math.sin(a) * rock.verts[i]!
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fillStyle = '#3b3f52'
  ctx.fill()
  ctx.strokeStyle = 'rgba(226,226,238,0.28)'
  ctx.lineWidth = 1.5
  ctx.stroke()
}

/** 画灯塔小岛与塔身。 */
function drawLighthouse(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.fillStyle = '#2a2f45'
  ctx.beginPath()
  ctx.arc(LIGHTHOUSE.x, LIGHTHOUSE.y, ISLAND_R, 0, Math.PI * 2)
  ctx.fill()
  ctx.save()
  ctx.translate(LIGHTHOUSE.x, LIGHTHOUSE.y)
  ctx.fillStyle = '#e2e2ee'
  roundRectPath(ctx, -7, -20, 14, 30, 3)
  ctx.fill()
  ctx.fillStyle = '#f7768e'
  ctx.fillRect(-7, -14, 14, 6)
  ctx.fillRect(-7, -2, 14, 6)
  ctx.fillStyle = '#e0af68'
  roundRectPath(ctx, -9, -26, 18, 8, 3)
  ctx.fill()
  const pulse = 0.7 + 0.3 * Math.sin(t / 260)
  glow(ctx, '#ffe08a', 18 * pulse)
  ctx.fillStyle = '#ffe08a'
  ctx.beginPath()
  ctx.arc(0, -22, 4, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  ctx.restore()
}

/** 画旋转光束（锥形渐变）。 */
function drawBeam(ctx: CanvasRenderingContext2D, state: LighthouseState, t: number): void {
  ctx.save()
  ctx.translate(LIGHTHOUSE.x, LIGHTHOUSE.y)
  ctx.rotate(state.beamAngle)
  const flicker = 0.85 + 0.15 * Math.sin(t / 90)
  const grad = ctx.createRadialGradient(0, 0, 14, 0, 0, BEAM_RANGE)
  grad.addColorStop(0, 'rgba(255,224,138,' + (0.4 * flicker).toFixed(3) + ')')
  grad.addColorStop(1, 'rgba(255,224,138,0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.arc(0, 0, BEAM_RANGE, -BEAM_HALF, BEAM_HALF)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** 画一艘船：三角船体 + 尾迹，被照亮时高亮。 */
function drawShip(ctx: CanvasRenderingContext2D, state: LighthouseState, ship: Ship): void {
  const lit = Math.abs(normAngle(angleToLighthouse(ship) - state.beamAngle)) <= BEAM_HALF + 0.001
  ctx.save()
  ctx.translate(ship.x, ship.y)
  ctx.rotate(ship.heading)
  ctx.strokeStyle = lit ? 'rgba(158,206,106,0.5)' : 'rgba(226,226,238,0.2)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-22, 0)
  ctx.lineTo(-8, 0)
  ctx.stroke()
  ctx.fillStyle = lit ? THEME.good : '#8a8aa0'
  if (lit) glow(ctx, THEME.good, 8)
  ctx.beginPath()
  ctx.moveTo(11, 0)
  ctx.lineTo(-8, 7)
  ctx.lineTo(-5, 0)
  ctx.lineTo(-8, -7)
  ctx.closePath()
  ctx.fill()
  noGlow(ctx)
  ctx.restore()
}

/** 灯塔到船的方位角（与引擎 isIlluminated 同式）。 */
function angleToLighthouse(ship: { x: number; y: number }): number {
  return Math.atan2(ship.y - LIGHTHOUSE.y, ship.x - LIGHTHOUSE.x)
}

/** 画顶部 HUD：关卡 / 引航进度 / 生命（左）与剩余时间（右对齐）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: LighthouseState): void {
  const cfg = levelConfig(state.level)
  hudPair(ctx, 12, 22, '关卡', String(state.level))
  hudPair(ctx, 12, 42, '引航', state.docked + '/' + cfg.ships)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  for (let i = 0; i < state.lives; i += 1) {
    ctx.fillStyle = THEME.bad
    ctx.fillText('♥', 12 + i * 20, 66)
  }
  const seconds = String(Math.ceil(state.timeLeft))
  hudPair(ctx, 548, 22, '剩余', seconds, 'right', state.timeLeft < 15 ? THEME.bad : THEME.text)
}

/** 画「说明」按钮（60×24）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = THEME.text
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(open ? '关闭' : '说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)
}

/** 画帮助面板（渲染最末尾调用，任何阶段置顶）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(20,20,30,0.94)'
  roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 10)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = accent(0)
  ctx.fillText('玩法说明', HELP_PANEL.x + HELP_PANEL.w / 2, HELP_PANEL.y + 30)
  ctx.font = '15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + HELP_PANEL.w / 2, HELP_PANEL.y + 58 + i * 22)
  }
}

/**
 * 主渲染入口：海面 → 港口 → 礁石 → 光束 → 灯塔 → 船只 → HUD →
 * 阶段遮罩/横幅 → 说明按钮 → 帮助面板（最后两步永远最上层）。
 * @param ctx - 画布上下文。
 * @param state - 局面。
 * @param w - 逻辑画布宽。
 * @param h - 逻辑画布高。
 * @param t - 当前时间戳 ms（动画相位用）。
 */
export function renderLighthouse(
  ctx: CanvasRenderingContext2D,
  state: LighthouseState,
  w: number,
  h: number,
  t: number,
): void {
  drawBackground(ctx, w, h)
  drawWaves(ctx)
  drawPort(ctx, state)
  for (const rock of state.rocks) drawRock(ctx, rock)
  drawBeam(ctx, state, t)
  drawLighthouse(ctx, t)
  for (const ship of state.ships) drawShip(ctx, state, ship)
  drawHud(ctx, state)
  if (state.phase === 'levelClear') {
    ctx.textAlign = 'center'
    ctx.font = 'bold 24px system-ui, sans-serif'
    ctx.fillStyle = THEME.good
    ctx.fillText(spaced('第' + state.level + '关引航完成'), w / 2, 130)
    ctx.font = '600 13px system-ui, sans-serif'
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('准备下一海域……', w / 2, 156)
  }
  if (state.paused && !state.over) {
    drawOverlay(ctx, w, h, '已暂停', '按 P 继续', THEME.text)
  }
  if (state.phase === 'over') {
    const title = state.reason === 'timeout' ? '引航超时' : '船损过重'
    const sub = state.reason === 'timeout' ? '港口等不到船了——点击或空格重开' : '撞礁耗尽了 3 条命——点击或空格重开'
    drawOverlay(ctx, w, h, title, sub, THEME.bad)
  }
  if (state.phase === 'win') {
    drawOverlay(ctx, w, h, '全部通关', '五个海域的船都平安进港了', THEME.gold)
  }
  drawHelpButton(ctx, state.helpOpen)
  if (state.helpOpen) drawHelpPanel(ctx)
}
