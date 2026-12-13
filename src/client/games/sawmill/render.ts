/**
 * 木匠下锯 Sawmill 渲染层：木工坊台面风——左上方 240×120 标准木板画布
 * （左到右木纹纹理、已切木料暖木色块、可用余料浅框、废料暗斜纹、直通
 * 锯缝细线、悬停落点与预测切线预览），左下方木板页签与操作按钮栏，右栏
 * 订单清单，底部状态带与 60×24 说明按钮。渲染末尾按显式状态分支绘制遮罩
 * （playing/order_won/win/over/paused）、锯末粒子，最后在最上层绘制帮助
 * 面板（15-16px，8 行）与说明按钮。全部布局矩形两两不相交，同水平带文字
 * 净距 ≥ 20px，动态数值右锚或定宽框内居中。
 */
import {
  BOARD_H,
  BOARD_W,
  LEVEL_COUNT,
  isOffcutUsable,
  splitOffcut,
  containingOffcut,
  utilization,
  type Board,
  type CutAxis,
  type SawmillState,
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

/** 逻辑画布宽（px）。 */
export const VIEW_W = 840
/** 逻辑画布高（px）。 */
export const VIEW_H = 560
/** 木板网格到逻辑像素的缩放比（240×2.1 = 504，120×2.1 = 252）。 */
export const BOARD_SCALE = 2.1

/** 逻辑坐标矩形。 */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** 显式渲染分支状态（与逻辑阶段及暂停/帮助解耦）。 */
export type RenderBranch = 'playing' | 'order_won' | 'win' | 'over' | 'paused'

/** 渲染一帧所需的只读视图数据。 */
export interface SawmillView {
  /** 纯逻辑对局状态。 */
  state: SawmillState
  /** 是否处于暂停态。 */
  paused: boolean
  /** 是否展开说明面板。 */
  helpOpen: boolean
  /** 鼠标在当前木板上的悬停坐标（木板单位），不在木板内为 null。 */
  hoverBoard: { x: number; y: number } | null
  /** 悬停位置经吸附后的合法落点（木板单位），非法为 null。 */
  hoverSnap: { x: number; y: number } | null
}

/** 工作台面板（含 240×120 木板与图例）。 */
export const BENCH_PANEL: Rect = { x: 16, y: 46, w: 564, h: 356 }
/** 木板视口矩形（精确 2:1，对应 240×120 网格）。 */
export const BOARD_RECT: Rect = { x: 46, y: 92, w: BOARD_W * BOARD_SCALE, h: BOARD_H * BOARD_SCALE }
/** 底部工具栏面板（木板页签 + 切向/横纹测试/撤销/重开）。 */
export const TOOLBAR_PANEL: Rect = { x: 16, y: 414, w: 564, h: 86 }
/** 右侧订单清单面板。 */
export const ORDER_PANEL: Rect = { x: 594, y: 46, w: 230, h: 454 }
/** 底部状态栏矩形（与右下角说明按钮保持 14px 净距）。 */
export const STATUS_BAR: Rect = { x: 16, y: 520, w: 734, h: 24 }
/** 说明按钮矩形（严格 60×24，右下角）。 */
export const HELP_BTN: Rect = { x: 764, y: 520, w: 60, h: 24 }
/** 帮助面板矩形（最上层浮层，不遮挡右下角收起按钮）。 */
export const HELP_PANEL: Rect = { x: 110, y: 120, w: 620, h: 280 }

/** 木板切换页签（最多 3 块板，水平间距 8px）。 */
export const BOARD_TABS: readonly Rect[] = [
  { x: 28, y: 424, w: 92, h: 28 },
  { x: 128, y: 424, w: 92, h: 28 },
  { x: 228, y: 424, w: 92, h: 28 },
]
/** 开新木板按钮。 */
export const NEW_BOARD_BTN: Rect = { x: 454, y: 424, w: 114, h: 28 }
/** 切换通切方向按钮。 */
export const CUT_MODE_BTN: Rect = { x: 28, y: 462, w: 168, h: 28 }
/** 试转横纹按钮（演示横纹被拒规则）。 */
export const ROTATE_BTN: Rect = { x: 210, y: 462, w: 112, h: 28 }
/** 撤销按钮。 */
export const UNDO_BTN: Rect = { x: 336, y: 462, w: 108, h: 28 }
/** 重开本单按钮。 */
export const RESET_BTN: Rect = { x: 458, y: 462, w: 110, h: 28 }

/** 订单列表首行 y 与行距（13 件共占 398px，落在 82..480 内）。 */
const ORDER_LIST_TOP = 82
const ORDER_ROW_H = 26
const ORDER_ROW_STEP = 31
const ORDER_ROW_X = 606
const ORDER_ROW_W = 206

/** 帮助面板文案（共 8 行，标题 16px，正文 15px）。 */
const HELP_LINES: readonly string[] = [
  '木匠下锯 · 玩法说明',
  '1. 先在右侧清单选木料，再点击木板上的可用余料落位下锯。',
  '2. 顺纹规则：木纹自左向右，木料长边必须水平，横纹禁止。',
  '3. 锯路损耗：每条切缝消耗 1 单位锯路，相邻料块不能紧贴。',
  '4. 铡切余料：每次下锯沿直通切线分板，够大的余料才能复用。',
  '5. 预算与计分：共 5 张递进订单，超木板预算失败，按利用率计分。',
  '6. 快捷键：点击或上下键选料 · N 加新板 · C 切向 · Z 撤销 · R 重开。',
  '7. 按 P 暂停，按 H 或点击右下角「收起」关闭说明。',
]

/** 判断点是否落在矩形内。 */
export function hitRect(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

/**
 * 将逻辑画布坐标换算为木板网格坐标（超出木板区域返回 null）。
 * @param x - 逻辑画布 x。
 * @param y - 逻辑画布 y。
 * @returns 木板单位坐标，或 null。
 */
export function boardPointFromLogical(x: number, y: number): { x: number; y: number } | null {
  if (!hitRect(BOARD_RECT, x, y)) return null
  return {
    x: (x - BOARD_RECT.x) / BOARD_SCALE,
    y: (y - BOARD_RECT.y) / BOARD_SCALE,
  }
}

/**
 * 命中右侧订单列表项。
 * @param count - 订单木料总数。
 * @param x - 逻辑画布 x。
 * @param y - 逻辑画布 y。
 * @returns 命中的订单下标，未命中返回 -1。
 */
export function orderItemAt(count: number, x: number, y: number): number {
  if (x < ORDER_ROW_X || x > ORDER_ROW_X + ORDER_ROW_W) return -1
  for (let i = 0; i < count; i += 1) {
    const ry = ORDER_LIST_TOP + i * ORDER_ROW_STEP
    if (y >= ry && y <= ry + ORDER_ROW_H) return i
  }
  return -1
}

/**
 * 命中底部木板页签。
 * @param boardCount - 当前已启用木板数。
 * @param x - 逻辑画布 x。
 * @param y - 逻辑画布 y。
 * @returns 命中的木板下标，未命中返回 -1。
 */
export function boardTabAt(boardCount: number, x: number, y: number): number {
  const n = Math.min(boardCount, BOARD_TABS.length)
  for (let i = 0; i < n; i += 1) {
    if (hitRect(BOARD_TABS[i]!, x, y)) return i
  }
  return -1
}

/** 切向模式对应的中文短标签。 */
function cutModeLabel(mode: CutAxis): string {
  if (mode === 'horizontal') return '切向：顺纹优先'
  if (mode === 'vertical') return '切向：横截优先'
  return '切向：自动最大余料'
}

/** 计算当前帧的显式渲染分支。 */
export function resolveRenderBranch(view: SawmillView): RenderBranch {
  if (view.paused) return 'paused'
  if (view.state.phase === 'win') return 'win'
  if (view.state.phase === 'over' || view.state.over) return 'over'
  if (view.state.phase === 'order_won') return 'order_won'
  return 'playing'
}

/** 绘制通用圆角面板底框。 */
function drawPanel(ctx: CanvasRenderingContext2D, rect: Rect): void {
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 12)
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 绘制顶部 HUD（左订单、中标题、右木板预算与利用率均为右锚）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: SawmillState): void {
  const orderText = (state.level + 1) + '/' + LEVEL_COUNT
  const boardText = state.boards.length + '/' + state.maxBoards
  const util = utilization(state)
  const utilText = util.toFixed(1) + '%'
  hudPair(ctx, 16, 26, '订单', orderText, 'left', THEME.text)
  ctx.textAlign = 'center'
  ctx.font = 'bold 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('木匠下锯', 290, 26)
  const boardColor = state.boards.length >= state.maxBoards ? THEME.gold : THEME.text
  hudPair(ctx, 580, 26, '木板', boardText, 'right', boardColor)
  const utilColor = util >= 55 ? THEME.good : THEME.gold
  hudPair(ctx, VIEW_W - 16, 26, '利用率', utilText, 'right', utilColor)
}

/** 在矩形内绘制斜纹（标识无法再用的废料）。 */
function drawScrapHatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.strokeStyle = 'rgba(247,118,142,0.22)'
  ctx.lineWidth = 1
  const step = 10
  ctx.beginPath()
  for (let d = -h; d < w + h; d += step) {
    ctx.moveTo(x + d, y)
    ctx.lineTo(x + d + h, y + h)
  }
  ctx.stroke()
  ctx.restore()
}

