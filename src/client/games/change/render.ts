/**
 * 收银找零 Cashier Change 渲染：纯 canvas 绘制，无 DOM、无状态。布局
 * 为 640×480 逻辑坐标：顶部两行 HUD（左关卡/顾客，右剩余时间/得分，
 * 右上角「帮助」按钮），左侧顾客卡片与面额磁贴 3×3 网格，右侧找零盘、
 * 确认/清空按钮与回执提示。帮助面板最后绘制（最顶层），随时可开关。
 */

import { THEME, accent, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath, spaced } from '../theme.ts'
import { formatFen, type ChangeState } from './engine.ts'

/** 逻辑画布宽（px）。 */
export const VIEW_W = 640
/** 逻辑画布高（px）。 */
export const VIEW_H = 480

/** 帮助按钮（右上角）。 */
export const HELP_RECT = { x: 576, y: 10, w: 48, h: 24 }
/** 确认按钮。 */
export const CONFIRM_RECT = { x: 312, y: 226, w: 148, h: 44 }
/** 清空按钮。 */
export const CLEAR_RECT = { x: 472, y: 226, w: 152, h: 44 }
/** 面额磁贴尺寸。 */
const TILE_W = 88
const TILE_H = 44
/** 磁贴网格：3 列、列距/行距。 */
const TILE_COLS = 3
const TILE_GAP = 8
/** 磁贴网格起点。 */
const TILE_X0 = 16
const TILE_Y0 = 132
/** 顾客卡片。 */
const CARD_RECT = { x: 16, y: 64, w: 288, h: 60 }
/** 找零盘面板。 */
const TRAY_RECT = { x: 312, y: 64, w: 312, h: 152 }
/** 找零盘磁贴（chip）尺寸与步距，每行 7 枚。 */
const CHIP_W = 40
const CHIP_H = 28
const CHIP_STEP_X = 44
const CHIP_STEP_Y = 32
const CHIP_X0 = 316
const CHIP_Y0 = 96
/** 帮助面板。 */
const HELP_PANEL = { x: 140, y: 90, w: 360, h: 310 }

/**
 * 矩形命中判定。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @param r - 矩形。
 * @returns 点是否在矩形内。
 */
function inRect(x: number, y: number, r: { x: number; y: number; w: number; h: number }): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
}

/**
 * 第 i 枚面额磁贴的矩形（state.denominations 顺序，行优先）。
 * @param state - 当前状态。
 * @param i - 面额下标。
 * @returns 磁贴矩形。
 */
function tileRect(state: ChangeState, i: number): { x: number; y: number; w: number; h: number } {
  const col = i % TILE_COLS
  const row = Math.floor(i / TILE_COLS)
  return { x: TILE_X0 + col * (TILE_W + TILE_GAP), y: TILE_Y0 + row * (TILE_H + TILE_GAP), w: TILE_W, h: TILE_H }
}

/**
 * 命中的面额磁贴下标。
 * @param state - 当前状态。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns denominations 下标，未命中返回 -1。
 */
export function tileAt(state: ChangeState, x: number, y: number): number {
  for (let i = 0; i < state.denominations.length; i += 1) {
    if (inRect(x, y, tileRect(state, i))) return i
  }
  return -1
}

/**
 * 命中的找零盘磁贴下标。
 * @param state - 当前状态。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns tray 下标，未命中返回 -1。
 */
export function chipAt(state: ChangeState, x: number, y: number): number {
  for (let i = 0; i < state.tray.length; i += 1) {
    const col = i % 7
    const row = Math.floor(i / 7)
    const r = { x: CHIP_X0 + col * CHIP_STEP_X, y: CHIP_Y0 + row * CHIP_STEP_Y, w: CHIP_W, h: CHIP_H }
    if (inRect(x, y, r)) return i
  }
  return -1
}

