/**
 * 跳绳渲染：纯 canvas 绘制（ctx, state, w, h, t），不持状态、不读 DOM。
 * 按 state 显式分支：进行中画面 / 暂停遮罩 / 结束遮罩 / 通关遮罩，每个
 * 状态都有画面。HUD 数字右对齐或固定锚点（位数变化不挪布局）；同一
 * 横排的相邻两段文字净距 ≥ 20px。说明按钮与帮助面板画在整个渲染
 * 函数的最末尾（最上层），任何阶段可开合。
 */
import { accent, drawBackground, drawOverlay, glow, noGlow, roundRectPath, THEME } from '../theme.ts'
import {
  DOUBLE_LEVEL, footFlash, GROUND_Y, LEVEL_COUNT, LEVEL_GOAL, LIVES_PER_PLAYER, PLAYER_X,
  PIVOT_Y, ROPE_R, VIEW_H, VIEW_W, type JumpRopeState,
} from './engine.ts'

/** 2π。 */
const TAU = Math.PI * 2

/** 说明按钮矩形（右下角 60x24，与场景/绳扫掠区均不相交）。 */
export const HELP_RECT = { x: VIEW_W - 84, y: VIEW_H - 38, w: 60, h: 24 }

/** 帮助面板的行文案（15px、7 行）。 */
const HELP_LINES: string[] = [
  '空格 / ↑ / 点击起跳，落地后才能再跳',
  '绳子扫过脚下的一瞬人在空中 = 成功',
  '踩在地上被扫到 = 绊绳：扣 1 命并换人',
  '双人轮流上场，换人后连击从 0 重新数',
  '累计 ' + LEVEL_GOAL + ' 分升 1 关，绳子越转越快',
  '第 ' + DOUBLE_LEVEL + ' 关双摇：转速倍增，过绳计 2 分',
  '两人生命耗尽即结束 · H 键开合本说明',
]

/**
 * 右对齐 HUD 对：值贴右缘 x，灰标签在值左侧（净距 22px）。
 * @param ctx - 画布上下文。
 * @param x - 右缘 x。
 * @param y - 文字基线 y。
 * @param label - 灰色标签。
 * @param value - 亮色值（右对齐，位数变化不挪布局）。
 */
function rightPair(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, value: string): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText(value, x, y)
  const valueWidth = ctx.measureText(value).width
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(label, x - valueWidth - 22, y)
}

/**
 * 两名玩家的生命串（P1｜P2，各 0-2 颗心，空时用 —）。
 * @param lives - 两名玩家的剩余生命。
 * @returns 固定格式的生命文本。
 */
function hearts(lives: [number, number]): string {
  const one = (n: number): string =>
    n > 0 ? '♥'.repeat(Math.max(0, Math.min(n, LIVES_PER_PLAYER))) : '—'
  return one(lives[0]) + '｜' + one(lives[1])
}

/**
 * 画一帧跳绳。
 * @param ctx - 画布上下文（fitCanvas 已施加逻辑坐标变换）。
 * @param state - 游戏状态（读 phase/paused/helpOpen 分支画面）。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 当前时间戳 ms（绳光呼吸动画用）。
 */
