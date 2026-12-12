/**
 * 沙壶球（shuffleboard）画布渲染：纯函数，仅读取状态与渲染选项。
 * 渲染顺序：背景 → 木桌与分区/悬边/尽头槽 → 瞄准线与落点预览 → 圆盘与
 * 碰撞火花 → 顶栏 HUD 与底栏力度/余盘条 → 显式状态遮罩（playing/roundEnd/
 * matchEnd/paused/win/over）→ 说明按钮 → 帮助面板（渲染函数最末尾置顶）。
 */
import { THEME, accent, drawBackground, drawOverlay, glow, noGlow, roundRectPath, spaced } from '../theme.ts'
import {
  DISC_R,
  DISCS_PER_SIDE,
  END_X,
  HANG_X,
  LAUNCH_X,
  LAUNCH_Y,
  MAX_LEVEL,
  TABLE_BOTTOM,
  TABLE_LEFT,
  TABLE_TOP,
  VIEW_H,
  VIEW_W,
  ZONE1_X,
  ZONE2_X,
  ZONE3_X,
  aiProfileOf,
  powerForTravel,
  predictStop,
  zoneValue,
  type Disc,
  type ShuffleboardState,
} from './engine.ts'

/** 矩形坐标定义。 */
export interface UiRect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** 渲染附加选项（由 index 层维护并传入）。 */
export interface RenderOptions {
  readonly aimAngle: number
  readonly power: number
  readonly charging: boolean
  readonly paused: boolean
  readonly helpOpen: boolean
}

/** 顶栏各固定宽度 HUD 矩形（y=10..34，两两不相交，间距 12px）。 */
export const HUD_LEVEL_RECT: UiRect = { x: 16, y: 10, w: 120, h: 24 }
export const HUD_OPP_RECT: UiRect = { x: 148, y: 10, w: 112, h: 24 }
export const HUD_SCORE_RECT: UiRect = { x: 272, y: 10, w: 112, h: 24 }
export const HUD_POINTS_RECT: UiRect = { x: 396, y: 10, w: 104, h: 24 }
export const HUD_TURN_RECT: UiRect = { x: 512, y: 10, w: 120, h: 24 }
/** 右上角说明按钮矩形（60x24，任何阶段可点击开合帮助面板）。 */
export const HELP_RECT: UiRect = { x: 644, y: 10, w: 60, h: 24 }

/** 木桌外框矩形（y=54..356，与顶栏距 20px、与底栏距 16px）。 */
export const TABLE_FRAME_RECT: UiRect = { x: 16, y: 54, w: 688, h: 302 }
/** 回合/单场结算横幅矩形（居中于桌面上方）。 */
export const BANNER_RECT: UiRect = { x: 196, y: 158, w: 328, h: 94 }

/** 底栏各固定宽度矩形（y=372..404，两两不相交，间距 24px）。 */
export const PLAYER_TRAY_RECT: UiRect = { x: 16, y: 372, w: 164, h: 32 }
export const POWER_BOX_RECT: UiRect = { x: 204, y: 372, w: 312, h: 32 }
export const POWER_TRACK_RECT: UiRect = { x: 256, y: 380, w: 196, h: 16 }
export const AI_TRAY_RECT: UiRect = { x: 540, y: 372, w: 164, h: 32 }

/** 帮助面板矩形（位于顶栏下方，不遮挡右上角说明按钮）。 */
export const HELP_PANEL_RECT: UiRect = { x: 104, y: 58, w: 512, h: 302 }

/** 帮助面板正文（15px，8 行）。 */
const HELP_LINES: readonly string[] = [
  '鼠标在桌面上移动瞄准方向，按住左键蓄力，松手将红盘滑出。',
  '也可用 ↑/↓ 微调角度、按住空格蓄力松手出手。',
  '圆盘受摩擦减速停下，盘间弹性碰撞可将对方撞偏或撞出尽头。',
  '右端依次为 1 分、2 分、3 分区；压在尽头边沿为 4 分悬边！',
  '圆心滑出右端尽头会跌入界外槽，计 0 分并退出本回合。',
  '红蓝交替各掷 4 枚，仅最靠右圆盘所属一方累加该方全部分区盘。',
  '每场三局两胜，依次击败 5 名实力递增的 AI 对手即可通关。',
  'P 暂停，R 重开，H 或右上角「说明」按钮随时开关本面板。',
]