/**
 * 是否点在帮助按钮上。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export function helpHit(x: number, y: number): boolean {
  return inRect(x, y, HELP_RECT)
}

/**
 * 是否点在确认按钮上。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export function confirmHit(x: number, y: number): boolean {
  return inRect(x, y, CONFIRM_RECT)
}

/**
 * 是否点在清空按钮上。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export function clearHit(x: number, y: number): boolean {
  return inRect(x, y, CLEAR_RECT)
}

/**
 * 面额标签：元整数直书，角面额带「角」。
 * @param fen - 面额（分）。
 * @returns 磁贴上的短标签。
 */
function denomLabel(fen: number): string {
  if (fen >= 100) return String(fen / 100)
  return String(fen / 10) + '角'
}

/**
 * 画一枚按钮式矩形：面板底色 + 边框 + 居中文字。
 * @param ctx - 画布上下文。
 * @param r - 矩形。
 * @param label - 文字。
 * @param color - 文字颜色。
 * @param font - 字体字符串。
 */
function drawButton(ctx: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }, label: string, color: string, font: string): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 8)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.fillStyle = color
  ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 6)
}

/**
 * 主渲染：按 state.status 分支（playing 全场景 / levelup / over / win 覆盖层），
 * 帮助面板最后绘制在最顶层。
 * @param ctx - 画布上下文（已带 fitCanvas 变换）。
 * @param state - 当前游戏状态。
 * @param helpOpen - 帮助面板是否打开。
 */
