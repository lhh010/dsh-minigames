/**
 * 登山缆车（gondola）纯 Canvas 渲染层：侧视索道。
 * 顶部 HUD（关卡、已送、命、右锚时间与得分）与右上角 60x24「说明」按钮；
 * 中景为山体剪影，山脚站位于左下、山顶站位于右上，索道为对角线，会让段
 * 画成双轨；缆车为悬在索道下方的小方箱并标乘客数；两站排队乘客画成带
 * 耐心条的小人；每站一盏由 canDispatch 决定的绿/红发车灯。底部状态栏
 * 左侧显示动态提示（限宽）、右侧右锚快捷键。渲染末尾按显式状态分支绘制
 * 遮罩（playing / paused / win / over），最后在最顶层绘制帮助面板
 * （15-16px，8 行）与「说明」按钮。本模块纯绘制，不修改游戏逻辑状态，
 * 不含反引号模板字符串。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  BAY0,
  BAY1,
  LEVEL_COUNT,
  STALL_SECONDS,
  VIEW_H,
  VIEW_W,
  canDispatch,
  quotaFor,
  waitingCabin,
  type GondolaState,
  type Station,
} from './engine.ts'

/** 逻辑矩形描述。 */
export interface Rect {
  /** 左上角 x。 */
  x: number
  /** 左上角 y。 */
  y: number
  /** 宽度。 */
  w: number
  /** 高度。 */
  h: number
}

/** 顶部 HUD 面板矩形（12..556 x 10..44）。 */
export const HUD_RECT: Rect = { x: 12, y: 10, w: 544, h: 34 }
/** 右上角 60x24 说明按钮矩形（568..628 x 10..34，与 HUD 间距 12px）。 */
export const HELP_RECT: Rect = { x: 568, y: 10, w: 60, h: 24 }
/** 底部状态栏矩形（12..628 x 366..392）。 */
export const STATUS_RECT: Rect = { x: 12, y: 366, w: 616, h: 26 }
/** 山脚站点击热区（16..240 x 280..360）。 */
export const BOTTOM_HIT: Rect = { x: 16, y: 280, w: 224, h: 80 }
/** 山顶站点击热区（440..640 x 50..124）。 */
export const TOP_HIT: Rect = { x: 440, y: 50, w: 200, h: 74 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，40..600 x 60..380）。 */
export const HELP_PANEL: Rect = { x: 40, y: 60, w: 560, h: 320 }

/** 索道山脚端点（停在山脚站台上方）。 */
const CABLE_BOTTOM = { x: 120, y: 296 }
/** 索道山顶端点（停在山顶站台上方）。 */
const CABLE_TOP = { x: 560, y: 84 }
/** 山脚站台（16..240 x 318..324）。 */
const BOTTOM_DECK: Rect = { x: 16, y: 318, w: 224, h: 6 }
/** 山顶站台（440..640 x 112..118）。 */
const TOP_DECK: Rect = { x: 440, y: 112, w: 200, h: 6 }
/** 同站停靠缆车的水平间距（保证相邻乘客数文本净距 >= 20px）。 */
const PARK_GAP = 34
/** 两个缆车乘客数文本允许并存的最小水平间距。 */
const LABEL_GAP = 22
/** 山脚站最多绘制的小人数。 */
const BOTTOM_FIGURES = 6
/** 山顶站最多绘制的小人数。 */
const TOP_FIGURES = 4
/** 小人水平间距。 */
const FIGURE_GAP = 12

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '登山缆车 · 规则与技巧',
  '1. 目标：按 A / D（或点击车站）把排队乘客送到对岸，送满配额进入下一关，共 5 关。',
  '2. 单轨：索道只有中段会让段是双轨，两车在段外对向相遇即相撞，双双停驶 5 秒。',
  '3. 绿灯：对向车离会让段还远，可放心发车；红灯发车多半会撞。',
  '4. 耐心：排队乘客等太久会愤怒离开并扣 1 命，3 命扣完即失败。',
  '5. 技巧：缆车满载 4 人，攒够人再发；相撞停驶时优先让对面车站的车先走。',
  '6. 第 5 关追加第 4 辆缆车，乘客到达更快、耐心更短。',
  '7. 按键：A 山脚发车 · D 山顶发车 · P 暂停 · R 重开 · H 说明。',
]

/**
 * 点是否落在矩形内部。
 * @param rect - 目标矩形。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否命中。
 */