/** 玩家红盘主色与亮边。 */
const RED_MAIN = '#f7768e'
const RED_RIM = '#ff9eb0'
/** AI 蓝盘主色与亮边。 */
const BLUE_MAIN = '#7aa2f7'
const BLUE_RIM = '#a6c1ff'

/**
 * 判断逻辑坐标是否落在指定矩形内。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @param r - 目标矩形。
 * @returns 命中返回 true。
 */
export function hitRect(x: number, y: number, r: UiRect): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
}

/** 画顶栏圆角底框。 */
function drawBox(ctx: CanvasRenderingContext2D, r: UiRect, border: string = THEME.panelEdge): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = border
  ctx.stroke()
}

/** 画沙壶长桌：木框、枫木桌面、三条分区、悬边亮带与右侧界外槽。 */
function drawTable(ctx: CanvasRenderingContext2D): void {
  // 外框（深胡桃木色）。
  roundRectPath(ctx, TABLE_FRAME_RECT.x, TABLE_FRAME_RECT.y, TABLE_FRAME_RECT.w, TABLE_FRAME_RECT.h, 10)
  ctx.fillStyle = '#2c201b'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#5c4334'
  ctx.stroke()

  // 有效滑行木板面。
  const plankW = END_X - TABLE_LEFT
  const plankH = TABLE_BOTTOM - TABLE_TOP
  ctx.fillStyle = '#3c2e24'
  ctx.fillRect(TABLE_LEFT, TABLE_TOP, plankW, plankH)

  // 柔和木纹横条。
  ctx.fillStyle = 'rgba(255, 224, 180, 0.035)'
  for (let y = TABLE_TOP + 12; y < TABLE_BOTTOM; y += 22) {
    ctx.fillRect(TABLE_LEFT, y, plankW, 7)
  }

  // 1 / 2 / 3 分区色带。
  ctx.fillStyle = 'rgba(122, 162, 247, 0.11)'
  ctx.fillRect(ZONE1_X, TABLE_TOP, ZONE2_X - ZONE1_X, plankH)
  ctx.fillStyle = 'rgba(158, 206, 106, 0.13)'
  ctx.fillRect(ZONE2_X, TABLE_TOP, ZONE3_X - ZONE2_X, plankH)
  ctx.fillStyle = 'rgba(224, 175, 104, 0.18)'
  ctx.fillRect(ZONE3_X, TABLE_TOP, HANG_X - ZONE3_X, plankH)
  // 4 分悬边金带。
  ctx.fillStyle = 'rgba(255, 158, 100, 0.32)'
  ctx.fillRect(HANG_X, TABLE_TOP, END_X - HANG_X, plankH)

  // 右侧界外槽（深色凹槽，跌落圆盘停在此处）。
  const troughW = TABLE_FRAME_RECT.x + TABLE_FRAME_RECT.w - 8 - END_X
  ctx.fillStyle = '#141118'
  ctx.fillRect(END_X, TABLE_TOP, troughW, plankH)

  // 分区线与中线。
  ctx.lineWidth = 1.5
  ctx.strokeStyle = 'rgba(226, 226, 238, 0.25)'
  for (const zx of [ZONE1_X, ZONE2_X, ZONE3_X]) {
    ctx.beginPath()
    ctx.moveTo(zx, TABLE_TOP)
    ctx.lineTo(zx, TABLE_BOTTOM)
    ctx.stroke()
  }
  // 悬边虚线。
  ctx.setLineDash([4, 4])
  ctx.strokeStyle = 'rgba(255, 158, 100, 0.7)'
  ctx.beginPath()
  ctx.moveTo(HANG_X, TABLE_TOP)
  ctx.lineTo(HANG_X, TABLE_BOTTOM)
  ctx.stroke()
  ctx.setLineDash([])
  // 尽头落崖红金边。
  ctx.lineWidth = 2.5
  ctx.strokeStyle = THEME.bad
  ctx.beginPath()
  ctx.moveTo(END_X, TABLE_TOP)
  ctx.lineTo(END_X, TABLE_BOTTOM)
  ctx.stroke()

  // 出手线与出手圆点。
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(226, 226, 238, 0.16)'
  ctx.beginPath()
  ctx.moveTo(LAUNCH_X, TABLE_TOP)
  ctx.lineTo(LAUNCH_X, TABLE_BOTTOM)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(LAUNCH_X, LAUNCH_Y, DISC_R + 4, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(226, 226, 238, 0.28)'
  ctx.stroke()

  // 桌面分区标注（同一水平带 y=84 净距均 >= 38px；悬边提示独占底带 y=336）。
  ctx.font = 'bold 13px system-ui, sans-serif'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('出手区', LAUNCH_X, 84)
  ctx.fillStyle = accent(0)
  ctx.fillText('1分', (ZONE1_X + ZONE2_X) / 2, 84)
  ctx.fillStyle = THEME.good
  ctx.fillText('2分', (ZONE2_X + ZONE3_X) / 2, 84)
  ctx.fillStyle = THEME.gold
  ctx.fillText('3分', (ZONE3_X + HANG_X) / 2, 84)
  ctx.fillStyle = THEME.bad
  ctx.fillText('出局', END_X + troughW / 2, 84)
  ctx.textAlign = 'right'
  ctx.fillStyle = accent(6)
  ctx.fillText('悬边 4分', END_X - 4, 336)
}

/** 画瞄准方向线与蓄力时的落点提示圈。 */
function drawAimGuide(ctx: CanvasRenderingContext2D, state: ShuffleboardState, opts: RenderOptions): void {
  if (state.phase !== 'aim' || state.turn !== 'P') return
  const len = opts.charging ? 110 + opts.power * 80 : 96
  const ex = LAUNCH_X + Math.cos(opts.aimAngle) * len
  const ey = LAUNCH_Y + Math.sin(opts.aimAngle) * len
  ctx.save()
  ctx.setLineDash([6, 6])
  ctx.lineWidth = 2
  ctx.strokeStyle = opts.charging ? THEME.gold : RED_RIM
  ctx.beginPath()
  ctx.moveTo(LAUNCH_X, LAUNCH_Y)
  ctx.lineTo(ex, ey)
  ctx.stroke()
  ctx.setLineDash([])
  // 待出手红盘虚影。
  ctx.beginPath()
  ctx.arc(LAUNCH_X, LAUNCH_Y, DISC_R, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(247, 118, 142, 0.35)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = RED_MAIN
  ctx.stroke()
  // 蓄力时显示无碰撞理论停点标记。
  if (opts.charging) {
    const stop = predictStop(opts.aimAngle, opts.power)
    const clampedX = Math.max(TABLE_LEFT + DISC_R, Math.min(END_X + 22, stop.x))
    const clampedY = Math.max(TABLE_TOP + DISC_R, Math.min(TABLE_BOTTOM - DISC_R, stop.y))
    const overEnd = stop.x > END_X
    ctx.beginPath()
    ctx.arc(clampedX, clampedY, DISC_R, 0, Math.PI * 2)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = overEnd ? THEME.bad : THEME.gold
    ctx.stroke()
  }
  ctx.restore()
}

/** 画单枚沙壶圆盘（金属环 + 红/蓝顶盖 + 高光；出局盘半透明停在槽内）。 */
function drawDisc(ctx: CanvasRenderingContext2D, d: Disc, lead: boolean): void {
  const isPlayer = d.owner === 'P'
  const main = isPlayer ? RED_MAIN : BLUE_MAIN
  const rim = isPlayer ? RED_RIM : BLUE_RIM
  ctx.save()
  if (d.off) ctx.globalAlpha = 0.38
  if (lead && !d.off) glow(ctx, THEME.gold, 12)
  // 外金属底座。
  ctx.beginPath()
  ctx.arc(d.x, d.y, DISC_R, 0, Math.PI * 2)
  ctx.fillStyle = '#c8cddc'
  ctx.fill()
  noGlow(ctx)
  // 顶盖色圈。
  ctx.beginPath()
  ctx.arc(d.x, d.y, DISC_R - 2.6, 0, Math.PI * 2)
  ctx.fillStyle = main
  ctx.fill()
  ctx.lineWidth = lead && !d.off ? 2 : 1
  ctx.strokeStyle = lead && !d.off ? THEME.gold : rim
  ctx.stroke()
  // 高光点。
  ctx.beginPath()
  ctx.arc(d.x - 3.5, d.y - 3.5, 3, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
  ctx.fill()
  // 处于计分区内的圆盘绘中心金色细环（避免相贴圆盘出现近距文字）。
  if (!d.off && zoneValue(d.x) > 0) {
    ctx.beginPath()
    ctx.arc(d.x, d.y, 4.2, 0, Math.PI * 2)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = THEME.gold
    ctx.stroke()
  }
  ctx.restore()
}

/** 画碰撞瞬间的十字火花。 */
function drawHitSpark(ctx: CanvasRenderingContext2D, state: ShuffleboardState): void {
  const hit = state.lastHit
  if (hit === null) return
  const age = state.time - hit.t
  if (age < 0 || age > 0.25) return
  const alpha = 1 - age / 0.25
  const r = 7 + Math.min(14, hit.impulse / 18)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(hit.x - r, hit.y)
  ctx.lineTo(hit.x + r, hit.y)
  ctx.moveTo(hit.x, hit.y - r)
  ctx.lineTo(hit.x, hit.y + r)
  ctx.stroke()
  ctx.restore()
}

/** 顶栏 HUD：全部固定宽度容器，动态数值右锚避免跳动，同行净距 >= 41px。 */
function drawHud(ctx: CanvasRenderingContext2D, state: ShuffleboardState): void {
  const prof = aiProfileOf(state.level)
  drawBox(ctx, HUD_LEVEL_RECT)
  drawBox(ctx, HUD_OPP_RECT)
  drawBox(ctx, HUD_SCORE_RECT)
  drawBox(ctx, HUD_POINTS_RECT)
  const turnColor = state.turn === 'P' ? RED_MAIN : BLUE_MAIN
  drawBox(ctx, HUD_TURN_RECT, turnColor)

  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textBaseline = 'alphabetic'
  // 关卡（右锚）。
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText('关卡 ' + state.level + '/' + MAX_LEVEL, HUD_LEVEL_RECT.x + HUD_LEVEL_RECT.w - 8, 27)
  // 当前 AI 称号（居中）。
  ctx.textAlign = 'center'
  ctx.fillStyle = BLUE_RIM
  ctx.fillText(prof.name, HUD_OPP_RECT.x + HUD_OPP_RECT.w / 2, 27)
  // 局分（右锚）。
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.gold
  ctx.fillText('局分 ' + state.scores[0] + ':' + state.scores[1], HUD_SCORE_RECT.x + HUD_SCORE_RECT.w - 8, 27)
  // 总分（右锚）。
  ctx.fillStyle = THEME.good
  ctx.fillText('总分 ' + state.points[0], HUD_POINTS_RECT.x + HUD_POINTS_RECT.w - 8, 27)
  // 当前出手提示（居中）。
  ctx.textAlign = 'center'
  ctx.fillStyle = turnColor
  const phaseTag = state.phase === 'sliding' ? '滑行中'
    : state.phase === 'roundEnd' ? '回合结算'
    : state.phase === 'matchEnd' ? '单场结束'
    : state.turn === 'P' ? '第' + state.round + '回·红方' : '第' + state.round + '回·蓝方'
  ctx.fillText(phaseTag, HUD_TURN_RECT.x + HUD_TURN_RECT.w / 2, 27)
}

/** 底栏：双方余盘托盘 + 蓄力力度条（带分区刻度与右锚百分比）。 */
function drawBottomBar(ctx: CanvasRenderingContext2D, state: ShuffleboardState, opts: RenderOptions): void {
  drawBox(ctx, PLAYER_TRAY_RECT)
  drawBox(ctx, POWER_BOX_RECT, opts.charging ? THEME.gold : THEME.panelEdge)
  drawBox(ctx, AI_TRAY_RECT)

  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textBaseline = 'alphabetic'
  // 玩家余盘。
  ctx.textAlign = 'left'
  ctx.fillStyle = RED_RIM
  ctx.fillText('红盘', PLAYER_TRAY_RECT.x + 10, 393)
  for (let i = 0; i < DISCS_PER_SIDE; i += 1) {
    ctx.beginPath()
    ctx.arc(PLAYER_TRAY_RECT.x + 64 + i * 24, 388, 7, 0, Math.PI * 2)
    ctx.fillStyle = i < state.left[0] ? RED_MAIN : 'rgba(226, 226, 238, 0.14)'
    ctx.fill()
  }

  // 力度条与刻度。
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('力度', POWER_BOX_RECT.x + 12, 393)
  roundRectPath(ctx, POWER_TRACK_RECT.x, POWER_TRACK_RECT.y, POWER_TRACK_RECT.w, POWER_TRACK_RECT.h, 5)
  ctx.fillStyle = '#12121a'
  ctx.fill()
  const fillW = Math.max(0, Math.min(1, opts.power)) * POWER_TRACK_RECT.w
  if (fillW > 0.5) {
    roundRectPath(ctx, POWER_TRACK_RECT.x, POWER_TRACK_RECT.y, fillW, POWER_TRACK_RECT.h, 5)
    ctx.fillStyle = opts.power > 0.9 ? THEME.bad : opts.power > 0.78 ? THEME.gold : THEME.good
    ctx.fill()
  }
  // 1/2/3 分区及尽头参考刻度。
  const marks = [ZONE1_X, ZONE2_X, ZONE3_X, END_X]
  ctx.lineWidth = 1
  for (let i = 0; i < marks.length; i += 1) {
    const p = Math.max(0, Math.min(1, powerForTravel(marks[i]! - LAUNCH_X)))
    const mx = POWER_TRACK_RECT.x + p * POWER_TRACK_RECT.w
    ctx.strokeStyle = i === 3 ? THEME.bad : 'rgba(226, 226, 238, 0.45)'
    ctx.beginPath()
    ctx.moveTo(mx, POWER_TRACK_RECT.y)
    ctx.lineTo(mx, POWER_TRACK_RECT.y + POWER_TRACK_RECT.h)
    ctx.stroke()
  }
  // 百分比右锚。
  ctx.textAlign = 'right'
  ctx.fillStyle = opts.charging ? THEME.gold : THEME.text
  ctx.fillText(Math.round(opts.power * 100) + '%', POWER_BOX_RECT.x + POWER_BOX_RECT.w - 10, 393)

  // AI 余盘。
  for (let i = 0; i < DISCS_PER_SIDE; i += 1) {
    ctx.beginPath()
    ctx.arc(AI_TRAY_RECT.x + 24 + i * 24, 388, 7, 0, Math.PI * 2)
    ctx.fillStyle = i < state.left[1] ? BLUE_MAIN : 'rgba(226, 226, 238, 0.14)'
    ctx.fill()
  }
  ctx.textAlign = 'right'
  ctx.fillStyle = BLUE_RIM
  ctx.fillText('蓝盘', AI_TRAY_RECT.x + AI_TRAY_RECT.w - 10, 393)
}

/** 回合或单场结算浮窗横幅。 */
function drawResultBanner(ctx: CanvasRenderingContext2D, title: string, detail: string, color: string): void {
  roundRectPath(ctx, BANNER_RECT.x, BANNER_RECT.y, BANNER_RECT.w, BANNER_RECT.h, 10)
  ctx.fillStyle = 'rgba(18, 18, 28, 0.9)'
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = color
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = 'bold 20px system-ui, sans-serif'
  ctx.fillStyle = color
  ctx.fillText(spaced(title), BANNER_RECT.x + BANNER_RECT.w / 2, BANNER_RECT.y + 40)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText(detail, BANNER_RECT.x + BANNER_RECT.w / 2, BANNER_RECT.y + 72)
}

/** 右上角 60x24 说明按钮（在状态遮罩之后画，确保始终可见可点）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = open ? 'rgba(122, 162, 247, 0.28)' : 'rgba(255, 255, 255, 0.12)'
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = open ? accent(0) : THEME.textMuted
  ctx.stroke()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = THEME.text
  ctx.fillText(open ? '关闭' : '说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 17)
}

/** 帮助面板（渲染函数最末尾绘制，最上层，15-16px，8 行）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  roundRectPath(ctx, HELP_PANEL_RECT.x, HELP_PANEL_RECT.y, HELP_PANEL_RECT.w, HELP_PANEL_RECT.h, 10)
  ctx.fillStyle = 'rgba(16, 18, 28, 0.96)'
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = accent(0)
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('沙壶球玩法说明', HELP_PANEL_RECT.x + HELP_PANEL_RECT.w / 2, HELP_PANEL_RECT.y + 30)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i] ?? '', HELP_PANEL_RECT.x + HELP_PANEL_RECT.w / 2, HELP_PANEL_RECT.y + 62 + i * 28)
  }
}

/**
 * 渲染完整一帧：按显式状态分支绘制（playing/paused/win/over），
 * 帮助面板置于渲染函数最末尾保证最上层可见。
 * @param ctx - 2D 绘图上下文。
 * @param state - 游戏状态（只读）。
 * @param opts - 交互与界面选项。
 */
export function renderShuffleboard(
  ctx: CanvasRenderingContext2D,
  state: ShuffleboardState,
  opts: RenderOptions,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawTable(ctx)
  drawAimGuide(ctx, state, opts)

  // 找出最靠右在桌圆盘，高亮金边标示领先方。
  let leadDisc: Disc | null = null
  for (const d of state.discs) {
    if (d.off || d.x > END_X || d.x < TABLE_LEFT) continue
    if (leadDisc === null || d.x > leadDisc.x) leadDisc = d
  }
  for (const d of state.discs) {
    drawDisc(ctx, d, d === leadDisc)
  }
  drawHitSpark(ctx, state)
  drawHud(ctx, state)
  drawBottomBar(ctx, state, opts)

  // 显式状态分支：playing（含回合/单场结算） / paused / win / over。
  if (state.over && state.win) {
    drawOverlay(
      ctx,
      VIEW_W,
      VIEW_H,
      '制霸长台',
      '连胜全部 5 名对手 · 累计得分 ' + state.points[0] + ' · 点击或按 R 重玩',
      THEME.good,
    )
  } else if (state.over) {
    const prof = aiProfileOf(state.level)
    drawOverlay(
      ctx,
      VIEW_W,
      VIEW_H,
      '挑战失利',
      '止步第 ' + state.level + ' 关（' + prof.name + '）· 点击或按 R 再战',
      THEME.bad,
    )
  } else if (opts.paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '游戏暂停', '按 P 继续对局 · 点击右上角说明可随时查阅', THEME.gold)
  } else if (state.phase === 'roundEnd') {
    const title = state.roundWinner === 'P' ? '红方胜出本回' : state.roundWinner === 'A' ? '蓝方胜出本回' : '本回合平局'
    const color = state.roundWinner === 'P' ? THEME.good : state.roundWinner === 'A' ? THEME.bad : THEME.gold
    const detail = '本回得分 红 ' + state.lastPoints.p + ' : ' + state.lastPoints.a + ' 蓝 · 局分 ' + state.scores[0] + ':' + state.scores[1]
    drawResultBanner(ctx, title, detail, color)
  } else if (state.phase === 'matchEnd') {
    const won = state.matchWinner === 'P'
    const title = won ? '赢得本场' : '输掉本场'
    const detail = won && state.level < MAX_LEVEL ? '即将迎战第 ' + (state.level + 1) + ' 关对手' : '正在结算全场成绩'
    drawResultBanner(ctx, title, detail, won ? THEME.good : THEME.bad)
  }

  drawHelpButton(ctx, opts.helpOpen)
  // 帮助面板永远画在渲染函数最末尾（任何阶段最上层）。
  if (opts.helpOpen) drawHelpPanel(ctx)
}
