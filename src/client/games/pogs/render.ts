/**
 * 拍洋画（pogs）纯 Canvas 渲染层：侧视课桌风格。顶部 HUD（回合、赢得、
 * 剩余砸击、风力、得分）与右上角 60x24「说明」按钮；中部场景（桌面、
 * 按 stackIdx 错位叠放的牌堆、飞行中旋转翻面的洋画、带悬停高度与投影的
 * 砸牌器、瞄准虚线）；顶部横幅显示回合结算；底部状态栏（力量条与甜区、
 * 右锚动态提示、阵风箭头与风向通知、右锚快捷键）。渲染末尾按显式阶段
 * 分支（aim / charge / drop / scatter / win / over / paused）绘制遮罩，
 * 最后在最顶层绘制帮助面板（15-16px，8 行）与「说明」按钮。本模块纯绘制，
 * 不持有或修改游戏逻辑状态，不含反引号模板字符串。
 */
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
import {
  CARD_H,
  CARD_W,
  ROUNDS,
  SLAM_HOVER,
  SLAM_R,
  TABLE_L,
  TABLE_R,
  TABLE_Y,
  VIEW_H,
  VIEW_W,
  readPhase,
  sweetBand,
  type Card,
  type PogsState,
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

/** 顶部 HUD 面板矩形（16..512 x 10..44）。 */
const HUD_RECT: Rect = { x: 16, y: 10, w: 496, h: 34 }
/** 右上角 60x24 说明按钮矩形（524..584 x 15..39，与 HUD 间距 12px）。 */
export const HELP_RECT: Rect = { x: 524, y: 15, w: 60, h: 24 }
/** 回合结算横幅矩形（150..450 x 58..86，位于场景顶部空白带）。 */
const BANNER_RECT: Rect = { x: 150, y: 58, w: 300, h: 28 }
/** 底部状态栏矩形（16..584 x 280..348）。 */
const STATUS_RECT: Rect = { x: 16, y: 280, w: 568, h: 68 }
/** 力量条矩形（64..284 x 286..298，位于状态栏第一行）。 */
const POWER_RECT: Rect = { x: 64, y: 286, w: 220, h: 12 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，60..540 x 60..276）。 */
const HELP_PANEL: Rect = { x: 60, y: 60, w: 480, h: 216 }

/** 飞行中的牌按此高度绘制（侧视薄片翻起后的视觉厚度）。 */
const AIR_CARD_H = 28
/** 阵风箭头轨道中心 x 与最大半长（px）。 */
const WIND_CX = 68
const WIND_MAX_LEN = 40
/** 最大阵风加速度（用于箭头长度归一化）。 */
const WIND_MAX = 560

/** 渲染层使用的显式阶段枚举（含暂停与结束态）。 */
export type RenderPhase = 'aim' | 'charge' | 'drop' | 'scatter' | 'win' | 'over' | 'paused'

/** 回合结算横幅内容。 */
export interface Banner {
  /** 主文案（如「第 2 回合完成」）。 */
  text: string
  /** 副文案（如「赢得 6/7」）。 */
  sub: string
}

/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface PogsView {
  /** 是否暂停。 */
  paused: boolean
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 粒子池（砸击尘土与赢得特效）。 */
  particles: ParticleSystem
  /** 距上一帧毫秒数（驱动粒子）。 */
  dtMs: number
  /** 累计渲染毫秒数（驱动柔和光晕动画）。 */
  clockMs: number
  /** 当前显示的回合结算横幅，无则为 null。 */
  banner: Banner | null
}

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '拍洋画 · 规则与技巧',
  '1. 目标：5 回合内拍翻桌上所有洋画，正面朝上即赢得。',
  '2. 瞄准：移动鼠标，砸牌器落在牌堆左侧或右侧。',
  '3. 蓄力：按住左键力量来回摆动，松手即砸。',
  '4. 甜区：金色区间最易翻正；太轻翻不过，太重翻过头。',
  '5. 阵风：牌会顺风偏移，砸在风来一侧让牌逆风飞。',
  '6. 飞出桌面的牌丢失；每回合 4 次砸击，用完未清空则败。',
  '7. 按键：P 暂停 · R 重开 · H 或「说明」开关本页。',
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
 * 根据逻辑状态与暂停标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: PogsState, view: PogsView): RenderPhase {
  if (view.paused) return 'paused'
  if (state.over) return state.win ? 'win' : 'over'
  const phase = readPhase(state)
  if (phase === 'charge') return 'charge'
  if (phase === 'drop') return 'drop'
  if (phase === 'scatter') return 'scatter'
  return 'aim'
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

/**
 * 绘制一张洋画的正反面图案（以左上角与尺寸定位，不旋转）。
 * @param ctx - 画布上下文。
 * @param x - 左上角 x。
 * @param y - 左上角 y。
 * @param w - 宽。
 * @param h - 高。
 * @param faceUp - 是否绘制正面。
 */
function drawCardPattern(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, faceUp: boolean,
): void {
  const r = Math.min(3, h / 2)
  if (faceUp) {
    roundRectPath(ctx, x, y, w, h, r)
    ctx.fillStyle = '#f1e6cf'
    ctx.fill()
    ctx.strokeStyle = '#b9a47c'
    ctx.stroke()
    // 正面图案：中央朱红圆徽与金色内环。
    ctx.fillStyle = '#c94f45'
    ctx.beginPath()
    ctx.arc(x + w / 2, y + h / 2, Math.max(2, h * 0.28), 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = THEME.gold
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(x + w / 2, y + h / 2, Math.max(1, h * 0.14), 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
    return
  }
  roundRectPath(ctx, x, y, w, h, r)
  ctx.fillStyle = '#2f3f66'
  ctx.fill()
  ctx.strokeStyle = '#6b7fb0'
  ctx.stroke()
  // 背面图案：一道斜向浅色条纹。
  ctx.strokeStyle = 'rgba(170,190,240,0.55)'
  ctx.lineWidth = Math.max(1, h * 0.12)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.3, y + h)
  ctx.lineTo(x + w * 0.7, y)
  ctx.stroke()
  ctx.lineWidth = 1
}

/** 绘制桌面：桌面板、木纹与两条桌腿。 */
function drawTable(ctx: CanvasRenderingContext2D): void {
  const slabH = 14
  // 桌腿。
  ctx.fillStyle = '#3a2c22'
  ctx.fillRect(TABLE_L + 20, TABLE_Y + slabH, 12, 280 - TABLE_Y - slabH)
  ctx.fillRect(TABLE_R - 32, TABLE_Y + slabH, 12, 280 - TABLE_Y - slabH)
  // 桌面板。
  roundRectPath(ctx, TABLE_L - 6, TABLE_Y, TABLE_R - TABLE_L + 12, slabH, 3)
  ctx.fillStyle = '#6b4a2f'
  ctx.fill()
  ctx.fillStyle = 'rgba(255,220,170,0.22)'
  ctx.fillRect(TABLE_L - 4, TABLE_Y + 1, TABLE_R - TABLE_L + 8, 2)
  // 木纹。
  ctx.fillStyle = 'rgba(40,24,12,0.35)'
  for (let x = TABLE_L + 10; x < TABLE_R - 10; x += 48) ctx.fillRect(x, TABLE_Y + 7, 28, 1)
  // 桌面下方的阴影。
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.fillRect(TABLE_L - 6, TABLE_Y + slabH, TABLE_R - TABLE_L + 12, 3)
}

/** 绘制牌堆中尚未砸出的牌（按 stackIdx 奇偶错位，显出层叠）。 */
function drawStack(ctx: CanvasRenderingContext2D, card: Card): void {
  const ox = (card.stackIdx % 2) * 2 - 1
  const x = card.x - CARD_W / 2 + ox
  const y = card.y - CARD_H / 2
  drawCardPattern(ctx, x, y, CARD_W, CARD_H, false)
  ctx.fillStyle = 'rgba(255,255,255,0.16)'
  ctx.fillRect(x + 2, y, CARD_W - 4, 1)
}

/** 绘制飞行中的牌：绕中心旋转的矩形，按当前朝向切换正反面图案。 */
function drawAirCard(ctx: CanvasRenderingContext2D, card: Card): void {
  const faceUp = Math.cos(card.rot) < 0
  ctx.save()
  ctx.translate(card.x, card.y)
  ctx.rotate(card.rot)
  drawCardPattern(ctx, -CARD_W / 2, -AIR_CARD_H / 2, CARD_W, AIR_CARD_H, faceUp)
  ctx.restore()
}

/** 绘制已落定的牌：正面朝上的赢得牌发金光，背面牌保持深色薄片。 */
function drawLandedCard(ctx: CanvasRenderingContext2D, card: Card): void {
  const x = card.x - CARD_W / 2
  const y = card.y - CARD_H / 2
  if (card.state === 'won') {
    glow(ctx, THEME.gold, 8)
    drawCardPattern(ctx, x, y, CARD_W, CARD_H, true)
    noGlow(ctx)
    return
  }
  drawCardPattern(ctx, x, y, CARD_W, CARD_H, false)
}

/** 绘制砸牌器：桌面投影随高度变化，盘体带高光与边环，下落时留残影。 */
function drawSlammer(ctx: CanvasRenderingContext2D, state: PogsState, phase: RenderPhase): void {
  const sx = state.slammer.x
  const sy = state.slammer.y
  const height = Math.max(0, TABLE_Y - SLAM_R - sy)
  const ratio = Math.min(1, height / SLAM_HOVER)
  // 投影：越高越小越淡。
  ctx.fillStyle = 'rgba(0,0,0,' + (0.38 * (1 - ratio * 0.7)).toFixed(2) + ')'
  ctx.beginPath()
  ctx.ellipse(sx, TABLE_Y + 2, 10 + 8 * (1 - ratio), 3, 0, 0, Math.PI * 2)
  ctx.fill()
  if (phase === 'drop') {
    // 下落残影。
    ctx.globalAlpha = 0.25
    ctx.fillStyle = '#c9ccd8'
    ctx.beginPath()
    ctx.ellipse(sx, sy - 28, SLAM_R + 2, SLAM_R * 0.45, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 1
  }
  // 盘体：厚重金属圆片（侧视为扁椭圆）。
  const body = ctx.createLinearGradient(0, sy - SLAM_R / 2, 0, sy + SLAM_R / 2)
  body.addColorStop(0, '#e8eaf2')
  body.addColorStop(0.5, '#9ea3b8')
  body.addColorStop(1, '#5c6075')
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.ellipse(sx, sy, SLAM_R + 1, SLAM_R * 0.5, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = accent(0)
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.beginPath()
  ctx.ellipse(sx - 3, sy - 2, SLAM_R * 0.5, SLAM_R * 0.16, 0, 0, Math.PI * 2)
  ctx.fill()
  // 蓄力时盘体随力量泛红并发光。
  if (phase === 'charge' && state.slammer.power > 0) {
    glow(ctx, '#f7768e', 6 + 10 * state.slammer.power)
    ctx.strokeStyle = 'rgba(247,118,142,' + (0.35 + 0.5 * state.slammer.power).toFixed(2) + ')'
    ctx.beginPath()
    ctx.ellipse(sx, sy, SLAM_R + 3, SLAM_R * 0.6, 0, 0, Math.PI * 2)
    ctx.stroke()
    noGlow(ctx)
  }
}

/** 绘制瞄准虚线（从砸牌器底部到桌面），仅 aim / charge 阶段。 */
function drawAimGuide(ctx: CanvasRenderingContext2D, state: PogsState): void {
  ctx.setLineDash([4, 4])
  ctx.strokeStyle = 'rgba(226,226,238,0.35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(state.slammer.x, state.slammer.y + SLAM_R * 0.6)
  ctx.lineTo(state.slammer.x, TABLE_Y - 1)
  ctx.stroke()
  ctx.setLineDash([])
}

/** 顶部 HUD：回合、赢得、剩余砸击、右锚风力与右锚得分（同带净距 >= 20px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: PogsState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 31
  const total = state.cards.length
  const won = state.cards.filter((c) => c.state === 'won').length
  hudPair(ctx, 24, y, '回合', state.round + '/' + ROUNDS.length, 'left', THEME.text)
  hudPair(ctx, 120, y, '赢得', won + '/' + total, 'left', THEME.gold)
  hudPair(ctx, 210, y, '剩余砸击', String(state.slamsLeft), 'left',
    state.slamsLeft <= 1 ? THEME.bad : THEME.text)
  hudPair(ctx, 380, y, '得分', String(state.score), 'right', THEME.text)
  const windColor = state.wind === 0 ? THEME.textMuted : accent(5)
  hudPair(ctx, 500, y, '风力', windText(state.wind), 'right', windColor)
}

/** 风力文案：无风或带方向的加速度数值。 */
function windText(wind: number): string {
  if (wind === 0) return '无风'
  return (wind > 0 ? '→ ' : '← ') + Math.round(Math.abs(wind))
}

/** 回合结算横幅（短暂显示在场景顶部空白带）。 */
function drawBanner(ctx: CanvasRenderingContext2D, banner: Banner): void {
  roundRectPath(ctx, BANNER_RECT.x, BANNER_RECT.y, BANNER_RECT.w, BANNER_RECT.h, 8)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.font = '600 14px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText(banner.text, BANNER_RECT.x + BANNER_RECT.w / 2 - 60, BANNER_RECT.y + 19)
  ctx.fillStyle = THEME.gold
  ctx.fillText(banner.sub, BANNER_RECT.x + BANNER_RECT.w / 2 + 80, BANNER_RECT.y + 19)
}

/** 底部状态栏：力量条与甜区、右锚动态提示、阵风箭头与通知、右锚快捷键。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: PogsState, phase: RenderPhase): void {
  drawCard(ctx, STATUS_RECT, 8)
  // 第一行：力量条。
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('力量', STATUS_RECT.x + 12, POWER_RECT.y + POWER_RECT.h - 1)
  roundRectPath(ctx, POWER_RECT.x, POWER_RECT.y, POWER_RECT.w, POWER_RECT.h, 4)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  const [lo, hi] = sweetBand(state.round)
  // 甜区标记。
  roundRectPath(
    ctx, POWER_RECT.x + POWER_RECT.w * lo, POWER_RECT.y + 1,
    Math.max(3, POWER_RECT.w * (hi - lo)), POWER_RECT.h - 2, 3,
  )
  ctx.fillStyle = 'rgba(224,175,104,0.32)'
  ctx.fill()
  const power = phase === 'charge' ? state.slammer.power : 0
  if (power > 0) {
    roundRectPath(ctx, POWER_RECT.x, POWER_RECT.y, Math.max(4, POWER_RECT.w * power), POWER_RECT.h, 4)
    ctx.fillStyle = power >= lo && power <= hi ? THEME.gold : accent(0)
    ctx.fill()
  }
  ctx.strokeStyle = THEME.panelEdge
  roundRectPath(ctx, POWER_RECT.x, POWER_RECT.y, POWER_RECT.w, POWER_RECT.h, 4)
  ctx.stroke()
  // 右锚动态提示（限宽 250，与力量条末端净距 >= 30px）。
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.text
  ctx.fillText(hintFor(phase, state), STATUS_RECT.x + STATUS_RECT.w - 12, POWER_RECT.y + POWER_RECT.h - 1, 250)

  // 第二行：阵风箭头 + 通知，右锚快捷键。
  const rowY = 326
  ctx.strokeStyle = state.wind === 0 ? THEME.panelEdge : accent(5)
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(WIND_CX - WIND_MAX_LEN, rowY)
  ctx.lineTo(WIND_CX + WIND_MAX_LEN, rowY)
  ctx.globalAlpha = 0.35
  ctx.stroke()
  ctx.globalAlpha = 1
  if (state.wind !== 0) {
    const len = 8 + WIND_MAX_LEN * Math.min(1, Math.abs(state.wind) / WIND_MAX)
    const dir = state.wind > 0 ? 1 : -1
    const tipX = WIND_CX + dir * len
    ctx.beginPath()
    ctx.moveTo(WIND_CX, rowY)
    ctx.lineTo(tipX, rowY)
    ctx.moveTo(tipX - dir * 5, rowY - 4)
    ctx.lineTo(tipX, rowY)
    ctx.lineTo(tipX - dir * 5, rowY + 4)
    ctx.stroke()
  }
  ctx.lineWidth = 1
  ctx.font = '500 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.wind === 0 ? THEME.textMuted : accent(5)
  ctx.fillText(
    state.wind === 0 ? '无风' : '阵风 ' + (state.wind > 0 ? '向右' : '向左') + ' · 砸在风来一侧让牌逆风飞',
    WIND_CX + WIND_MAX_LEN + 14, rowY + 4, 230,
  )
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('P 暂停 · R 重开 · H 说明', STATUS_RECT.x + STATUS_RECT.w - 12, rowY + 4)
}

/** 各阶段的右锚动态提示。 */
function hintFor(phase: RenderPhase, state: PogsState): string {
  if (phase === 'aim') return '移动鼠标瞄准 · 按住左键蓄力'
  if (phase === 'charge') return '松手砸下！金色区间最易翻正'
  if (phase === 'drop') return '砸下！'
  if (phase === 'scatter') return '洋画翻飞中…'
  if (phase === 'paused') return '已暂停'
  if (phase === 'win') return '五回合全部完成！'
  if (state.slamsLeft <= 0) return '砸击次数用完'
  return '本回合结束'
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
  ctx.fillText(HELP_LINES[0]!, VIEW_W / 2, HELP_PANEL.y + 30)

  ctx.textAlign = 'left'
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 52 + i * 21, HELP_PANEL.w - 48)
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
 * 渲染拍洋画完整一帧。
 * 绘制顺序：背景 → HUD → 桌面 → 牌堆 / 飞行 / 落定的牌 → 砸牌器与瞄准线 →
 * 回合横幅 → 底部状态栏 → 粒子 → 按显式阶段分支（aim / charge / drop /
 * scatter / win / over / paused）绘制遮罩 → 最末尾绘制帮助面板与「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export function renderPogs(ctx: CanvasRenderingContext2D, state: PogsState, view: PogsView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawTable(ctx)

  const phase = resolveRenderPhase(state, view)
  for (const card of state.cards) {
    if (card.state === 'air') drawAirCard(ctx, card)
  }
  for (const card of state.cards) {
    if (card.state === 'won' || card.state === 'down') drawLandedCard(ctx, card)
  }
  for (const card of state.cards) {
    if (card.state === 'stack') drawStack(ctx, card)
  }
  if (phase === 'aim' || phase === 'charge') drawAimGuide(ctx, state)
  if (!state.over) drawSlammer(ctx, state, phase)

  if (view.banner !== null && !view.helpOpen) drawBanner(ctx, view.banner)
  drawStatusBar(ctx, state, phase)
  view.particles.tick(ctx, view.dtMs)

  // 显式状态渲染分派：每个对局阶段独立分支。
  if (phase === 'aim') {
    // 瞄准中：完整显示盘面，无遮罩。
  } else if (phase === 'charge') {
    // 蓄力中：力量条摆动，盘体泛红。
  } else if (phase === 'drop') {
    // 下落中：盘体残影。
  } else if (phase === 'scatter') {
    // 翻飞中：牌旋转落定。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续 · R 重开')
  } else if (phase === 'win') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H, '五回合全部通关',
      '共赢得 ' + totalWon(state) + ' 张 · 总分 ' + state.score + ' · 点击或按 R 再来一轮',
      THEME.gold,
    )
  } else if (phase === 'over') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H, '砸击机会用完',
      '止步第 ' + state.round + ' 回合 · 总分 ' + state.score + ' · 点击或按 R 再来一轮',
      THEME.bad,
    )
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}

/** 已结算回合的赢得总数。 */
function totalWon(state: PogsState): number {
  let sum = 0
  for (const r of state.rounds) sum += r.won
  return sum
}
