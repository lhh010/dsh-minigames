/**
 * 调车场 canvas 渲染:纯绘制函数,按状态字段显式分支(playing / won /
 * lost / paused / help 各有画面)。帮助面板与说明按钮画在渲染函数最末
 * 尾(最上层),任何阶段可开合。无 DOM,粒子为模块内单例。
 */
import { accent, createParticles, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath, THEME } from '../theme.ts'
import { SPUR_CAP, type TrainyardState } from './engine.ts'

/** 渲染辅助状态(非游戏逻辑):暂停遮罩、帮助面板开合、瞬时提示。 */
export interface TrainyardUi {
  paused: boolean
  helpOpen: boolean
  notice: string
}

/** 说明按钮矩形(60×24,画布右上、HUD 带下方)。 */
export const HELP_BTN = { x: 412, y: 34, w: 60, h: 24 } as const

/** 主轨轨道纵向中心与左端留白。 */
const TRACK_Y = 150
const TRACK_X0 = 36
/** 侧线两格的车厢中心纵向位置(容量 2)。 */
const SPUR_YS = [196, 238]
/** 目标带与帮助面板矩形(与 HUD 带、说明按钮两两不相交)。 */
const TARGET_BAND = { x: 4, y: 306, w: 472, h: 28 } as const
const HELP_PANEL = { x: 20, y: 64, w: 440, h: 230 } as const

/** 帮助面板正文(15px,8 行)。 */
const HELP_LINES = [
  '主轨右端是出口:把车厢按目标顺序送出即过关。',
  '←/→:机车沿主轨移动,整列车随行。',
  '向左退行撞上停驻车厢会自动挂接;向右被其挡住。',
  '机车停在道岔位时,↓ 把紧邻机车的车厢推入侧线。',
  '车列为空且停在道岔位时,↑ 拉出侧线最上一节。',
  '机车在出口格按 → 送出紧邻车厢,顺序必须正确。',
  '侧线每条容量 2,后进先出;步数超预算即失败。',
  'R 重开本关 · P 暂停 · 点说明按钮查看本帮助。',
]

/** 模块级粒子系统(庆祝效果,渲染时随帧推进)。 */
const particles = createParticles()

/** 单元格宽(按主轨长度在固定轨段内均分)。 */
function cellW(state: TrainyardState): number {
  return (480 - 56 - TRACK_X0) / state.mainLen
}

/** 某格中心的 x 坐标。 */
function cellX(state: TrainyardState, cell: number): number {
  return TRACK_X0 + (cell + 0.5) * cellW(state)
}

/**
 * 送出车厢时的庆祝粒子:在出口端迸发金色。
 * @param state - 当前状态(用于定位出口坐标)。
 */
export function fxCelebrateExit(state: TrainyardState): void {
  particles.burst(TRACK_X0 + (state.mainLen + 0.45) * cellW(state), TRACK_Y, THEME.gold, 14, 150)
}

/**
 * 过关时的庆祝粒子:画布中心多色迸发。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 */
export function fxCelebrateWin(w: number, h: number): void {
  particles.burst(w / 2, h / 2, THEME.good, 22, 190)
  particles.burst(w / 2, h / 2, THEME.gold, 14, 150)
}

/**
 * 判断逻辑坐标是否命中说明按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 命中为 true。
 */
export function inHelpButton(x: number, y: number): boolean {
  return x >= HELP_BTN.x && x <= HELP_BTN.x + HELP_BTN.w && y >= HELP_BTN.y && y <= HELP_BTN.y + HELP_BTN.h
}