function inside(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export function helpButtonHit(x: number, y: number): boolean {
  return inside(HELP_RECT, x, y)
}

/**
 * 命中测试：两站点击热区（互不重叠）。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 点中的车站，未命中返回 null。
 */
export function stationHit(x: number, y: number): Station | null {
  if (inside(BOTTOM_HIT, x, y)) return 'bottom'
  if (inside(TOP_HIT, x, y)) return 'top'
  return null
}

/**
 * 根据逻辑状态解析显式渲染阶段。
 * @param state - 对局状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: GondolaState): RenderPhase {
  if (state.paused && state.phase === 'playing') return 'paused'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'over') return 'over'
  return 'playing'
}

/** 将秒数格式化为等宽分秒文本（如 01:45）。 */
function formatTime(sec: number): string {
  const whole = Math.max(0, Math.ceil(sec))
  const m = Math.floor(whole / 60)
  const s = whole % 60
  const mm = m < 10 ? '0' + m : String(m)
  const ss = s < 10 ? '0' + s : String(s)
  return mm + ':' + ss
}

/** 索道比例位置转画布坐标。 */
function cablePoint(pos: number): { x: number, y: number } {
  return {
    x: CABLE_BOTTOM.x + (CABLE_TOP.x - CABLE_BOTTOM.x) * pos,
    y: CABLE_BOTTOM.y + (CABLE_TOP.y - CABLE_BOTTOM.y) * pos,
  }
}

/** 某站排队人数。 */
function queueLength(state: GondolaState, station: Station): number {
  return station === 'bottom' ? state.bottomQ.length : state.topQ.length
}

/** 是否为相撞提示文案。 */
function isCollisionNotice(state: GondolaState): boolean {
  return state.noticeTimer > 0 && state.notice.slice(0, 2) === '相撞'
}

/** 绘制通用圆角底板。 */
function drawCard(ctx: CanvasRenderingContext2D, rect: Rect, r = 10): void {
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, r)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 顶部 HUD：左三项 + 右锚时间与得分（同水平带净距均 >= 20px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 32
  hudPair(ctx, 20, y, '关卡', state.level + 1 + '/' + LEVEL_COUNT, 'left', THEME.text)
  hudPair(ctx, 110, y, '已送', state.delivered + '/' + quotaFor(state.level), 'left', accent(5))
  hudPair(ctx, 240, y, '命', String(state.lives), 'left', state.lives <= 1 ? THEME.bad : THEME.good)
  hudPair(ctx, 440, y, '时间', formatTime(state.time), 'right', THEME.text)
  hudPair(ctx, 548, y, '得分', String(state.score), 'right', THEME.gold)
}

/** 山体剪影、山顶雪帽与地面。 */
function drawMountain(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#1f1f31'
  ctx.beginPath()
  ctx.moveTo(0, 358)
  ctx.lineTo(0, 326)
  ctx.lineTo(70, 300)
  ctx.lineTo(160, 326)
  ctx.lineTo(240, 250)
  ctx.lineTo(320, 262)
  ctx.lineTo(380, 210)
  ctx.lineTo(430, 170)
  ctx.lineTo(500, 112)
  ctx.lineTo(545, 60)
  ctx.lineTo(590, 100)
  ctx.lineTo(640, 112)
  ctx.lineTo(640, 358)
  ctx.closePath()
  ctx.fill()
  // 雪帽。
  ctx.fillStyle = 'rgba(226,226,238,0.35)'
  ctx.beginPath()
  ctx.moveTo(545, 60)
  ctx.lineTo(568, 80)
  ctx.lineTo(556, 86)
  ctx.lineTo(540, 78)
  ctx.lineTo(524, 82)
  ctx.closePath()
  ctx.fill()
  // 地面。
  ctx.fillStyle = '#171726'
  ctx.fillRect(0, 352, VIEW_W, 8)
}

/** 索道：全程单线，会让段 [BAY0, BAY1] 叠一条平行线成双轨，并立两根塔架。 */
function drawCable(ctx: CanvasRenderingContext2D): void {
  const a = cablePoint(BAY0)
  const b = cablePoint(BAY1)
  ctx.strokeStyle = '#8f8fa8'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(CABLE_BOTTOM.x, CABLE_BOTTOM.y)
  ctx.lineTo(CABLE_TOP.x, CABLE_TOP.y)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(a.x + 3, a.y + 6)
  ctx.lineTo(b.x + 3, b.y + 6)
  ctx.stroke()
  ctx.lineWidth = 1
  // 会让段两端的塔架。
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 3
  for (const p of [a, b]) {
    ctx.beginPath()
    ctx.moveTo(p.x + 1, p.y - 10)
    ctx.lineTo(p.x + 1, p.y + 24)
    ctx.stroke()
  }
  ctx.lineWidth = 1
}