/** 在矩形内绘制左到右木纹暗线。 */
function drawWoodGrain(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha: number): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.strokeStyle = 'rgba(92,58,26,' + alpha + ')'
  ctx.lineWidth = 1
  for (let gy = y + 6; gy < y + h; gy += 9) {
    ctx.beginPath()
    ctx.moveTo(x, gy)
    ctx.bezierCurveTo(x + w * 0.33, gy - 2, x + w * 0.66, gy + 2, x + w, gy)
    ctx.stroke()
  }
  ctx.restore()
}

/** 绘制当前木板工作台（木纹、余料、废料、已切木料、直通锯缝与图例）。 */
function drawWorkbench(ctx: CanvasRenderingContext2D, state: SawmillState): void {
  drawPanel(ctx, BENCH_PANEL)
  const board = state.boards[state.activeBoard] ?? state.boards[0]
  if (board === undefined) return

  // 面板顶栏：左板号规格，右木纹与锯路说明（净距 > 200px）。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('木板 #' + (state.activeBoard + 1) + '（' + board.w + '×' + board.h + '）', 30, 68)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.gold
  ctx.fillText('木纹方向 → · 锯路 1 单位', 566, 68)

  // 木板底色与暗锯路槽底。
  ctx.fillStyle = '#241a12'
  ctx.fillRect(BOARD_RECT.x - 2, BOARD_RECT.y - 2, BOARD_RECT.w + 4, BOARD_RECT.h + 4)
  ctx.fillStyle = '#3b2919'
  ctx.fillRect(BOARD_RECT.x, BOARD_RECT.y, BOARD_RECT.w, BOARD_RECT.h)

  // 逐块绘制余料：可用余料呈暖木底+虚线框，废料呈暗色+斜纹。
  let usableCount = 0
  for (const oc of board.offcuts) {
    const ox = BOARD_RECT.x + oc.x * BOARD_SCALE
    const oy = BOARD_RECT.y + oc.y * BOARD_SCALE
    const ow = oc.w * BOARD_SCALE
    const oh = oc.h * BOARD_SCALE
    const usable = isOffcutUsable(oc, state.order)
    if (usable) {
      usableCount += 1
      ctx.fillStyle = '#5c4128'
      ctx.fillRect(ox, oy, ow, oh)
      drawWoodGrain(ctx, ox, oy, ow, oh, 0.35)
      ctx.save()
      ctx.setLineDash([4, 3])
      ctx.strokeStyle = 'rgba(224,175,104,0.45)'
      ctx.lineWidth = 1
      ctx.strokeRect(ox + 0.5, oy + 0.5, Math.max(0, ow - 1), Math.max(0, oh - 1))
      ctx.restore()
    } else {
      ctx.fillStyle = '#2d2219'
      ctx.fillRect(ox, oy, ow, oh)
      drawScrapHatch(ctx, ox, oy, ow, oh)
    }
  }

  // 逐块绘制已切出的订单木料。
  for (let i = 0; i < board.pieces.length; i += 1) {
    const p = board.pieces[i]!
    const px = BOARD_RECT.x + p.x * BOARD_SCALE
    const py = BOARD_RECT.y + p.y * BOARD_SCALE
    const pw = p.w * BOARD_SCALE
    const ph = p.h * BOARD_SCALE
    const tint = accent(p.plankId)
    ctx.fillStyle = '#8b623b'
    ctx.fillRect(px, py, pw, ph)
    drawWoodGrain(ctx, px, py, pw, ph, 0.42)
    ctx.fillStyle = tint
    ctx.globalAlpha = 0.28
    ctx.fillRect(px, py, pw, ph)
    ctx.globalAlpha = 1
    ctx.strokeStyle = tint
    ctx.lineWidth = 1.5
    ctx.strokeRect(px + 0.75, py + 0.75, Math.max(0, pw - 1.5), Math.max(0, ph - 1.5))
    ctx.lineWidth = 1
    if (pw >= 58 && ph >= 22) {
      ctx.textAlign = 'center'
      ctx.font = '600 11px system-ui, sans-serif'
      ctx.fillStyle = THEME.text
      const label = pw >= 86 ? '#' + (p.plankId + 1) + ' ' + p.w + '×' + p.h : '#' + (p.plankId + 1)
      ctx.fillText(label, px + pw / 2, py + ph / 2 + 4)
    }
  }

  // 绘制所有直通锯缝（细切线，刚下锯时略带高亮闪烁）。
  for (let i = 0; i < board.cuts.length; i += 1) {
    const c = board.cuts[i]!
    const x1 = BOARD_RECT.x + c.x1 * BOARD_SCALE
    const y1 = BOARD_RECT.y + c.y1 * BOARD_SCALE
    const x2 = BOARD_RECT.x + c.x2 * BOARD_SCALE
    const y2 = BOARD_RECT.y + c.y2 * BOARD_SCALE
    const fresh = state.cutFlash > 0 && i >= board.cuts.length - 4
    ctx.strokeStyle = fresh ? '#ffd166' : '#140e0a'
    ctx.lineWidth = Math.max(1.6, BOARD_SCALE)
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.strokeStyle = fresh ? '#fff3c4' : 'rgba(224,175,104,0.65)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }

  // 外框描边。
  ctx.strokeStyle = '#c49a6c'
  ctx.lineWidth = 2
  ctx.strokeRect(BOARD_RECT.x, BOARD_RECT.y, BOARD_RECT.w, BOARD_RECT.h)
  ctx.lineWidth = 1

  // 底部图例带（y = 378，各文字项净距均 ≥ 64px）。
  drawLegend(ctx, usableCount)
}

/** 绘制工作台底部的色块图例与右侧可用余料计数。 */
function drawLegend(ctx: CanvasRenderingContext2D, usableCount: number): void {
  const y = 374
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'

  ctx.fillStyle = '#8b623b'
  ctx.fillRect(30, y - 9, 12, 12)
  ctx.strokeStyle = accent(0)
  ctx.strokeRect(30, y - 9, 12, 12)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('已切木料', 48, y + 1)

  ctx.fillStyle = '#5c4128'
  ctx.fillRect(146, y - 9, 12, 12)
  ctx.strokeStyle = THEME.gold
  ctx.strokeRect(146, y - 9, 12, 12)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('可用余料', 164, y + 1)

  ctx.fillStyle = '#2d2219'
  ctx.fillRect(262, y - 9, 12, 12)
  drawScrapHatch(ctx, 262, y - 9, 12, 12)
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('废料', 280, y + 1)

  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(354, y - 3)
  ctx.lineTo(370, y - 3)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('通切锯缝', 376, y + 1)

  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText('可用余料 ' + usableCount + ' 块', 566, y + 1)
}

/** 进行中态：在木板上绘制悬停落位幽灵预览与预计铡切线。 */
function drawHoverPreview(ctx: CanvasRenderingContext2D, view: SawmillView): void {
  const state = view.state
  const piece = state.order[state.cursor]
  const board: Board | undefined = state.boards[state.activeBoard]
  if (piece === undefined || piece.placed || board === undefined) return
  if (view.hoverBoard === null) return

  if (view.hoverSnap !== null) {
    const sx = view.hoverSnap.x
    const sy = view.hoverSnap.y
    const px = BOARD_RECT.x + sx * BOARD_SCALE
    const py = BOARD_RECT.y + sy * BOARD_SCALE
    const pw = piece.len * BOARD_SCALE
    const ph = piece.wid * BOARD_SCALE

    // 预览下锯后将产生的直通锯缝（虚线）。
    const oc = containingOffcut(board, sx, sy, piece.len, piece.wid)
    if (oc !== null) {
      const { cuts } = splitOffcut(oc, sx, sy, piece.len, piece.wid, state.cutMode)
      ctx.save()
      ctx.setLineDash([5, 4])
      ctx.strokeStyle = 'rgba(158,206,106,0.9)'
      ctx.lineWidth = 1.5
      for (const c of cuts) {
        ctx.beginPath()
        ctx.moveTo(BOARD_RECT.x + c.x1 * BOARD_SCALE, BOARD_RECT.y + c.y1 * BOARD_SCALE)
        ctx.lineTo(BOARD_RECT.x + c.x2 * BOARD_SCALE, BOARD_RECT.y + c.y2 * BOARD_SCALE)
        ctx.stroke()
      }
      ctx.restore()
    }

    // 幽灵木料框。
    ctx.fillStyle = 'rgba(158,206,106,0.28)'
    ctx.fillRect(px, py, pw, ph)
    glow(ctx, THEME.good, 8)
    ctx.strokeStyle = THEME.good
    ctx.lineWidth = 2
    ctx.strokeRect(px + 1, py + 1, Math.max(0, pw - 2), Math.max(0, ph - 2))
    noGlow(ctx)
    ctx.lineWidth = 1
    ctx.textAlign = 'center'
    ctx.font = 'bold 12px system-ui, sans-serif'
    ctx.fillStyle = '#e8ffd6'
    ctx.fillText(piece.len + '×' + piece.wid, px + pw / 2, py + ph / 2 + 4)
    return
  }

  // 不可放置时在光标处画淡红提示框（限制在木板视口内）。
  const rawX = Math.min(Math.max(view.hoverBoard.x - piece.len / 2, 0), board.w - piece.len)
  const rawY = Math.min(Math.max(view.hoverBoard.y - piece.wid / 2, 0), board.h - piece.wid)
  const px = BOARD_RECT.x + rawX * BOARD_SCALE
  const py = BOARD_RECT.y + rawY * BOARD_SCALE
  const pw = piece.len * BOARD_SCALE
  const ph = piece.wid * BOARD_SCALE
  ctx.fillStyle = 'rgba(247,118,142,0.22)'
  ctx.fillRect(px, py, pw, ph)
  ctx.strokeStyle = THEME.bad
  ctx.lineWidth = 1.5
  ctx.strokeRect(px + 0.75, py + 0.75, Math.max(0, pw - 1.5), Math.max(0, ph - 1.5))
  ctx.lineWidth = 1
}

/** 绘制按钮（定宽居中文字）。 */
function drawButton(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  label: string,
  active: boolean,
  disabled = false,
  tint: string = accent(0),
): void {
  ctx.fillStyle = disabled ? '#191923' : (active ? tint : '#262636')
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 8)
  ctx.fill()
  ctx.strokeStyle = disabled ? '#2a2a3a' : (active ? THEME.text : THEME.panelEdge)
  ctx.lineWidth = active ? 1.5 : 1
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.textAlign = 'center'
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.fillStyle = disabled ? 'rgba(226,226,238,0.28)' : (active ? '#10101a' : THEME.text)
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + 18)
}