export function renderJumpRope(
  ctx: CanvasRenderingContext2D,
  state: JumpRopeState,
  w: number,
  h: number,
  t: number,
): void {
  drawBackground(ctx, w, h)

  // 地面：亮线 + 下方暗色地板带。
  ctx.fillStyle = THEME.panelEdge
  ctx.fillRect(0, GROUND_Y, w, 2)
  ctx.fillStyle = 'rgba(16,16,26,0.6)'
  ctx.fillRect(0, GROUND_Y + 2, w, h - GROUND_Y - 2)

  // 节奏提示闪光：绳下摆逼近脚下时，跳绳者脚下地面渐亮（准备起跳）。
  const flash = footFlash(state)
  if (flash > 0 && state.phase === 'playing' && !state.paused) {
    ctx.globalAlpha = flash * 0.6
    glow(ctx, THEME.gold, 12)
    ctx.fillStyle = THEME.gold
    roundRectPath(ctx, PLAYER_X - 46, GROUND_Y - 5, 92, 10, 5)
    ctx.fill()
    noGlow(ctx)
    ctx.globalAlpha = 1
  }

  // 跳绳者：起跳伸展、下落收拢的轻微形变；颜色随当前玩家。
  const bodyCenterY = GROUND_Y - 24 - state.y
  const squash = state.y <= 0 ? 1 : state.vy > 0 ? 1.12 : 0.92
  const bodyH = 34 * squash
  const playerColor = accent(state.turn)
  ctx.fillStyle = playerColor
  glow(ctx, playerColor, 10)
  roundRectPath(ctx, PLAYER_X - 13, bodyCenterY - bodyH / 2, 26, bodyH, 8)
  ctx.fill()
  noGlow(ctx)
  ctx.fillStyle = THEME.bgTop
  ctx.beginPath()
  ctx.arc(PLAYER_X + 5, bodyCenterY - bodyH / 2 + 10, 2.6, 0, TAU)
  ctx.fill()

  // 绳：绕髋部旋转的拖尾弧 + 绳头；旋转中心画两手。
  const a = ((state.ropeAngle % TAU) + TAU) % TAU
  const ropeColor = accent(1)
  ctx.strokeStyle = ropeColor
  ctx.lineWidth = 3
  glow(ctx, ropeColor, 6 + 2 * Math.sin(t / 300))
  ctx.beginPath()
  ctx.arc(PLAYER_X, PIVOT_Y, ROPE_R, a - 1.1, a)
  ctx.stroke()
  noGlow(ctx)
  const tipX = PLAYER_X + Math.cos(a) * ROPE_R
  const tipY = PIVOT_Y + Math.sin(a) * ROPE_R
  ctx.fillStyle = ropeColor
  ctx.beginPath()
  ctx.arc(tipX, tipY, 4.5, 0, TAU)
  ctx.fill()
  ctx.fillStyle = THEME.text
  ctx.beginPath()
  ctx.arc(PLAYER_X, PIVOT_Y, 5, 0, TAU)
  ctx.fill()

  // HUD 两行：左侧标签固定 x=16、值固定锚点 x=64；右侧右对齐贴 x=464。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('玩家', 16, 26)
  ctx.fillStyle = playerColor
  ctx.fillText('P' + (state.turn + 1) + ' · 连击 ' + state.hits, 64, 26)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('生命', 16, 48)
  ctx.fillStyle = THEME.text
  ctx.fillText(hearts(state.lives), 64, 48)
  rightPair(ctx, VIEW_W - 16, 26, '级别', state.level + '/' + LEVEL_COUNT)
  rightPair(ctx, VIEW_W - 16, 48, '总分', String(state.totalHits))
  if (state.double) {
    ctx.font = '600 13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.gold
    ctx.fillText('双摇 x2', 250, 26)
  }

  // 遮罩：按 phase/paused 显式分支，每态都有画面。
  if (state.paused) {
    drawOverlay(ctx, w, h, '已暂停', '按 P 继续 · H 说明')
  } else if (state.phase === "over") {
    drawOverlay(ctx, w, h, '游戏结束', '总分 ' + state.totalHits + ' · R / 空格 重开', THEME.bad)
  } else if (state.phase === "win") {
    drawOverlay(ctx, w, h, '全部通关', '总分 ' + state.totalHits + ' · R / 空格 重开', THEME.gold)
  }

  // 说明按钮（遮罩之后仍可见可点）。60x24，右下角。
  drawHelpButton(ctx, state.helpOpen)

  // 帮助面板：永远画在最末尾（最上层），任何阶段可开合。
  if (state.helpOpen) drawHelpPanel(ctx)
}

/**
 * 画右下角“说明”按钮。
 * @param ctx - 画布上下文。
 * @param open - 面板已展开时按钮高亮。
 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = open ? THEME.panelEdge : THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)
}

/**
 * 画帮助面板（含暗化蒙版，盖住整个画面）。固定矩形 70,76,340,214：
 * 标题基线 104，正文 7 行、基线 134 起、行距 24。
 * @param ctx - 画布上下文。
 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13,13,20,0.55)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  roundRectPath(ctx, 70, 76, 340, 214, 10)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText('跳绳 · 说明', VIEW_W / 2, 104)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, VIEW_W / 2, 134 + i * 24)
  }
}

/**
 * 点击是否命中说明按钮（逻辑坐标）。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export function helpButtonHit(x: number, y: number): boolean {
  return (
    x >= HELP_RECT.x &&
    x <= HELP_RECT.x + HELP_RECT.w &&
    y >= HELP_RECT.y &&
    y <= HELP_RECT.y + HELP_RECT.h
  )
}
