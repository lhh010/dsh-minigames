/**
 * 河狸筑坝（beaver）纯 Canvas 渲染层：溪流纵剖面。
 * 顶部 HUD（关卡、木头、水位、右锚时间与得分）与右上角 60x24「说明」按钮；
 * 场景区自左至右为上游斜坡（来水注入）、塘区（金色目标线）、坝段（可堆木头，
 * 中间为灰色固定溢洪道）与尾水；水面按列绘制，木头画成堆叠圆角矩形；
 * 场景下方为保持进度条，底部状态栏左动态提示（限宽）、右锚快捷键。渲染
 * 末尾按显式阶段分支绘制遮罩（playing / paused / win / over），最后在最顶层
 * 绘制帮助面板（15-16px，8 行）与「说明」按钮。本模块纯绘制，不修改逻辑
 * 状态，不含反引号模板字符串。
 */
import { THEME, accent, drawBackground, drawOverlay, hudPair, roundRectPath } from '../theme.ts'
import {
  BANK, COLS, COL_W, DAM, LOG_H, POND, RAIN_WARN, SCALE, SCENE_BOTTOM, SCENE_H, SCENE_X, SCENE_Y, SILL,
  SPILL_COL, VIEW_H, VIEW_W, pondLevel, type BeaverState, type Phase,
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
/** 场景区矩形（20..620 x 56..340）。 */
export const SCENE_RECT: Rect = { x: SCENE_X, y: SCENE_Y, w: COL_W * 40, h: SCENE_H }
/** 保持进度条矩形（20..620 x 348..360，场景下方 8px）。 */
export const HOLD_RECT: Rect = { x: 20, y: 348, w: 600, h: 12 }
/** 底部状态栏矩形（12..628 x 366..392）。 */
export const STATUS_RECT: Rect = { x: 12, y: 366, w: 616, h: 26 }
/** 坝段点击热区：坝段两侧各放宽一列（5..465 x 56..340），其余列点击无效。 */
export const DAM_HIT: Rect = { x: SCENE_X + (DAM[0] - 1) * COL_W, y: SCENE_Y, w: (DAM[1] - DAM[0] + 3) * COL_W, h: SCENE_H }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，40..600 x 60..380）。 */
export const HELP_PANEL: Rect = { x: 40, y: 60, w: 560, h: 320 }

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over'

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '河狸筑坝 · 规则与技巧',
  '1. 目标：把塘区水蓄到坝顶（金色目标线）并保持指定秒数，共 5 关，都要在时限内完成。',
  '2. 来水从左侧注入：点击坝段放一根木头（坝段两侧一列内都算），上游还会定时漂来木头。',
  '3. 溢洪道：坝段中间的灰色石堰是固定缺口，水从它顶上流走；塘水位最高就到堰顶。',
  '4. 坝段每一列都要堆到堰顶(红框「漏」= 水从这列漏走)；比最低坝列高却仍被水漫过的列会被冲走顶木并扣 3 秒。',
  '5. 木头有限：提前把坝堆高，别等水漫过来才加高；水位达标后进度条蓄满即过关。',
  '6. 第 5 关有暴雨预警：来水骤增、水位突涨，坝顶要留足余量。',
  '7. 按键：点击坝段放木头 · P 暂停 · R 重开 · H 说明。',
]

/** 水体颜色。 */
const WATER = 'rgba(122,162,247,0.55)'
/** 水面高光线颜色。 */
const WATER_TOP = 'rgba(125,207,255,0.9)'
/** 泥土颜色。 */
const EARTH = '#3a3250'
/** 木头颜色（深浅交替）。 */
const LOG_A = '#b07a3c'
const LOG_B = '#9a6a32'
/** 石堰颜色。 */
const STONE = '#6b7280'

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
 * 命中测试：坝段放木头热区，返回映射到的坝列（热区两侧一列钳到边列）。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 目标坝列；不在热区返回 null。
 */
export function damColumnAt(x: number, y: number): number | null {
  if (!inside(DAM_HIT, x, y)) return null
  const col = Math.floor((x - SCENE_X) / COL_W)
  return Math.min(DAM[1], Math.max(DAM[0], col))
}

/**
 * 根据逻辑状态解析显式渲染阶段。
 * @param state - 对局状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: BeaverState): RenderPhase {
  if (state.paused && state.phase === 'playing') return 'paused'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'over') return 'over'
  return 'playing'
}

/** 高程转画布 y。 */
function yOf(e: number): number {
  return SCENE_BOTTOM - e * SCALE
}

