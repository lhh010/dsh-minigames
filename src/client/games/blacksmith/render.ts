/**
 * 打铁锻造(blacksmith)纯 canvas 渲染:三个工位(水槽/铁砧/熔炉)、
 * 随温度变色的工件、温度计(带工作带与过热区)、淬火节奏条、结算横幅、
 * 终局/暂停遮罩与帮助面板。帮助面板画在渲染函数最末尾,任何阶段都在
 * 最上层。所有绘制只依赖入参与 state,不改逻辑字段(pieceX/lastT 为
 * 渲染平滑字段,由本模块独家读写)。
 */
import { THEME, drawBackground, drawOverlay, glow, hudPair, noGlow, roundRectPath } from '../theme.ts'
import {
  LEVEL_COUNT, PIECES_PER_LEVEL, QUENCH_HALF, VIEW_H, VIEW_W,
  quenchPhase, strikesOf, thresholdOf, type BlacksmithState,
} from './engine.ts'

/** 渲染辅助开关:帮助面板开合与暂停,由 index 层维护。 */
export interface RenderUi {
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 是否暂停(暂停遮罩之下仍可开帮助)。 */
  paused: boolean
}

/** 「说明」按钮矩形(60x24,画布右上角;index 层用它做点击命中)。 */
export const HELP_RECT = { x: VIEW_W - 76, y: 10, w: 60, h: 24 } as const
/** 三个工位中心 x。 */
const TANK_X = 120
const ANVIL_X = 320
const FORGE_X = 520
/** 地面 y。 */
const FLOOR_Y = 352
/** 工件中心 y。 */
const PIECE_Y = 285
/** 帮助面板矩形。 */
const HELP_PANEL = { x: 120, y: 84, w: 400, h: 262 } as const

/** 温度→金属色:黑→暗红→橙→亮白(分段线性插值)。 */
function tempColor(temp: number): string {
  const stops: [number, number, number, number][] = [
    [0, 0x3b, 0x3f, 0x4a],
    [0.35, 0x9a, 0x33, 0x22],
    [0.7, 0xe2, 0x62, 0x2b],
    [1, 0xff, 0xd9, 0xa0],
  ]
  let i = 1
  while (i < stops.length - 1 && temp > stops[i]![0]) i += 1
  const a = stops[i - 1]!,
    b = stops[i]!,
    span = b[0] - a[0],
    k = span <= 0 ? 0 : Math.min(1, Math.max(0, (temp - a[0]) / span)),
    r = Math.round(a[1] + (b[1] - a[1]) * k),
    g = Math.round(a[2] + (b[2] - a[2]) * k),
    bl = Math.round(a[3] + (b[3] - a[3]) * k)
  return 'rgb(' + r + ',' + g + ',' + bl + ')'
}

/** 工位标签:居中一行弱化文字。 */
function stationLabel(ctx: CanvasRenderingContext2D, x: number, text: string): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(text, x, 250)
}

/** 左侧水槽:水箱、随窗口泛绿的水面、淬火节奏条(绿色窗口+游标)。 */
function drawTank(ctx: CanvasRenderingContext2D, state: BlacksmithState, t: number): void {
  roundRectPath(ctx, TANK_X - 70, 258, 140, 96, 8)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  const phase = quenchPhase(state),
    open = Math.abs(phase - 0.5) <= QUENCH_HALF
  roundRectPath(ctx, TANK_X - 62, 270, 124, 76, 6)
  ctx.fillStyle = open ? '#3f6d4e' : '#2a3f55'
  ctx.fill()
  if (open) {
    glow(ctx, THEME.good, 12)
    ctx.fillStyle = 'rgba(158,206,106,0.3)'
    ctx.fillRect(TANK_X - 62, 278 + Math.sin(t / 240) * 3, 124, 10)
    noGlow(ctx)
  }
  // 节奏条:整段周期上标出窗口位置与当前游标。
  const bx = TANK_X - 62,
    bw = 124
  ctx.fillStyle = THEME.panelEdge
  ctx.fillRect(bx, 218, bw, 8)
  ctx.fillStyle = THEME.good
  ctx.fillRect(bx + bw * (0.5 - QUENCH_HALF), 218, bw * QUENCH_HALF * 2, 8)
  ctx.fillStyle = THEME.text
  ctx.fillRect(bx + bw * phase - 1.5, 214, 3, 16)
  stationLabel(ctx, TANK_X, '水槽')
}

/** 中央铁砧:砧座+砧面,当前工位高亮描边。 */
function drawAnvil(ctx: CanvasRenderingContext2D, active: boolean): void {
  ctx.fillStyle = '#4a4f66'
  ctx.beginPath()
  ctx.moveTo(ANVIL_X - 46, 300)
  ctx.lineTo(ANVIL_X + 46, 300)
  ctx.lineTo(ANVIL_X + 34, 316)
  ctx.lineTo(ANVIL_X - 34, 316)
  ctx.closePath()
  ctx.fill()
  roundRectPath(ctx, ANVIL_X - 52, 290, 104, 12, 4)
  ctx.fillStyle = '#5a6382'
  ctx.fill()
  ctx.strokeStyle = active ? THEME.accents[0]! : THEME.panelEdge
  ctx.lineWidth = active ? 2 : 1
  ctx.stroke()
  ctx.lineWidth = 1
  roundRectPath(ctx, ANVIL_X - 12, 316, 24, 36, 3)
  ctx.fillStyle = '#3c4156'
  ctx.fill()
  stationLabel(ctx, ANVIL_X, '铁砧')
}