/** 绘制左下角工具栏：木板页签、新木板、切向、横纹演示、撤销与重开。 */
function drawToolbar(ctx: CanvasRenderingContext2D, state: SawmillState): void {
  drawPanel(ctx, TOOLBAR_PANEL)
  for (let i = 0; i < state.maxBoards && i < BOARD_TABS.length; i += 1) {
    const opened = i < state.boards.length
    const active = opened && i === state.activeBoard
    const label = opened ? (i + 1) + '号板' : (i + 1) + '号未开'
    drawButton(ctx, BOARD_TABS[i]!, label, active, !opened, THEME.gold)
  }
  const canAdd = state.phase === 'playing' && state.boards.length < state.maxBoards
  drawButton(ctx, NEW_BOARD_BTN, '+ 新木板 (N)', false, !canAdd, THEME.good)
  drawButton(ctx, CUT_MODE_BTN, cutModeLabel(state.cutMode), false, false, accent(5))
  drawButton(ctx, ROTATE_BTN, '试转横纹 (Q)', false, state.phase !== 'playing', accent(4))
  drawButton(ctx, UNDO_BTN, '撤销 (Z)', false, state.history.length === 0, accent(1))
  drawButton(ctx, RESET_BTN, '重开本单 (R)', false, false, accent(3))
}