/** 两站台。 */
function drawDecks(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = THEME.panel
  ctx.fillRect(BOTTOM_DECK.x, BOTTOM_DECK.y, BOTTOM_DECK.w, BOTTOM_DECK.h)
  ctx.fillRect(TOP_DECK.x, TOP_DECK.y, TOP_DECK.w, TOP_DECK.h)
  ctx.fillStyle = THEME.panelEdge
  ctx.fillRect(BOTTOM_DECK.x, BOTTOM_DECK.y + BOTTOM_DECK.h - 1, BOTTOM_DECK.w, 1)
  ctx.fillRect(TOP_DECK.x, TOP_DECK.y + TOP_DECK.h - 1, TOP_DECK.w, 1)
}

/** 一名排队乘客：小人 + 头顶耐心条（剩余耐心比例决定颜色）。 */
function drawFigure(
  ctx: CanvasRenderingContext2D,
  x: number,
  feetY: number,
  waited: number,
  patience: number,
  color: string,
): void {
  const left = Math.max(0, 1 - waited / patience)
  ctx.fillStyle = left > 0.5 ? THEME.good : left > 0.25 ? THEME.gold : THEME.bad
  ctx.fillRect(x, feetY - 22, 8, 2)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x + 4, feetY - 15, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(x + 1, feetY - 11, 6, 11)
}

/** 两站队列：均从站台外端向右排，超出上限的人数并入站名。 */
function drawQueues(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  for (let i = 0; i < Math.min(BOTTOM_FIGURES, state.bottomQ.length); i += 1) {
    const p = state.bottomQ[i]!
    drawFigure(ctx, 24 + i * FIGURE_GAP, BOTTOM_DECK.y, p.waited, p.patience, accent(2))
  }
  for (let i = 0; i < Math.min(TOP_FIGURES, state.topQ.length); i += 1) {
    const p = state.topQ[i]!
    drawFigure(ctx, 580 + i * FIGURE_GAP, TOP_DECK.y, p.waited, p.patience, accent(5))
  }
}

/** 缆车：吊臂 + 悬在索道下方的小方箱 + 乘客数；同站停靠的车按 PARK_GAP 错开。 */
function drawCabins(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  const xs: number[] = state.cabins.map((c) => cablePoint(c.pos).x)
  const parkedCount: Record<Station, number> = { bottom: 0, top: 0 }
  for (let i = 0; i < state.cabins.length; i += 1) {
    const c = state.cabins[i]!
    const p = cablePoint(c.pos)
    const y = p.y
    let x = p.x
    if (c.waiting !== null) {
      const side = c.waiting === 'bottom' ? 1 : -1
      x += side * PARK_GAP * parkedCount[c.waiting]
      parkedCount[c.waiting] += 1
    }
    const stalled = c.stall > 0
    const blink = stalled && Math.floor(c.stall * 6) % 2 === 0
    const body = stalled
      ? (blink ? THEME.bad : '#7a3a48')
      : c.waiting === 'top' || c.dir === -1 ? accent(5) : accent(0)
    // 吊臂。
    ctx.strokeStyle = '#8f8fa8'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x, y + 8)
    ctx.stroke()
    ctx.lineWidth = 1
    // 车厢。
    roundRectPath(ctx, x - 11, y + 8, 22, 15, 4)
    ctx.fillStyle = body
    ctx.fill()
    ctx.strokeStyle = stalled ? THEME.bad : THEME.text
    ctx.globalAlpha = 0.5
    ctx.stroke()
    ctx.globalAlpha = 1
    // 乘客数：邻近有车的帧不画，避免同带文本净距不足。
    let near = false
    for (let j = 0; j < xs.length; j += 1) {
      if (j !== i && Math.abs(xs[j]! - x) < LABEL_GAP) near = true
    }
    if (near) continue
    ctx.font = '600 10px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#15151b'
    ctx.fillText(String(c.passengers.length), x, y + 19)
  }
}