/** 列左边界 x。 */
function xOf(col: number): number {
  return SCENE_X + col * COL_W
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
function drawHud(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 32
  hudPair(ctx, 20, y, '关卡', state.level + 1 + '/5', 'left', THEME.text)
  hudPair(ctx, 110, y, '木头', String(state.logs), 'left', accent(2))
  const level = Math.floor(pondLevel(state))
  hudPair(ctx, 200, y, '水位', level + '/' + state.targetLine, 'left', level >= state.targetLine ? THEME.good : accent(5))
  hudPair(ctx, 440, y, '时间', formatTime(state.limit - state.time), 'right', state.limit - state.time <= 15 ? THEME.bad : THEME.text)
  hudPair(ctx, 548, y, '得分', String(Math.floor(state.score)), 'right', THEME.gold)
}

/** 场景底板、岸顶线、地面剖面与溢洪道石堰。 */
function drawTerrain(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  roundRectPath(ctx, SCENE_RECT.x, SCENE_RECT.y, SCENE_RECT.w, SCENE_RECT.h, 10)
  ctx.fillStyle = '#15151f'
  ctx.fill()
  // 岸顶虚线（水面超过它即漫岸）。
  ctx.strokeStyle = 'rgba(226,226,238,0.25)'
  ctx.setLineDash([4, 6])
  ctx.beginPath()
  ctx.moveTo(SCENE_RECT.x + 4, yOf(BANK))
  ctx.lineTo(SCENE_RECT.x + SCENE_RECT.w - 4, yOf(BANK))
  ctx.stroke()
  ctx.setLineDash([])
  ctx.font = '500 11px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('岸顶', SCENE_RECT.x + SCENE_RECT.w - 8, yOf(BANK) - 4)
  // 地面剖面（不含木头）。
  ctx.fillStyle = EARTH
  ctx.beginPath()
  ctx.moveTo(SCENE_RECT.x, SCENE_RECT.y + SCENE_RECT.h)
  for (let i = 0; i < 40; i += 1) {
    const gy = yOf(state.cols[i]!.base)
    ctx.lineTo(xOf(i), gy)
    ctx.lineTo(xOf(i) + COL_W, gy)
  }
  ctx.lineTo(SCENE_RECT.x + SCENE_RECT.w, SCENE_RECT.y + SCENE_RECT.h)
  ctx.closePath()
  ctx.fill()
  // 溢洪道石堰：从坝基砌到堰顶。
  const crest = state.cols[SPILL_COL]!.ground
  const sx = xOf(SPILL_COL)
  ctx.fillStyle = STONE
  ctx.fillRect(sx + 1, yOf(crest), COL_W - 2, yOf(SILL) - yOf(crest))
  ctx.fillStyle = '#9ca3af'
  ctx.fillRect(sx + 1, yOf(crest), COL_W - 2, 3)
  ctx.font = '500 11px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('溢洪道', sx + COL_W / 2, yOf(crest) - 6)
}

/** 逐列水面与水面高光。 */
function drawWater(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  for (let i = 0; i < 40; i += 1) {
    const c = state.cols[i]!
    if (c.water <= 0.05) continue
    const top = yOf(c.ground + c.water)
    ctx.fillStyle = WATER
    ctx.fillRect(xOf(i), top, COL_W + 0.5, c.water * SCALE)
    ctx.fillStyle = WATER_TOP
    ctx.fillRect(xOf(i), top, COL_W + 0.5, 1.5)
  }
}

/** 坝段木头：逐列堆叠圆角矩形，深浅交替。 */
function drawLogs(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  for (let i = DAM[0]; i <= DAM[1]; i += 1) {
    const c = state.cols[i]!
    for (let k = 0; k < c.logs; k += 1) {
      const top = yOf(SILL + (k + 1) * LOG_H)
      const h = LOG_H * SCALE - 2
      roundRectPath(ctx, xOf(i) + 1 + (k % 2), top, COL_W - 3, h, 4)
      ctx.fillStyle = k % 2 === 0 ? LOG_A : LOG_B
      ctx.fill()
      ctx.strokeStyle = '#5c3a18'
      ctx.stroke()
    }
  }
}

/**
 * 漏点提示:坝段里还没堆到堰顶的列是过水口(水从这里漏走),画成红色半透明
 * 虚框 + 向下箭头 + 「漏」字;塘水面已高于该列顶时加亮,让玩家一眼看出
 * 「坝段每一列都要堆到堰顶」——否则两根高柱之间照样漏光。
 */
function drawLeakGaps(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  const pondSurface = pondLevel(state)
  for (let i = DAM[0]; i <= DAM[1]; i += 1) {
    if (i === SPILL_COL) continue
    const c = state.cols[i]!
    if (c.ground >= state.crest) continue
    const top = yOf(c.ground)
    const bottom = yOf(state.crest)
    const x = xOf(i)
    // y 轴向下为正,地面越高 y 越小:漏口高度 = 顶 y - 堰顶 y。
    const h = top - bottom
    if (h < 4) continue
    const leaking = pondSurface > c.ground
    ctx.fillStyle = leaking ? 'rgba(248,113,113,0.28)' : 'rgba(248,113,113,0.10)'
    ctx.fillRect(x + 1.5, top, COL_W - 3, h)
    ctx.strokeStyle = leaking ? 'rgba(248,113,113,0.95)' : 'rgba(248,113,113,0.55)'
    ctx.lineWidth = 1.5
    ctx.setLineDash([4, 3])
    ctx.strokeRect(x + 1.5, top, COL_W - 3, h)
    ctx.setLineDash([])
    if (h >= 22) {
      ctx.font = '600 11px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = leaking ? '#fca5a5' : 'rgba(252,165,165,0.6)'
      ctx.fillText('漏', x + COL_W / 2, top + 13)
      ctx.beginPath()
      ctx.moveTo(x + COL_W / 2 - 4, top + 18)
      ctx.lineTo(x + COL_W / 2 + 4, top + 18)
      ctx.lineTo(x + COL_W / 2, top + 24)
      ctx.closePath()
      ctx.fill()
    }
  }
}

/** 塘区标注、金色目标线与来水箭头。 */
function drawMarkers(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  const px0 = xOf(POND[0])
  const px1 = xOf(POND[1] + 1)
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = accent(5)
  ctx.fillText('塘区', (px0 + px1) / 2, SCENE_RECT.y + 14)
  ctx.fillStyle = accent(3)
  ctx.fillText('坝段', (xOf(DAM[0]) + xOf(DAM[1] + 1)) / 2, SCENE_RECT.y + 14)
  ctx.textAlign = 'left'
  ctx.fillStyle = accent(0)
  ctx.fillText('来水 →', SCENE_RECT.x + 8, SCENE_RECT.y + 14)
  // 目标线（虚线金色）横贯塘区。
  const ty = yOf(state.targetLine)
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 2
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.moveTo(px0, ty)
  ctx.lineTo(px1, ty)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.gold
  ctx.fillText('目标 ' + state.targetLine, px1 - 4, ty - 4)
}

/** 河狸：站在塘区左缘，库存有木头时头顶顶一根。 */
function drawBeaver(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  const col = POND[0]
  const x = xOf(col) + COL_W / 2
  const gy = yOf(state.cols[col]!.ground)
  ctx.fillStyle = '#8b5e34'
  ctx.beginPath()
  ctx.ellipse(x, gy - 8, 11, 8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x + 9, gy - 14, 5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#5c3a18'
  ctx.beginPath()
  ctx.ellipse(x - 12, gy - 4, 6, 3, 0.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#15151b'
  ctx.beginPath()
  ctx.arc(x + 11, gy - 15, 1.2, 0, Math.PI * 2)
  ctx.fill()
  if (state.logs > 0) {
    roundRectPath(ctx, x - 10, gy - 24, 20, 5, 2)
    ctx.fillStyle = LOG_A
    ctx.fill()
  }
}

/**
 * 漂流木头:浮在当前所在列的水面上(无水时贴地面),从画面左侧沿上游河床漂入塘区。
 * 木头中心 x 对应的列按 SCENE_X / COL_W 反推;木头长 22px 约跨 1.5 列,
 * 上游河床平缓、相邻列高差很小,取中心列即可。
 */
function drawDriftLog(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  if (!state.log.active) return
  const col = Math.max(0, Math.min(COLS - 1, Math.floor((state.log.x + 11 - SCENE_X) / COL_W)))
  const c = state.cols[col]!
  const surface = c.ground + Math.max(0, c.water)
  // 木头底边贴水面(略沉入 4px 表现浮力),无水时贴地面。
  const y = yOf(surface) - 4
  roundRectPath(ctx, state.log.x, y, 22, 7, 3)
  ctx.fillStyle = LOG_A
  ctx.fill()
  ctx.strokeStyle = '#5c3a18'
  ctx.stroke()
}

/** 降雨：雨丝由 state.time 驱动；预警期显示横幅。 */
function drawRain(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  if (state.rain.left > 0) {
    ctx.strokeStyle = 'rgba(125,207,255,0.45)'
    ctx.lineWidth = 1
    const t = Math.floor(state.time * 30)
    for (let k = 0; k < 36; k += 1) {
      const x = SCENE_RECT.x + 6 + ((k * 97 + t * 7) % (SCENE_RECT.w - 12))
      const y = SCENE_RECT.y + 4 + ((k * 53 + t * 11) % (SCENE_RECT.h - 20))
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x - 3, y + 10)
      ctx.stroke()
    }
    return
  }
  if (state.rain.timer >= 0 && state.rain.timer < RAIN_WARN) {
    ctx.fillStyle = 'rgba(13,13,20,0.7)'
    ctx.fillRect(SCENE_RECT.x + SCENE_RECT.w / 2 - 70, SCENE_RECT.y + 36, 140, 26)
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.gold
    ctx.fillText('降雨预警！', SCENE_RECT.x + SCENE_RECT.w / 2, SCENE_RECT.y + 55)
  }
}

/** 保持进度条（达标累积 / 所需秒数）。 */
function drawHoldBar(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  roundRectPath(ctx, HOLD_RECT.x, HOLD_RECT.y, HOLD_RECT.w, HOLD_RECT.h, 6)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  const ratio = Math.min(1, state.hold / state.holdTime)
  if (ratio > 0) {
    roundRectPath(ctx, HOLD_RECT.x + 2, HOLD_RECT.y + 2, Math.max(4, (HOLD_RECT.w - 4) * ratio), HOLD_RECT.h - 4, 4)
    ctx.fillStyle = ratio >= 1 ? THEME.gold : THEME.good
    ctx.fill()
  }
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = THEME.text
  ctx.fillText('保持 ' + state.hold.toFixed(1) + ' / ' + state.holdTime.toFixed(0) + ' 秒', HOLD_RECT.x + HOLD_RECT.w / 2, HOLD_RECT.y + HOLD_RECT.h / 2 + 0.5)
  ctx.textBaseline = 'alphabetic'
}

/** 底部状态栏：左动态提示（限宽防碰）+ 右锚快捷键（净距 >= 20px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 18
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.noticeTimer > 0 && state.notice.includes('漫') ? THEME.bad : THEME.text
  const text = state.noticeTimer > 0 ? state.notice : '点击坝段放木头，把每列堆到比溢洪道高一根木头'
  ctx.fillText(text, STATUS_RECT.x + 12, y, 370)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点击放木头 · P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 12, y)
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
 * 渲染河狸筑坝完整一帧。
 * 绘制顺序：背景 → HUD → 地形 → 水面 → 木头 → 标注 → 河狸 → 漂流木头 →
 * 降雨 → 保持条 → 状态栏 → 按显式阶段分支（playing / paused / win / over）
 * 绘制遮罩 → 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
 */
export function renderBeaver(ctx: CanvasRenderingContext2D, state: BeaverState): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawTerrain(ctx, state)
  drawWater(ctx, state)
  drawLogs(ctx, state)
  drawLeakGaps(ctx, state)
  drawMarkers(ctx, state)
  drawBeaver(ctx, state)
  drawDriftLog(ctx, state)
  drawRain(ctx, state)
  drawHoldBar(ctx, state)
  drawStatusBar(ctx, state)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase: RenderPhase = resolveRenderPhase(state)
  if (phase === 'playing') {
    // 蓄水进行中：无遮罩，完整显示剖面与坝段。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续蓄水 · R 重开')
  } else if (phase === 'win') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '大坝筑成',
      '五关池塘全部蓄满 · 总分 ' + Math.floor(state.score) + ' · 点击或按 R 再来一轮',
      THEME.gold,
    )
  } else {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '蓄水失败',
      '第 ' + (state.level + 1) + ' 关超时 · 总分 ' + Math.floor(state.score) + ' · 点击或按 R 重来',
      THEME.bad,
    )
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (state.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, state.helpOpen)
}