/** 绘制右侧订单木料清单（最多 13 件，三列净距 ≥ 28px）。 */
function drawOrderList(ctx: CanvasRenderingContext2D, state: SawmillState): void {
  drawPanel(ctx, ORDER_PANEL)
  const doneCount = state.order.filter((p) => p.placed).length
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('订单清单', 608, 68)
  ctx.textAlign = 'right'
  ctx.fillStyle = doneCount === state.order.length ? THEME.good : THEME.gold
  ctx.fillText(doneCount + '/' + state.order.length + ' 件', 810, 68)

  for (let i = 0; i < state.order.length; i += 1) {
    const p = state.order[i]!
    const ry = ORDER_LIST_TOP + i * ORDER_ROW_STEP
    const selected = !p.placed && i === state.cursor
    ctx.fillStyle = p.placed ? '#19221d' : (selected ? '#2e354d' : '#232333')
    roundRectPath(ctx, ORDER_ROW_X, ry, ORDER_ROW_W, ORDER_ROW_H, 6)
    ctx.fill()
    ctx.strokeStyle = selected ? accent(p.id) : (p.placed ? 'rgba(158,206,106,0.35)' : THEME.panelEdge)
    ctx.lineWidth = selected ? 1.8 : 1
    ctx.stroke()
    ctx.lineWidth = 1

    // 左侧编号色条。
    ctx.fillStyle = p.placed ? THEME.good : accent(p.id)
    ctx.fillRect(ORDER_ROW_X + 3, ry + 4, 4, ORDER_ROW_H - 8)

    ctx.font = selected ? 'bold 12px system-ui, sans-serif' : '500 12px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillStyle = p.placed ? THEME.textMuted : THEME.text
    ctx.fillText('#' + (i + 1), 618, ry + 17)
    ctx.fillText(p.len + '×' + p.wid, 668, ry + 17)
    ctx.textAlign = 'right'
    ctx.fillStyle = p.placed ? THEME.good : (selected ? THEME.gold : THEME.textMuted)
    ctx.fillText(p.placed ? '已切' : (selected ? '选中' : '待切'), 804, ry + 17)
  }
}