/** 画主轨、枕木、道岔、侧线与出口箭头。 */
function drawTrack(ctx: CanvasRenderingContext2D, state: TrainyardState): void {
  const cw = cellW(state)
  const x1 = TRACK_X0 + state.mainLen * cw
  ctx.strokeStyle = 'rgba(122,162,247,0.35)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(TRACK_X0 - 8, TRACK_Y - 5)
  ctx.lineTo(x1, TRACK_Y - 5)
  ctx.moveTo(TRACK_X0 - 8, TRACK_Y + 5)
  ctx.lineTo(x1, TRACK_Y + 5)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(52,52,74,0.8)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let c = 0; c < state.mainLen; c += 1) {
    const x = cellX(state, c)
    ctx.moveTo(x, TRACK_Y - 8)
    ctx.lineTo(x, TRACK_Y + 8)
  }
  ctx.stroke()
  for (let i = 0; i < 3; i += 1) {
    const sx = cellX(state, state.switches[i]!)
    const bottom = SPUR_YS[SPUR_YS.length - 1]! + 14
    ctx.strokeStyle = 'rgba(122,162,247,0.35)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(sx, TRACK_Y + 5)
    ctx.lineTo(sx, bottom)
    ctx.stroke()
    ctx.fillStyle = 'rgba(187,154,247,0.9)'
    ctx.beginPath()
    ctx.arc(sx, TRACK_Y, 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(226,226,238,0.25)'
    for (let k = 0; k < SPUR_CAP; k += 1) {
      ctx.beginPath()
      ctx.arc(sx - cw / 2 + 4, SPUR_YS[k]!, 2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.fillStyle = THEME.gold
  ctx.beginPath()
  ctx.moveTo(x1 + 2, TRACK_Y - 9)
  ctx.lineTo(x1 + 14, TRACK_Y)
  ctx.lineTo(x1 + 2, TRACK_Y + 9)
  ctx.closePath()
  ctx.fill()
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.gold
  ctx.fillText('出口', x1 + 4, TRACK_Y - 16)
}

/** 画一节车厢(主轨或侧线;是目标下一节时描金边)。 */
function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, id: number, hot: boolean): void {
  const h = 26
  ctx.fillStyle = accent(id - 1)
  if (hot) glow(ctx, THEME.gold, 8)
  roundRectPath(ctx, x - w / 2, y - h / 2, w - 3, h, 5)
  ctx.fill()
  noGlow(ctx)
  ctx.strokeStyle = hot ? THEME.gold : 'rgba(13,13,20,0.55)'
  ctx.lineWidth = hot ? 2 : 1
  ctx.stroke()
  ctx.font = 'bold 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#10101a'
  ctx.fillText(String(id), x, y + 4)
}

/** 画机车(青蓝色,带驾驶室窗与烟囱)。 */
function drawEngine(ctx: CanvasRenderingContext2D, x: number, w: number): void {
  const h = 28
  ctx.fillStyle = '#7dcfff'
  glow(ctx, '#7dcfff', 10)
  roundRectPath(ctx, x - w / 2 + 1, TRACK_Y - h / 2, w - 5, h, 6)
  ctx.fill()
  noGlow(ctx)
  ctx.fillStyle = '#10101a'
  roundRectPath(ctx, x - w / 2 + 5, TRACK_Y - 9, 8, 8, 2)
  ctx.fill()
  ctx.fillStyle = '#7dcfff'
  ctx.fillRect(x + w / 2 - 10, TRACK_Y - h / 2 - 5, 5, 6)
  ctx.font = 'bold 10px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#10101a'
  ctx.fillText('机车', x - 2, TRACK_Y + 11)
}

/** 画主轨上的机车、车列、停驻车厢与三条侧线车厢。 */
function drawFleet(ctx: CanvasRenderingContext2D, state: TrainyardState): void {
  const cw = cellW(state)
  const next = state.phase === 'playing' ? state.target[state.exit.length] : undefined
  drawEngine(ctx, cellX(state, state.enginePos), cw)
  for (let j = 0; j < state.consist.length; j += 1) {
    const id = state.consist[j]!
    drawCar(ctx, cellX(state, state.enginePos - 1 - j), TRACK_Y, cw - 2, id, id === next)
  }
  for (const p of state.parked) {
    drawCar(ctx, cellX(state, p.pos), TRACK_Y, cw - 2, p.id, p.id === next)
  }
  for (let i = 0; i < 3; i += 1) {
    const stack = state.spurs[i]!
    for (let k = 0; k < stack.length; k += 1) {
      const id = stack[k]!
      drawCar(ctx, cellX(state, state.switches[i]!), SPUR_YS[k]!, cw - 2, id, id === next)
    }
  }
}

/** 画 HUD 带:左关卡号、右剩余步(右锚,数字变化不跳动布局)。 */
function drawHud(ctx: CanvasRenderingContext2D, state: TrainyardState, total: number): void {
  ctx.fillStyle = 'rgba(30,30,42,0.92)'
  roundRectPath(ctx, 4, 4, 472, 24, 8)
  ctx.fill()
  ctx.strokeStyle = 'rgba(52,52,74,0.9)'
  ctx.lineWidth = 1
  ctx.stroke()
  hudPair(ctx, 14, 20, '关卡', (state.levelIndex + 1) + '/' + total)
  hudPair(ctx, 468, 20, '剩余步', String(Math.max(0, state.budget)), 'right', state.budget <= 3 ? THEME.bad : THEME.text)
}

/** 画底部目标带:固定宽度槽位,已送出锁定为金色,下一节呼吸描边。 */
function drawTarget(ctx: CanvasRenderingContext2D, state: TrainyardState, t: number): void {
  ctx.fillStyle = 'rgba(30,30,42,0.92)'
  roundRectPath(ctx, TARGET_BAND.x, TARGET_BAND.y, TARGET_BAND.w, TARGET_BAND.h, 8)
  ctx.fill()
  ctx.strokeStyle = 'rgba(52,52,74,0.9)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('目标', 14, 324)
  for (let i = 0; i < state.target.length; i += 1) {
    const x = 64 + i * 30
    const done = i < state.exit.length
    const isNext = i === state.exit.length && state.phase === 'playing'
    ctx.fillStyle = done ? THEME.good : 'rgba(226,226,238,0.08)'
    roundRectPath(ctx, x, 310, 26, 20, 4)
    ctx.fill()
    if (isNext) {
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t / 250)
      ctx.strokeStyle = THEME.gold
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.globalAlpha = 1
    }
    ctx.font = 'bold 12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = done ? '#10101a' : THEME.text
    ctx.fillText(String(state.target[i]!), x + 13, 324)
  }
}

/** 画说明按钮(60×24,任何阶段可见)。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, HELP_BTN.x, HELP_BTN.y, HELP_BTN.w, HELP_BTN.h, 6)
  ctx.fill()
  ctx.strokeStyle = helpOpen ? THEME.gold : THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = helpOpen ? THEME.gold : THEME.text
  ctx.fillText(helpOpen ? '关闭' : '说明', HELP_BTN.x + HELP_BTN.w / 2, HELP_BTN.y + 16)
}

/** 画帮助面板(渲染最末尾调用:16px 标题 + 15px×8 行正文)。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const px = HELP_PANEL.x
  const py = HELP_PANEL.y
  const pw = HELP_PANEL.w
  const ph = HELP_PANEL.h
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, px, py, pw, ph, 12)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('调车场 · 玩法', px + pw / 2, py + 34)
  ctx.strokeStyle = 'rgba(52,52,74,0.9)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(px + 24, py + 46)
  ctx.lineTo(px + pw - 24, py + 46)
  ctx.stroke()
  ctx.font = '15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, px + pw / 2, py + 70 + i * 22)
  }
}

/**
 * 渲染一帧:背景 → 轨道 → 车队 → 粒子 → HUD / 目标带 / 提示 → 阶段
 * 遮罩 → 最上层说明按钮与帮助面板。每个阶段(playing / won / lost /
 * paused)都有画面。
 * @param ctx - 画布上下文。
 * @param state - 当前游戏状态。
 * @param w - 逻辑宽(= VIEW_W)。
 * @param h - 逻辑高(= VIEW_H)。
 * @param t - 帧时间戳(ms,呼吸动效用)。
 * @param ui - 渲染辅助状态(暂停 / 帮助 / 瞬时提示)。
 */
export function renderTrainyard(
  ctx: CanvasRenderingContext2D,
  state: TrainyardState,
  w: number,
  h: number,
  t: number,
  ui: TrainyardUi,
): void {
  drawBackground(ctx, w, h)
  drawTrack(ctx, state)
  drawFleet(ctx, state)
  particles.tick(ctx, 16)
  drawHud(ctx, state, 6)
  drawTarget(ctx, state, t)
  if (ui.notice !== '') {
    ctx.font = '600 13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.bad
    ctx.fillText(ui.notice, w / 2, 84)
  }
  const isLast = state.levelIndex === 5
  if (ui.paused) {
    drawOverlay(ctx, w, h, '暂停', '按 P 继续 · R 重开本关')
  } else if (state.phase === 'won') {
    if (isLast) drawOverlay(ctx, w, h, '全部完成', '六关调毕 · 按 R 重新开始', THEME.good)
    else drawOverlay(ctx, w, h, '过关', '即将进入下一关 · 按 R 立即进入', THEME.good)
  } else if (state.phase === 'lost') {
    drawOverlay(ctx, w, h, '步数耗尽', '还差 ' + (state.target.length - state.exit.length) + ' 节 · 按 R 重开本关', THEME.bad)
  }
  // 最上层:说明按钮 + 帮助面板(渲染函数末尾)。
  drawHelpButton(ctx, ui.helpOpen)
  if (ui.helpOpen) drawHelpPanel(ctx)
}