/** 右侧熔炉:炉体+火光呼吸,当前工位火更旺。 */
function drawForge(ctx: CanvasRenderingContext2D, active: boolean, t: number): void {
  roundRectPath(ctx, FORGE_X - 60, 228, 120, 124, 8)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  const flick = 0.55 + 0.25 * Math.sin(t / 170) + (active ? 0.2 : 0),
    fire = 'rgba(255,120,50,' + flick.toFixed(2) + ')'
  roundRectPath(ctx, FORGE_X - 48, 248, 96, 92, 6)
  ctx.fillStyle = '#241416'
  ctx.fill()
  glow(ctx, '#ff7832', active ? 22 : 12)
  ctx.fillStyle = fire
  ctx.fillRect(FORGE_X - 44, 296 + Math.sin(t / 130) * 4, 88, 40)
  ctx.fillStyle = 'rgba(255,214,120,0.75)'
  ctx.fillRect(FORGE_X - 30, 316 + Math.cos(t / 210) * 3, 60, 18)
  noGlow(ctx)
  stationLabel(ctx, FORGE_X, '熔炉')
}

/** 工件:颜色随温度,厚度随成型进度变薄,高温发光。 */
function drawWorkpiece(ctx: CanvasRenderingContext2D, state: BlacksmithState): void {
  const target = state.zone === 'tank' ? TANK_X : state.zone === 'forge' ? FORGE_X : ANVIL_X
  state.pieceX += (target - state.pieceX) * 0.22
  const spec = Math.max(0, Math.min(1, state.strike / Math.max(1, strikesOf(state)))),
    thick = 18 - 12 * spec,
    color = tempColor(state.temp),
    y = state.zone === 'tank' ? 300 : PIECE_Y
  if (state.temp > 0.5) glow(ctx, color, 14)
  roundRectPath(ctx, state.pieceX - 45, y - thick / 2, 90, thick, 3)
  ctx.fillStyle = color
  ctx.fill()
  noGlow(ctx)
  // 成型进度刻痕。
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'
  for (let k = 1; k <= state.strike; k += 1) {
    const hx = state.pieceX - 45 + (90 * k) / Math.max(1, strikesOf(state))
    ctx.beginPath()
    ctx.moveTo(hx, y - thick / 2)
    ctx.lineTo(hx, y + thick / 2)
    ctx.stroke()
  }
}

/** 顶部 HUD 行与温度计(矩形,无文字)。 */
function drawHud(ctx: CanvasRenderingContext2D, state: BlacksmithState): void {
  hudPair(ctx, 16, 26, '关卡', state.level + '/' + LEVEL_COUNT)
  hudPair(ctx, 110, 26, '工件', state.piece + '/' + PIECES_PER_LEVEL)
  hudPair(ctx, 288, 26, '锤数', state.strike + '/' + strikesOf(state), 'right')
  // 温度计:300..440 矩形,带工作带与过热区标记。
  const gx = 300,
    gw = 140,
    lo = (state.bandCenter - state.bandHalf) * gw,
    hi = (state.bandCenter + state.bandHalf) * gw
  roundRectPath(ctx, gx, 16, gw, 14, 4)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.fillStyle = '#f7768e'
  ctx.fillRect(gx + 0.9 * gw, 16, 0.1 * gw, 14)
  ctx.fillStyle = 'rgba(158,206,106,0.5)'
  ctx.fillRect(gx + lo, 16, Math.max(2, hi - lo), 14)
  ctx.fillStyle = tempColor(state.temp)
  ctx.fillRect(gx, 16, state.temp * gw, 14)
  roundRectPath(ctx, gx, 16, gw, 14, 4)
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()
  hudPair(ctx, 544, 26, '质量', Math.round(currentQuality(state) * 100) + '%', 'right')
}

/** 本件当前预估质量(最近锤分均值,展示用)。 */
function currentQuality(state: BlacksmithState): number {
  const done = state.pieceQualities[state.pieceQualities.length - 1] ?? 0
  if (state.phase !== 'forging' || state.strikeScores.length === 0) return done
  return state.strikeScores.reduce((a, b) => a + b, 0) / state.strikeScores.length
}

/** 底部一行:工件质量圆点 + 右锚总分。 */
function drawFooter(ctx: CanvasRenderingContext2D, state: BlacksmithState): void {
  ctx.strokeStyle = THEME.panelEdge
  ctx.beginPath()
  ctx.moveTo(0, FLOOR_Y + 40)
  ctx.lineTo(VIEW_W, FLOOR_Y + 40)
  ctx.stroke()
  for (let i = 0; i < PIECES_PER_LEVEL; i += 1) {
    const q = state.pieceQualities[i],
      filled = q !== undefined
    ctx.beginPath()
    ctx.arc(24 + i * 26, 408, 6, 0, Math.PI * 2)
    ctx.fillStyle = filled ? (q! >= thresholdOf(state) ? THEME.good : THEME.bad) : THEME.panelEdge
    ctx.fill()
  }
  hudPair(ctx, VIEW_W - 16, 408, '总分', String(state.score), 'right')
}