/** 发车灯（canDispatch 决定绿/红）与「站名 · 按键 · 排队人数」。 */
function drawLights(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  ctx.font = '600 13px system-ui, sans-serif'
  const drawLight = (cx: number, cy: number, station: Station, name: string, key: string): void => {
    const green = canDispatch(state, station)
    const idle = waitingCabin(state, station) === null || queueLength(state, station) === 0
    ctx.globalAlpha = idle ? 0.45 : 1
    ctx.fillStyle = green ? THEME.good : THEME.bad
    ctx.beginPath()
    ctx.arc(cx, cy, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = THEME.panelEdge
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.lineWidth = 1
    ctx.fillStyle = THEME.text
    ctx.textAlign = station === 'bottom' ? 'right' : 'left'
    const tx = station === 'bottom' ? cx - 14 : cx + 14
    ctx.fillText(name + '站 · ' + key + ' · 排队 ' + queueLength(state, station), tx, cy + 5)
  }
  drawLight(226, 280, 'bottom', '山脚', 'A')
  drawLight(456, 72, 'top', '山顶', 'D')
}

/** 关卡横幅（上方居中）与相撞提示横幅（其下，红色）。 */
function drawBanners(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  ctx.textAlign = 'center'
  if (state.bannerTimer > 0) {
    ctx.font = 'bold 24px system-ui, sans-serif'
    ctx.fillStyle = THEME.gold
    ctx.globalAlpha = Math.min(1, state.bannerTimer)
    ctx.fillText(state.banner, VIEW_W / 2, 84)
    ctx.globalAlpha = 1
  }
  if (isCollisionNotice(state)) {
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.fillStyle = THEME.bad
    ctx.globalAlpha = Math.min(1, state.noticeTimer)
    ctx.fillText(state.notice, VIEW_W / 2, 112)
    ctx.globalAlpha = 1
  }
}

/** 相撞瞬间：场景区红色闪烁（停驶刚开始的 0.3 秒内）。 */
function drawCollisionFlash(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  const fresh = state.cabins.some((c) => c.stall > STALL_SECONDS - 0.3)
  if (!fresh) return
  ctx.fillStyle = 'rgba(247,118,142,0.22)'
  ctx.fillRect(0, 48, VIEW_W, 314)
}

/** 底部状态栏：左动态提示（限宽防碰）+ 右锚快捷键（净距 >= 20px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 18
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = isCollisionNotice(state) ? THEME.bad : THEME.text
  const text = state.noticeTimer > 0 ? state.notice : '绿灯发车安全，红灯发车会在单轨段相撞'
  ctx.fillText(text, STATUS_RECT.x + 12, y, 370)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('A 山脚 · D 山顶 · P 暂停 · R 重开', STATUS_RECT.x + STATUS_RECT.w - 12, y)
}

/** 帮助覆盖面板（15-16px 大字，共 8 行；仅在 helpOpen 时绘于最顶层）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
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
  ctx.fillStyle = THEME.text
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 42 + i * 36, HELP_PANEL.w - 48)
  }
}

/** 右上角 60x24 说明按钮（永远绘于整帧最后，保证任何阶段可点）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = helpOpen ? accent(0) : THEME.panel
  ctx.fill()
  ctx.strokeStyle = helpOpen ? THEME.text : THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = helpOpen ? '#15151b' : THEME.text
  ctx.fillText(helpOpen ? '收起' : '说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + HELP_RECT.h / 2)
  ctx.textBaseline = 'alphabetic'
}

/**
 * 渲染登山缆车完整一帧。
 * 绘制顺序：背景 → HUD → 山体 → 索道 → 站台 → 队列 → 缆车 → 发车灯 →
 * 横幅 → 相撞闪烁 → 状态栏 → 按显式阶段分支（playing / paused / win /
 * over）绘制遮罩 → 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
 */
export function renderGondola(ctx: CanvasRenderingContext2D, state: GondolaState): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawMountain(ctx)
  drawCable(ctx)
  drawDecks(ctx)
  drawQueues(ctx, state)
  drawCabins(ctx, state)
  drawLights(ctx, state)
  drawBanners(ctx, state)
  drawCollisionFlash(ctx, state)
  drawStatusBar(ctx, state)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase = resolveRenderPhase(state)
  if (phase === 'playing') {
    // 运营进行中：无遮罩，完整显示索道与两站。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续运营 · R 重开')
  } else if (phase === 'win') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '全线通车',
      '五关乘客全部送达 · 总分 ' + state.score + ' · 点击或按 R 再来一轮',
      THEME.gold,
    )
  } else if (phase === 'over') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '运营失败',
      '第 ' + (state.level + 1) + ' 关 · 三名乘客愤怒离开 · 总分 ' + state.score + ' · 点击或按 R 重来',
      THEME.bad,
    )
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (state.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, state.helpOpen)
}