/** 绘制底部状态提示带。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: SawmillState): void {
  ctx.fillStyle = 'rgba(30,30,42,0.85)'
  roundRectPath(ctx, STATUS_BAR.x, STATUS_BAR.y, STATUS_BAR.w, STATUS_BAR.h, 8)
  ctx.fill()
  ctx.strokeStyle = state.notice !== null ? THEME.gold : THEME.panelEdge
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.textAlign = 'left'
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.fillStyle = state.notice !== null ? THEME.gold : THEME.textMuted
  const text = state.notice ?? '点击木板空位下锯 · 上下键或点击选料 · N 加板 · C 切向 · Z 撤销 · P 暂停'
  ctx.fillText(text, STATUS_BAR.x + 10, STATUS_BAR.y + 16)
}

/** 绘制右下角 60×24 说明按钮（始终置于渲染最末尾顶层）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  ctx.fillStyle = helpOpen ? accent(4) : THEME.panel
  roundRectPath(ctx, HELP_BTN.x, HELP_BTN.y, HELP_BTN.w, HELP_BTN.h, 8)
  ctx.fill()
  ctx.strokeStyle = helpOpen ? THEME.text : THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = helpOpen ? '#10101a' : THEME.text
  ctx.fillText(helpOpen ? '收起' : '说明', HELP_BTN.x + HELP_BTN.w / 2, HELP_BTN.y + 16)
}

/** 绘制说明面板（15-16px 字体，共 8 行，渲染末尾最上层）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13,13,20,0.76)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  ctx.fillStyle = THEME.panel
  roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 14)
  ctx.fill()
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.textAlign = 'left'
  let y = HELP_PANEL.y + 38
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.font = i === 0 ? 'bold 16px system-ui, sans-serif' : '500 15px system-ui, sans-serif'
    ctx.fillStyle = i === 0 ? THEME.gold : THEME.text
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 22, y)
    y += 30
  }
}

/**
 * 渲染木匠下锯一帧完整画面。
 * 按显式分支处理 playing / order_won / win / over / paused 状态；
 * 粒子绘制后，于函数最末尾绘制帮助面板（help 分支）与 60×24 说明按钮。
 * @param ctx - 2D 画布上下文。
 * @param view - 本帧只读视图。
 * @param particles - 锯末与过关粒子系统。
 * @param dtMs - 粒子步进毫秒。
 */
