/**
 * 抽陀螺 Canvas 渲染：俯视竞技场（粗糙外圈 + 光滑内区）、双方转速表
 * （带脉动的节奏窗口带）、体力格、横幅与显式阶段遮罩。纯绘制，无 DOM。
 */
import type { SpinningTopState, Top, WhipResult } from './engine.ts'
import { CX, CY, FALL_SECONDS, MAX_OMEGA, MAX_STAMINA, PULSE_PERIOD, TOP_R, VIEW_H, VIEW_W, WINDOW_END, WINDOW_START, onRough } from './engine.ts'
import { THEME, accent, createParticles, drawBackground, drawOverlay, glow, noGlow, roundRectPath, type ParticleSystem } from '../theme.ts'

/** 画布矩形。 */
export interface Rect { x: number; y: number; w: number; h: number }

/** 右上角 60x24「说明」按钮。 */
export const HELP_RECT: Rect = { x: 568, y: 10, w: 60, h: 24 }
/** 帮助面板。 */
export const HELP_PANEL: Rect = { x: 40, y: 60, w: 560, h: 300 }
/** 左侧玩家转速表。 */
export const PLAYER_GAUGE: Rect = { x: 12, y: 40, w: 128, h: 150 }
/** 左侧体力格。 */
export const STAMINA_RECT: Rect = { x: 12, y: 198, w: 128, h: 22 }
/** 左侧抽鞭结果提示。 */
export const WHIP_RECT: Rect = { x: 12, y: 228, w: 128, h: 22 }
/** 右侧对手转速表。 */
export const AI_GAUGE: Rect = { x: 500, y: 40, w: 128, h: 150 }
/** 右侧生命。 */
export const LIVES_RECT: Rect = { x: 500, y: 198, w: 128, h: 22 }
/** 顶部回合横幅。 */
export const ROUND_RECT: Rect = { x: 160, y: 10, w: 240, h: 24 }
/** 底部按键提示。 */
export const STATUS_RECT: Rect = { x: 160, y: 384, w: 320, h: 16 }

/** 帮助面板文案（标题 + 正文，共 8 行）。 */
const HELP_LINES: readonly string[] = [
  '抽陀螺规则',
  '方向键 / WASD 移动陀螺，空格或点击抽鞭给陀螺加速。',
  '转速表上的亮带是节奏窗口：亮带闪耀时抽鞭得满加成，',
  '窗口外抽鞭只有弱加成并消耗 1 格体力（共 3 格，随时间回复）。',
  '两陀螺相碰时转速高的一方把对方撞开并夺走转速。',
  '把对手逼进粗糙外圈会让它减速更快；转速归零即倒下。',
  '共 5 回合，对手越来越快越来越重，光滑区越来越小。',
  'P 暂停 · R 重开 · H 或右上「说明」开关本面板',
]

/** 渲染层自持的状态（单实例）。 */
interface Fx {
  particles: ParticleSystem
  prevHits: number
  prevFalling: string | null
  spinPlayer: number
  spinAi: number
}

/** 判断点是否在矩形内。 */
function inside(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
}

/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中按钮。
 */
export function helpButtonHit(x: number, y: number): boolean {
  return inside(HELP_RECT, x, y)
}

/** 创建渲染层特效状态。 */
export function createSpinningTopFx(): Fx {
  return { particles: createParticles(), prevHits: 0, prevFalling: null, spinPlayer: 0, spinAi: 0 }
}

/** 画一个陀螺：旋转标记 + 高光，倒下时压扁抖动并缩小。 */
function drawTop(ctx: CanvasRenderingContext2D, t: Top, spin: number, color: string, falling: boolean, fallProgress: number): void {
  const wobble = falling ? Math.sin(fallProgress * 40) * 0.35 * fallProgress : 0
  const scale = falling ? 1 - fallProgress * 0.55 : 1
  const r = TOP_R * scale
  ctx.save()
  ctx.translate(t.x, t.y)
  ctx.rotate(wobble)
  ctx.scale(1, 1 - Math.abs(wobble) * 0.5)
  ctx.fillStyle = color
  glow(ctx, color, 10)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)
  ctx.fillStyle = 'rgba(255,255,255,0.22)'
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#15151b'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(Math.cos(spin) * r * 0.85, Math.sin(spin) * r * 0.85)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.restore()
}