/** 地面与场景合成。 */
function drawScene(ctx: CanvasRenderingContext2D, state: BlacksmithState, t: number): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  ctx.strokeStyle = THEME.panelEdge
  ctx.beginPath()
  ctx.moveTo(0, FLOOR_Y)
  ctx.lineTo(VIEW_W, FLOOR_Y)
  ctx.stroke()
  drawTank(ctx, state, t)
  drawAnvil(ctx, state.zone === 'anvil')
  drawForge(ctx, state.zone === 'forge', t)
  drawWorkpiece(ctx, state)
}

/** 结算横幅(开裂/本件完成/过关)。 */
function drawResult(ctx: CanvasRenderingContext2D, state: BlacksmithState): void {
  const last = state.pieceQualities[state.pieceQualities.length - 1] ?? 0,
    pct = Math.round(last * 100) + '%'
  let title = '本件质量 ' + pct,
    sub = '准备下一件工件'
  if (state.resultKind === 'crack') {
    title = '开裂了!'
    sub = '过热累积导致工件报废'
  }
  roundRectPath(ctx, 200, 148, 240, 64, 10)
  ctx.fillStyle = 'rgba(30,30,42,0.92)'
  ctx.fill()
  ctx.strokeStyle = state.resultKind === 'crack' ? THEME.bad : THEME.gold
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.fillStyle = state.resultKind === 'crack' ? THEME.bad : THEME.text
  ctx.fillText(title, 320, 174)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(sub, 320, 196)
}

/** 帮助面板(渲染最末尾调用,任何阶段置顶)。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(13,13,20,0.5)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  roundRectPath(ctx, HELP_PANEL.x, HELP_PANEL.y, HELP_PANEL.w, HELP_PANEL.h, 10)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.gold
  ctx.stroke()
  ctx.textAlign = 'left'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.gold
  ctx.fillText('玩法说明', HELP_PANEL.x + 20, HELP_PANEL.y + 34)
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  const lines = [
    '鼠标横移带动工件:右侧熔炉快速升温',
    '中央铁砧缓慢降温,左侧水槽迅速冷却',
    '在铁砧区点击 = 锤击,每件共 N 锤成型',
    '温度落在绿色工作带内锤击才有高分',
    '温度过高积累过热,满格即开裂报废',
    '冷锤(温度低于工作带)累积形变扣分',
    '成型后移到水槽,绿灯亮时点击淬火加分',
    '每关 3 件工件,平均质量达标即过关',
  ]
  for (let i = 0; i < lines.length; i += 1) {
    ctx.fillText(lines[i]!, HELP_PANEL.x + 20, HELP_PANEL.y + 64 + i * 24)
  }
  ctx.textAlign = 'right'
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('再点「说明」关闭', HELP_PANEL.x + HELP_PANEL.w - 16, HELP_PANEL.y + HELP_PANEL.h - 12)
}

/** 「说明」按钮(始终可见,位于遮罩之上)。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, open: boolean): void {
  roundRectPath(ctx, HELP_RECT.x, HELP_RECT.y, HELP_RECT.w, HELP_RECT.h, 6)
  ctx.fillStyle = open ? THEME.gold : THEME.panel
  ctx.fill()
  ctx.strokeStyle = open ? THEME.gold : THEME.panelEdge
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = open ? '#10101a' : THEME.text
  ctx.fillText('说明', HELP_RECT.x + HELP_RECT.w / 2, HELP_RECT.y + 16)
}

/**
 * 主渲染入口:场景 + HUD + 结算/终局遮罩,最后画「说明」按钮与帮助面板。
 * @param ctx 2d 上下文。
 * @param state 游戏状态(只改 pieceX/lastT 两个渲染平滑字段)。
 * @param w 画布宽(未用,尺寸以 VIEW_W 为准,签名保持统一)。
 * @param h 画布高(未用,同上)。
 * @param t 当前时间戳 ms(火焰/水面动画)。
 * @param ui 帮助面板与暂停开关。
 */
export function renderBlacksmith(
  ctx: CanvasRenderingContext2D, state: BlacksmithState, w: number, h: number, t: number, ui?: RenderUi,
): void {
  void w
  void h
  state.lastT = t
  drawScene(ctx, state, t)
  drawHud(ctx, state)
  drawFooter(ctx, state)
  if (state.phase === 'result') drawResult(ctx, state)
  if (state.phase === 'over') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '锻造失败', '平均质量不足 · 点击重开', THEME.bad)
  } else if (state.phase === 'won') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '炉火纯青', '全部通关 · 点击再来一局', THEME.gold)
  } else if (ui?.paused) {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续', THEME.text)
  }
  drawHelpButton(ctx, ui?.helpOpen === true)
  if (ui?.helpOpen) drawHelpPanel(ctx)
}

