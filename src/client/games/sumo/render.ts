/**
 * 相扑推圈渲染:土俵圆台、双方力士圆盘、HUD 与各阶段覆盖层。
 * 帮助面板画在渲染函数最末尾(最上层),任何阶段可开合。
 */
import { THEME, accent, glow, noGlow, roundRectPath, drawBackground, drawOverlay, spaced } from '../theme.ts'
import {
  DISK_R,
  MAX_LEVEL,
  OPPONENTS_PER_LEVEL,
  RING_CX,
  RING_CY,
  RING_R,
  VIEW_H,
  VIEW_W,
  type Phase,
  type SumoState,
} from './engine.ts'

/** 说明按钮矩形(60x24,右上角)。 */
export const HELP_RECT = { x: 484, y: 10, w: 60, h: 24 } as const

/** 帮助面板正文(15px,8 行以内)。 */
const HELP_LINES = [
  '方向键 / WASD:移动并冲撞对手',
  '把对手推出土俵(圆环)即得分',
  '主动冲撞(接触时自己更快)更占便宜',
  '三局两胜制,连胜三名对手过关',
  '关卡越高对手越重、套路越多',
  '套路:直冲型 / 绕圈型 / 诱敌型',
  'P 或点「说明」:暂停与帮助',
  'R:重新开始整局',
] as const

/** 阶段提示文案。 */
const PHASE_TEXT: Record<Phase, string> = {
  ready: '准备……',
  playing: '',
  roundEnd: '回合结束',
  over: '失败',
  cleared: '通关',
}

/** 画土俵:外圈边界 + 内部沙色 + 中心圆心标记。 */
function drawRing(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath()
  ctx.arc(RING_CX, RING_CY, RING_R, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(120, 96, 64, 0.35)'
  ctx.fill()
  ctx.lineWidth = 4
  ctx.strokeStyle = accent(2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(RING_CX, RING_CY, RING_R - 26, 0, Math.PI * 2)
  ctx.lineWidth = 2
  ctx.strokeStyle = 'rgba(120, 96, 64, 0.6)'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(RING_CX, RING_CY, 10, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(120, 96, 64, 0.8)'
  ctx.fill()
}

/** 画一个力士圆盘(带速度方向指示与高光)。 */
function drawDisk(ctx: CanvasRenderingContext2D, x: number, y: number, hue: number, label: string): void {
  glow(ctx, accent(hue), 8)
  ctx.beginPath()
  ctx.arc(x, y, DISK_R, 0, Math.PI * 2)
  ctx.fillStyle = accent(hue)
  ctx.fill()
  noGlow(ctx)
  ctx.beginPath()
  ctx.arc(x - 5, y - 5, 5, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.fill()
  ctx.font = 'bold 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = THEME.text
  ctx.fillText(label, x, y + 1)
}

/** 顶栏 HUD:关卡 / 对手 / 回合比分(右锚,数字变化不跳动)。 */
function drawHud(ctx: CanvasRenderingContext2D, state: SumoState): void {
  ctx.textBaseline = 'alphabetic'
  ctx.font = '500 14px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.textAlign = 'left'
  ctx.fillText('关卡', 16, 30)
  ctx.fillText('对手', 100, 30)
  ctx.fillText('比分', 184, 30)
  ctx.fillStyle = THEME.text
  ctx.textAlign = 'right'
  ctx.fillText(String(state.level) + '/' + String(MAX_LEVEL), 88, 30)
  ctx.fillText(String(state.opponent + 1) + '/' + String(OPPONENTS_PER_LEVEL), 172, 30)
  ctx.fillText(state.wins + ' : ' + state.eWins, 246, 30)
  // 总分右锚至画布右缘。
  ctx.textAlign = 'right'
  ctx.fillText('累计 ' + state.totalWins, 468, 30)
  // 说明按钮。
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = THEME.textMuted
  ctx.stroke()
  ctx.font = '500 14px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('说明', HELP_RECT.x + 30, HELP_RECT.y + 17)
}

/** 阶段覆盖:准备倒计时、回合结果横幅、终局遮罩。 */
function drawPhaseOverlay(ctx: CanvasRenderingContext2D, state: SumoState, w: number, h: number): void {
  if (state.phase === 'ready') {
    const left = Math.max(0, 2 - state.phaseT)
    ctx.font = 'bold 30px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.text
    ctx.fillText(left > 0 ? left.toFixed(1) : '开始!', w / 2, RING_CY - RING_R - 18)
    return
  }
  if (state.phase === 'roundEnd') {
    const won = state.lastRoundWinner === 'p'
    const text = won ? spaced('得分') : spaced('失分')
    ctx.font = 'bold 22px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = won ? THEME.gold : THEME.bad
    ctx.fillText(text, w / 2, RING_CY - RING_R - 18)
    return
  }
  if (state.phase === 'over') {
    drawOverlay(ctx, w, h, spaced('力竭出局'), 'R 键再战一局', THEME.bad)
  } else if (state.phase === 'cleared') {
    drawOverlay(ctx, w, h, spaced('横纲通关'), '累计胜 ' + state.totalWins + ' 回合', THEME.gold)
  }
}

/** 碰撞火花:最近一次碰撞点的十字闪(强度取冲量)。 */
function drawHit(ctx: CanvasRenderingContext2D, state: SumoState): void {
  const hit = state.lastHit
  if (hit === null) return
  const r = 6 + Math.min(14, hit.power / 40)
  ctx.beginPath()
  ctx.moveTo(hit.x - r, hit.y)
  ctx.lineTo(hit.x + r, hit.y)
  ctx.moveTo(hit.x, hit.y - r)
  ctx.lineTo(hit.x, hit.y + r)
  ctx.lineWidth = 2
  ctx.strokeStyle = THEME.gold
  ctx.stroke()
}

/** 帮助面板(最上层,渲染函数末尾调用)。 */
function drawHelp(ctx: CanvasRenderingContext2D, w: number): void {
  const panelW = 400
  const panelH = 30 + HELP_LINES.length * 26 + 12
  const x = (w - panelW) / 2
  const y = 70
  roundRectPath(ctx, x, y, panelW, panelH, 10)
  ctx.fillStyle = 'rgba(18, 24, 34, 0.94)'
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = accent(0)
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('相扑推圈玩法', w / 2, y + 26)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i] ?? '', w / 2, y + 54 + i * 26)
  }
}

/**
 * 渲染一帧:土俵与力士、HUD、阶段覆盖,帮助面板最后置顶。
 * @param ctx - 2d 上下文。
 * @param state - 游戏状态。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 挂载起累计毫秒(未使用,保留统一签名)。
 */
export function renderSumo(ctx: CanvasRenderingContext2D, state: SumoState, w: number, h: number, t: number): void {
  drawBackground(ctx, w, h)
  drawRing(ctx)
  drawDisk(ctx, state.e.x, state.e.y, 1, '红')
  drawDisk(ctx, state.p.x, state.p.y, 0, '蓝')
  drawHud(ctx, state)
  drawHit(ctx, state)
  drawPhaseOverlay(ctx, state, w, h)
  if (state.helpOpen) drawHelp(ctx, w)
}