/** 画转速表：标题、竖条、节奏窗口亮带、固定宽度右对齐数值。 */
function drawGauge(ctx: CanvasRenderingContext2D, r: Rect, title: string, omega: number, color: string, isPlayer: boolean, s: SpinningTopState): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 10)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(title, r.x + 12, r.y + 20)
  // 竖条：0..MAX_OMEGA 自下而上。
  const barX = r.x + 12
  const barY = r.y + 32
  const barW = 26
  const barH = r.h - 76
  roundRectPath(ctx, barX, barY, barW, barH, 5)
  ctx.fillStyle = 'rgba(255,255,255,0.06)'
  ctx.fill()
  const frac = Math.max(0, Math.min(1, omega / MAX_OMEGA))
  const fillH = barH * frac
  if (fillH > 1) {
    roundRectPath(ctx, barX, barY + barH - fillH, barW, fillH, 5)
    ctx.fillStyle = color
    glow(ctx, color, 8)
    ctx.fill()
    noGlow(ctx)
  }
  if (isPlayer) {
    // 节奏窗口亮带：位置固定在条高的 62%，开启时高亮并脉动。
    const bandY = barY + barH * (1 - 0.62)
    const pulse = 0.35 + 0.65 * Math.abs(Math.sin((s.pulseT / PULSE_PERIOD) * Math.PI * 2))
    const open = s.pulseT >= WINDOW_START && s.pulseT < WINDOW_END
    ctx.fillStyle = open ? THEME.gold : 'rgba(224,175,104,' + (pulse * 0.45).toFixed(3) + ')'
    ctx.fillRect(barX - 4, bandY - 2, barW + 8, 4)
  }
  // 数值区：固定宽度右对齐，与标题相距 ≥ 20px。
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText(String(Math.round(omega)), r.x + r.w - 12, r.y + 62, 70)
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('rpm', r.x + r.w - 12, r.y + 78, 70)
  // 状态提示：粗糙带 / 倒下。
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'right'
  if (s.falling !== null && ((isPlayer && s.falling === 'player') || (!isPlayer && s.falling === 'ai'))) {
    ctx.fillStyle = THEME.bad
    ctx.fillText('倒下！', r.x + r.w - 12, r.y + r.h - 14, 80)
  } else if (onRough(s, isPlayer ? s.player : s.ai)) {
    ctx.fillStyle = accent(4)
    ctx.fillText('粗糙带 · 衰减 ×3.2', r.x + r.w - 12, r.y + r.h - 14, 80)
  } else {
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('光滑区', r.x + r.w - 12, r.y + r.h - 14, 80)
  }
}

/** 画体力格。 */
function drawStamina(ctx: CanvasRenderingContext2D, s: SpinningTopState): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('体力', STAMINA_RECT.x, STAMINA_RECT.y + 16)
  for (let i = 0; i < MAX_STAMINA; i += 1) {
    const px = STAMINA_RECT.x + 44 + i * 26
    const filled = s.player.stamina >= i + 1
    roundRectPath(ctx, px, STAMINA_RECT.y + 3, 20, 14, 4)
    ctx.fillStyle = filled ? THEME.good : 'rgba(255,255,255,0.08)'
    ctx.fill()
  }
}

/** 画生命。 */
function drawLives(ctx: CanvasRenderingContext2D, s: SpinningTopState): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('生命', LIVES_RECT.x, LIVES_RECT.y + 16)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText('♥'.repeat(s.lives) + '♡'.repeat(Math.max(0, 2 - s.lives)), LIVES_RECT.x + LIVES_RECT.w, LIVES_RECT.y + 16)
}

/** 抽鞭结果提示（抽鞭后 0.4 秒内）。 */
function whipText(w: WhipResult): string {
  if (w === 'full') return '好鞭！满加成'
  if (w === 'weak') return '偏了 · 弱加成 -1 体力'
  return '没力气了，等体力回复'
}

/**
 * 渲染抽陀螺完整一帧。
 * 绘制顺序：背景 → 竞技场 → 陀螺 → HUD → 横幅 → 粒子 → 按显式阶段分支
 * （playing / paused / over / win）绘制遮罩 → 最末尾绘制帮助面板（help
 * 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
 * @param fx - 渲染层特效状态（由 createSpinningTopFx 创建）。
 * @param dtMs - 距上一帧的墙钟毫秒。
 */