export function renderChange(ctx: CanvasRenderingContext2D, state: ChangeState, helpOpen: boolean): void {
  drawBackground(ctx, VIEW_W, VIEW_H)

  // HUD 第一行：左「关卡」，右「剩余」时间（右锚定，避免动态宽度抖动）。
  hudPair(ctx, 16, 24, '关卡', state.level + '/5')
  hudPair(ctx, 552, 24, '剩余', (state.timeMs / 1000).toFixed(1) + 's', 'right', state.timeMs < 10000 ? THEME.bad : THEME.text)
  // HUD 第二行：左「顾客」，右「得分」。
  const params = state.served + 1
  hudPair(ctx, 16, 48, '顾客', String(params))
  hudPair(ctx, 552, 48, '得分', String(state.score), 'right')

  // 帮助按钮。
  drawButton(ctx, HELP_RECT, '帮助', THEME.textMuted, '600 13px system-ui, sans-serif')

  // 顾客卡片。
  roundRectPath(ctx, CARD_RECT.x, CARD_RECT.y, CARD_RECT.w, CARD_RECT.h, 10)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = '600 15px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('价格 ¥' + formatFen(state.customer.price), CARD_RECT.x + 12, 88)
  ctx.fillStyle = THEME.gold
  ctx.fillText('支付 ¥' + formatFen(state.customer.paid), CARD_RECT.x + 12, 110)

  // 面额磁贴。
  for (let i = 0; i < state.denominations.length; i += 1) {
    const fen = state.denominations[i]!
    const r = tileRect(state, i)
    const color = accent(i)
    roundRectPath(ctx, r.x, r.y, r.w, r.h, 10)
    glow(ctx, color, 6)
    ctx.fillStyle = THEME.panel
    ctx.fill()
    noGlow(ctx)
    ctx.strokeStyle = color
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = color
    ctx.fillText(denomLabel(fen), r.x + r.w / 2 - 12, r.y + r.h / 2 + 6)
    ctx.font = '600 11px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillStyle = THEME.textMuted
    ctx.fillText('元', r.x + r.w / 2 + 14, r.y + r.h / 2 + 6)
  }

  // 找零盘面板。
  roundRectPath(ctx, TRAY_RECT.x, TRAY_RECT.y, TRAY_RECT.w, TRAY_RECT.h, 10)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = '600 14px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('找零盘', CHIP_X0, 84)
  ctx.textAlign = 'right'
  ctx.fillStyle = state.tray.length > 0 ? THEME.text : THEME.textMuted
  ctx.fillText('已放 ¥' + formatFen(state.tray.reduce((a, v) => a + v, 0)), TRAY_RECT.x + TRAY_RECT.w - 12, 84)
  for (let i = 0; i < state.tray.length; i += 1) {
    const fen = state.tray[i]!
    const col = i % 7
    const row = Math.floor(i / 7)
    drawButton(ctx, { x: CHIP_X0 + col * CHIP_STEP_X, y: CHIP_Y0 + row * CHIP_STEP_Y, w: CHIP_W, h: CHIP_H }, denomLabel(fen), THEME.text, '600 12px system-ui, sans-serif')
  }

  // 确认 / 清空按钮。
  drawButton(ctx, CONFIRM_RECT, '确 认', THEME.good, 'bold 17px system-ui, sans-serif')
  drawButton(ctx, CLEAR_RECT, '清 空', THEME.textMuted, '600 15px system-ui, sans-serif')

  // 回执提示（右下区域，单行，左对齐固定起点）。
  const fb = state.feedback
  ctx.font = '600 15px system-ui, sans-serif'
  ctx.textAlign = 'left'
  if (fb !== null) {
    if (fb.kind === 'ok') {
      ctx.fillStyle = THEME.good
      ctx.fillText('✓ 找零正确', CONFIRM_RECT.x + 4, 300)
    } else if (fb.kind === 'over') {
      ctx.fillStyle = THEME.bad
      ctx.fillText('找多了 ¥' + formatFen(fb.diffFen), CONFIRM_RECT.x + 4, 300)
    } else {
      ctx.fillStyle = THEME.bad
      ctx.fillText('找少了 ¥' + formatFen(fb.diffFen), CONFIRM_RECT.x + 4, 300)
    }
  }

  // 连续答错计数（左下，与回执不同区域）。
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.streak > 0 ? THEME.bad : THEME.textMuted
  ctx.fillText('连续答错 ' + state.streak + '/3', 16, 316)

  // 底部操作提示。
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点面额放入 · 点盘内取回 · Enter 确认 · H 帮助', 16, 466)

  // 状态覆盖层：levelup / over / win 各有一幅画面。
  if (state.status === 'levelup') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '过关', '第 ' + (state.level + 1) + ' 关即将开始', THEME.good)
  } else if (state.status === 'over') {
    const reason = state.failReason === 'time' ? '倒计时归零' : '连续答错 3 次'
    drawOverlay(ctx, VIEW_W, VIEW_H, '营业结束', reason + ' · 得分 ' + state.score, THEME.bad)
  } else if (state.status === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '通关', '全部顾客服务完毕 · 得分 ' + state.score, THEME.gold)
  }

  // 帮助面板：最后绘制，保证最顶层，随时可开可关。
  if (helpOpen) drawHelp(ctx)
}

/** 帮助正文（≤8 行）。 */
const HELP_LINES = [
  '顾客给出商品价格与支付金额，',
  '点面额磁贴把零钱放入找零盘，',
  '点盘内的磁贴可将其取回。',
  '凑满 支付 − 价格 后点「确认」。',
  '答对得分并换下一位顾客；',
  '答错提示差额并倒扣 5 秒。',
  '连错 3 次或倒计时归零即失败；',
  '第 4 关起加入 1/2/5 角面额。',
]

/**
 * 绘制帮助面板（覆盖层，最顶层）。
 * @param ctx - 画布上下文。
 */
function drawHelp(ctx: CanvasRenderingContext2D): void {
  roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 12)
  ctx.fillStyle = 'rgba(13,13,20,0.92)'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.font = 'bold 17px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText(spaced('收银找零'), HELP_PANEL.x + HELP_PANEL.w / 2, 126)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + HELP_PANEL.w / 2, 158 + i * 24)
  }
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('按 H 或点「帮助」关闭', HELP_PANEL.x + HELP_PANEL.w / 2, 376)
}