export function renderSawmill(
  ctx: CanvasRenderingContext2D,
  view: SawmillView,
  particles: ParticleSystem,
  dtMs: number,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, view.state)
  drawWorkbench(ctx, view.state)
  drawToolbar(ctx, view.state)
  drawOrderList(ctx, view.state)
  drawStatusBar(ctx, view.state)

  const branch = resolveRenderBranch(view)
  switch (branch) {
    case 'playing':
      drawHoverPreview(ctx, view)
      break
    case 'order_won': {
      const util = utilization(view.state).toFixed(1) + '%'
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '本单完成',
        '第 ' + (view.state.level + 1) + ' 单利用率 ' + util + ' · 点击或按回车进入下一单',
        THEME.good,
      )
      break
    }
    case 'win': {
      const avg = view.state.orderScores.length > 0
        ? (view.state.orderScores.reduce((a, b) => a + b, 0) / view.state.orderScores.length).toFixed(1)
        : utilization(view.state).toFixed(1)
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '全部完工',
        '五单全部交付 · 平均利用率 ' + avg + '% · 点击或按 R 重新挑战',
        THEME.gold,
      )
      break
    }
    case 'over':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '预算耗尽',
        '剩余木料无处排入 · 按 Z 撤销一步，或点击/按 R 重开本单',
        THEME.bad,
      )
      break
    case 'paused':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '已暂停',
        '按 P 继续 · 按 R 重开本单',
        THEME.text,
      )
      break
  }

  particles.tick(ctx, dtMs)

  // 最末尾顶层：help 显式分支与 60×24 说明按钮，保证盖在所有层之上。
  if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