export function renderSpinningTop(ctx: CanvasRenderingContext2D, state: SpinningTopState, fx: Fx, dtMs: number): void {
  const s = state
  drawBackground(ctx, VIEW_W, VIEW_H)

  // 竞技场：粗糙外圈（斜纹）+ 光滑内区。
  ctx.beginPath()
  ctx.arc(CX, CY, s.ringR, 0, Math.PI * 2)
  ctx.fillStyle = '#2a2230'
  ctx.fill()
  ctx.save()
  ctx.beginPath()
  ctx.arc(CX, CY, s.ringR, 0, Math.PI * 2)
  ctx.clip()
  ctx.strokeStyle = 'rgba(247,118,142,0.16)'
  ctx.lineWidth = 2
  for (let i = -s.ringR; i < s.ringR; i += 10) {
    ctx.beginPath()
    ctx.moveTo(CX + i, CY - s.ringR)
    ctx.lineTo(CX + i + s.ringR, CY + s.ringR)
    ctx.stroke()
  }
  ctx.restore()
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(CX, CY, s.ringR * 0.78, 0, Math.PI * 2)
  ctx.fillStyle = '#1b1b27'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.setLineDash([6, 6])
  ctx.stroke()
  ctx.setLineDash([])
  ctx.beginPath()
  ctx.arc(CX, CY, s.ringR, 0, Math.PI * 2)
  ctx.strokeStyle = accent(5)
  ctx.lineWidth = 2
  glow(ctx, accent(5), 6)
  ctx.stroke()
  noGlow(ctx)
  ctx.lineWidth = 1

  // 陀螺：标记旋转角随 ω 积分。
  fx.spinPlayer += (s.player.omega / 60) * Math.PI * 2 * (dtMs / 1000)
  fx.spinAi += (s.ai.omega / 60) * Math.PI * 2 * (dtMs / 1000)
  const fallProgress = s.falling === null ? 0 : 1 - s.fallTimer / FALL_SECONDS
  drawTop(ctx, s.player, fx.spinPlayer, accent(0), s.falling === 'player', fallProgress)
  drawTop(ctx, s.ai, fx.spinAi, accent(4), s.falling === 'ai', fallProgress)

  // 碰撞 / 倒下粒子。
  if (s.collisionsWon !== fx.prevHits) {
    fx.particles.burst((s.player.x + s.ai.x) / 2, (s.player.y + s.ai.y) / 2, THEME.gold, 12, 150)
    fx.prevHits = s.collisionsWon
  }
  if (s.falling !== null && s.falling !== fx.prevFalling) {
    const t = s.falling === 'player' ? s.player : s.ai
    fx.particles.burst(t.x, t.y, s.falling === 'player' ? THEME.bad : THEME.good, 18, 160)
    fx.prevFalling = s.falling
  }
  if (s.falling === null) fx.prevFalling = null

  // HUD。
  drawGauge(ctx, PLAYER_GAUGE, '我方转速', s.player.omega, accent(0), true, s)
  drawGauge(ctx, AI_GAUGE, '对手转速', s.ai.omega, accent(4), false, s)
  drawStamina(ctx, s)
  drawLives(ctx, s)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = s.whipFlash > 0 ? (s.lastWhip === 'full' ? THEME.good : THEME.gold) : THEME.textMuted
  ctx.fillText(s.whipFlash > 0 ? whipText(s.lastWhip) : '空格 / 点击 抽鞭', WHIP_RECT.x, WHIP_RECT.y + 16, WHIP_RECT.w)
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('第 ' + (s.round + 1) + ' / 5 回合', ROUND_RECT.x + ROUND_RECT.w / 2, ROUND_RECT.y + 17)
  ctx.fillStyle = THEME.textMuted
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.fillText('得分 ' + s.score, STATUS_RECT.x + STATUS_RECT.w / 2, STATUS_RECT.y + 17, STATUS_RECT.w)

  // 回合横幅。
  if (s.bannerTimer > 0) {
    ctx.globalAlpha = Math.min(1, s.bannerTimer)
    ctx.font = 'bold 24px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.text
    glow(ctx, accent(0), 10)
    ctx.fillText(s.banner, CX, CY - s.ringR + 30)
    noGlow(ctx)
    ctx.globalAlpha = 1
  }

  fx.particles.tick(ctx, dtMs)

  // 显式阶段分支。
  const phase = s.phase
  if (phase === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '游戏结束', '得分 ' + s.score + ' · 按空格或点击重新开始', THEME.bad)
  } else if (phase === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '五回合全胜', '得分 ' + s.score + ' · 按空格或点击再来一局', THEME.good)
  } else if (s.paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  }

  // 最末尾：帮助面板（help 分支）与始终可点的说明按钮。
  if (s.helpOpen) {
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
    for (let i = 1; i < HELP_LINES.length; i += 1) {
      ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 42 + i * 34, HELP_PANEL.w - 48)
    }
  }
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = s.helpOpen ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = s.helpOpen ? THEME.text : THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = s.helpOpen ? '#15151b' : THEME.text
  ctx.fillText(s.helpOpen ? '收起' : '说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + HELP_RECT.h / 2)
  ctx.textBaseline = 'alphabetic'
}
