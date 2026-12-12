/**
 * 气象台纯画布渲染函数：只读状态绘制顶部 HUD、规则/通知带、俯视县区气象图、
 * 冷暖锋符号与明日虚线投影、底部五类天气瓦片与预报按钮、状态遮罩与帮助面板。
 * 无任何模块级可变状态，显式按 playing / paused / over / win 分支调度，
 * 60×24「说明」按钮与帮助面板在函数最末尾绘制，确保始终位于最顶层。
 */
import {
  COLD_BAND,
  SCENARIO_COUNT,
  VIEW_H,
  VIEW_W,
  WARM_BAND_AHEAD,
  WARM_BAND_BEHIND,
  WEATHER_TILES,
  accuracyPercent,
  countPlacedTiles,
  frontNormal,
  projectFronts,
  type County,
  type Front,
  type TurnCountyResult,
  type WeatherFrontState,
  type WeatherTile,
} from './engine.ts'
import {
  THEME,
  accent,
  drawBackground,
  drawOverlay,
  glow,
  noGlow,
  roundRectPath,
  type ParticleSystem,
} from '../theme.ts'

/** 逻辑坐标矩形定义（用于绘制与点击命中统一）。 */
export interface UiRect {
  /** 左上角横坐标。 */
  x: number
  /** 左上角纵坐标。 */
  y: number
  /** 宽度。 */
  w: number
  /** 高度。 */
  h: number
}

/** 渲染层额外状态与可选粒子注入。 */
export interface RenderOptions {
  /** 当前选中的天气瓦片画笔。 */
  selectedTile: WeatherTile
  /** 鼠标悬停的县区下标（-1 表示无悬停）。 */
  hoverCounty: number
  /** 游戏是否处于暂停状态。 */
  paused: boolean
  /** 帮助说明面板是否展开。 */
  helpOpen: boolean
  /** 可选粒子系统（绘制于棋盘之后、状态遮罩之前）。 */
  particles?: ParticleSystem
  /** 本帧粒子推进毫秒数。 */
  dtMs?: number
}

/** 县区网格像素布局参数。 */
export interface GridLayout {
  /** 网格左上角像素横坐标。 */
  originX: number
  /** 网格左上角像素纵坐标。 */
  originY: number
  /** 单个县区卡片宽。 */
  cellW: number
  /** 单个县区卡片高。 */
  cellH: number
  /** 相邻县区卡片间距。 */
  gap: number
  /** 整张网格总宽。 */
  gridW: number
  /** 整张网格总高。 */
  gridH: number
}

/** 显式渲染模式枚举。 */
type RenderMode = 'playing' | 'paused' | 'over' | 'win'

/** 全部常驻 UI 与模态帮助面板矩形表（常驻矩形两两互不重叠）。 */
export const UI_RECTS = {
  scenario: { x: 16, y: 10, w: 190, h: 28 },
  turn: { x: 218, y: 10, w: 118, h: 28 },
  score: { x: 348, y: 10, w: 124, h: 28 },
  misses: { x: 484, y: 10, w: 132, h: 28 },
  filled: { x: 628, y: 10, w: 132, h: 28 },
  accuracy: { x: 772, y: 10, w: 104, h: 28 },
  help: { x: 888, y: 12, w: 60, h: 24 },
  legend: { x: 16, y: 46, w: 928, h: 26 },
  mapFrame: { x: 16, y: 82, w: 928, h: 416 },
  tileSunny: { x: 16, y: 512, w: 112, h: 48 },
  tileCloudy: { x: 138, y: 512, w: 112, h: 48 },
  tileRain: { x: 260, y: 512, w: 112, h: 48 },
  tileStorm: { x: 382, y: 512, w: 112, h: 48 },
  tileSnow: { x: 504, y: 512, w: 112, h: 48 },
  clearBtn: { x: 632, y: 512, w: 100, h: 48 },
  forecastBtn: { x: 748, y: 512, w: 196, h: 48 },
  helpPanel: { x: 170, y: 88, w: 620, h: 396 },
} as const

/** 地图框内边距（像素）。 */
const MAP_PAD = 12
/** 县区卡片之间的固定间隙（像素，确保相邻格内文字净距 ≥ 26px）。 */
const CELL_GAP = 6
/** 县区卡片内左右文字缩进（像素）。 */
const CELL_TEXT_PAD = 10

/** 天气瓦片显示配置（图标、中文短名、主题色与半透明填充）。 */
interface TileVisual {
  /** 快捷键数字。 */
  keyLabel: string
  /** 简短图标符号。 */
  icon: string
  /** 中文短名。 */
  label: string
  /** 主色。 */
  color: string
  /** 填充底色。 */
  fill: string
  /** 对应底部按钮矩形。 */
  rect: UiRect
}

/** 五种天气瓦片的视觉映射表。 */
const TILE_VISUALS: Record<WeatherTile, TileVisual> = {
  sunny: {
    keyLabel: '1',
    icon: '☀',
    label: '晴',
    color: THEME.gold,
    fill: 'rgba(224,175,104,0.20)',
    rect: UI_RECTS.tileSunny,
  },
  cloudy: {
    keyLabel: '2',
    icon: '☁',
    label: '阴',
    color: '#c0caf5',
    fill: 'rgba(192,202,245,0.18)',
    rect: UI_RECTS.tileCloudy,
  },
  rain: {
    keyLabel: '3',
    icon: '🌧',
    label: '雨',
    color: accent(0),
    fill: 'rgba(122,162,247,0.24)',
    rect: UI_RECTS.tileRain,
  },
  thunderstorm: {
    keyLabel: '4',
    icon: '⛈',
    label: '雷暴',
    color: accent(1),
    fill: 'rgba(187,154,247,0.26)',
    rect: UI_RECTS.tileStorm,
  },
  snow: {
    keyLabel: '5',
    icon: '❄',
    label: '雪',
    color: accent(5),
    fill: 'rgba(125,207,255,0.26)',
    rect: UI_RECTS.tileSnow,
  },
}

/** 帮助面板说明正文（7 行，≤ 8 行，15px 字号）。 */
const HELP_LINES: readonly string[] = [
  '目标：根据冷暖锋明日虚线位置预测各县天气，通关 5 个气象场景。',
  '蓝冷锋（三角）后方首轮为雷暴，次轮转晴；过冷空气区（❄冷）降雪。',
  '红暖锋（半圆）沿线及锋前带持续稳雨；冷暖锋之间的暖区为阴天。',
  '位于冷锋与暖锋前沿之外的县区保持晴天；箭头指向明日推进终点。',
  '选底部天气瓦片或按 1-5，点击/拖拽县区填报，右键循环切换瓦片。',
  '点「发布预报」或按空格推进回合；全对额外加分，失误超上限判负。',
  'R 重开整局 · P 暂停 · H 或右上角「说明」随时开关本帮助面板。',
]

/**
 * 点是否在指定矩形内。
 * @param r - 目标矩形。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 是否命中。
 */
export function hitRect(r: UiRect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
}

/**
 * 返回右上角 60×24「说明」按钮的逻辑坐标矩形。
 * @returns 按钮矩形。
 */
export function helpBtnRect(): UiRect {
  return UI_RECTS.help
}

/**
 * 命中测试底部五个天气瓦片按钮。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 命中的天气瓦片种类，未命中返回 null。
 */
export function tileButtonAt(x: number, y: number): WeatherTile | null {
  for (const tile of WEATHER_TILES) {
    if (hitRect(TILE_VISUALS[tile].rect, x, y)) return tile
  }
  return null
}

/**
 * 计算当前场景县区网格的像素布局。
 * @param cols - 网格列数。
 * @param rows - 网格行数。
 * @returns 网格像素布局。
 */
export function computeGridLayout(cols: number, rows: number): GridLayout {
  const innerW = UI_RECTS.mapFrame.w - MAP_PAD * 2
  const innerH = UI_RECTS.mapFrame.h - MAP_PAD * 2
  const cellW = Math.floor((innerW - CELL_GAP * (cols - 1)) / cols)
  const cellH = Math.floor((innerH - CELL_GAP * (rows - 1)) / rows)
  const gridW = cellW * cols + CELL_GAP * (cols - 1)
  const gridH = cellH * rows + CELL_GAP * (rows - 1)
  return {
    originX: UI_RECTS.mapFrame.x + MAP_PAD + Math.floor((innerW - gridW) / 2),
    originY: UI_RECTS.mapFrame.y + MAP_PAD + Math.floor((innerH - gridH) / 2),
    cellW,
    cellH,
    gap: CELL_GAP,
    gridW,
    gridH,
  }
}

/** 将网格连续坐标映射为逻辑像素坐标（使县区中心与卡片像素中心完全重合）。 */
function gridToPixel(layout: GridLayout, gx: number, gy: number): { x: number, y: number } {
  const pitchX = layout.cellW + layout.gap
  const pitchY = layout.cellH + layout.gap
  return {
    x: layout.originX + gx * pitchX - layout.gap / 2,
    y: layout.originY + gy * pitchY - layout.gap / 2,
  }
}

/**
 * 命中测试县区网格。
 * @param state - 当前气象台状态。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 命中的县区下标，未命中返回 -1。
 */
export function countyAt(state: WeatherFrontState, x: number, y: number): number {
  const layout = computeGridLayout(state.cols, state.rows)
  const pitchX = layout.cellW + layout.gap
  const pitchY = layout.cellH + layout.gap
  for (let i = 0; i < state.counties.length; i += 1) {
    const c = state.counties[i]!
    const rx = layout.originX + c.col * pitchX
    const ry = layout.originY + c.row * pitchY
    if (x >= rx && x <= rx + layout.cellW && y >= ry && y <= ry + layout.cellH) {
      return c.id
    }
  }
  return -1
}

/**
 * 获取指定县区卡片的逻辑像素中心点（粒子特效定位用）。
 * @param state - 当前气象台状态。
 * @param countyId - 县区编号。
 * @returns 像素中心坐标。
 */
export function countyCenter(state: WeatherFrontState, countyId: number): { x: number, y: number } {
  const county = state.counties[countyId]
  const layout = computeGridLayout(state.cols, state.rows)
  if (county === undefined) {
    return {
      x: layout.originX + layout.gridW / 2,
      y: layout.originY + layout.gridH / 2,
    }
  }
  return gridToPixel(layout, county.x, county.y)
}

/** 推导当前帧显式渲染分支。 */
function resolveRenderMode(state: WeatherFrontState, paused: boolean): RenderMode {
  if (state.over && state.won) return 'win'
  if (state.over) return 'over'
  if (paused) return 'paused'
  return 'playing'
}

/** 绘制通用圆角卡片底板。 */
function drawCard(
  ctx: CanvasRenderingContext2D,
  r: UiRect,
  fill = 'rgba(30,30,42,0.92)',
  edge: string = THEME.panelEdge,
  radius = 7,
): void {
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = edge
  ctx.lineWidth = 1
  ctx.stroke()
}

/** 绘制顶部 HUD（各动态值右锚定或固定宽居中，相邻文本净距 ≥ 40px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: WeatherFrontState): void {
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textBaseline = 'alphabetic'

  // 1. 场景名称卡片（固定宽居中）。
  const scR = UI_RECTS.scenario
  drawCard(ctx, scR)
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.text
  ctx.fillText(
    '第 ' + (state.level + 1) + '/' + SCENARIO_COUNT + ' 关 · ' + state.scenarioName,
    scR.x + scR.w / 2,
    29,
  )

  // 2. 回合卡片（右锚定）。
  const tuR = UI_RECTS.turn
  drawCard(ctx, tuR)
  ctx.textAlign = 'right'
  ctx.fillStyle = accent(5)
  const displayTurn = Math.min(state.turn + 1, state.maxTurns)
  ctx.fillText('回合 ' + displayTurn + '/' + state.maxTurns, tuR.x + tuR.w - 10, 29)

  // 3. 得分卡片（右锚定）。
  const ptR = UI_RECTS.score
  drawCard(ctx, ptR)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.gold
  ctx.fillText('得分 ' + state.score, ptR.x + ptR.w - 10, 29)

  // 4. 失误卡片（右锚定）。
  const msR = UI_RECTS.misses
  const missDanger = state.misses >= Math.max(1, state.maxMisses - 4)
  drawCard(ctx, msR, 'rgba(30,30,42,0.92)', missDanger ? THEME.bad : THEME.panelEdge)
  ctx.textAlign = 'right'
  ctx.fillStyle = missDanger ? THEME.bad : THEME.text
  ctx.fillText('失误 ' + state.misses + '/' + state.maxMisses, msR.x + msR.w - 10, 29)

  // 5. 已填报县区进度（右锚定）。
  const flR = UI_RECTS.filled
  const placed = countPlacedTiles(state)
  const allFilled = placed === state.counties.length && state.counties.length > 0
  drawCard(ctx, flR, 'rgba(30,30,42,0.92)', allFilled ? THEME.good : THEME.panelEdge)
  ctx.textAlign = 'right'
  ctx.fillStyle = allFilled ? THEME.good : THEME.text
  ctx.fillText('已填 ' + placed + '/' + state.counties.length, flR.x + flR.w - 10, 29)

  // 6. 准度卡片（右锚定）。
  const acR = UI_RECTS.accuracy
  const acc = accuracyPercent(state)
  drawCard(ctx, acR)
  ctx.textAlign = 'right'
  ctx.fillStyle = acc >= 80 ? THEME.good : acc >= 55 ? THEME.gold : THEME.bad
  ctx.fillText('准度 ' + acc + '%', acR.x + acR.w - 10, 29)
}

/** 绘制规则图例与瞬时过关/结算通知带。 */
function drawLegendBar(ctx: CanvasRenderingContext2D, state: WeatherFrontState): void {
  const r = UI_RECTS.legend
  const hasNotice = state.noticeText !== null && state.noticeTimer > 0
  drawCard(
    ctx,
    r,
    hasNotice ? 'rgba(36,44,58,0.95)' : 'rgba(26,28,40,0.88)',
    hasNotice ? THEME.gold : THEME.panelEdge,
    6,
  )
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textBaseline = 'alphabetic'
  if (hasNotice && state.noticeText !== null) {
    ctx.textAlign = 'center'
    ctx.fillStyle = THEME.gold
    ctx.fillText(state.noticeText, r.x + r.w / 2, r.y + 17)
    return
  }
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText(
    '蓝冷锋后: 雷暴→转晴(❄冷降雪) · 红暖锋沿侧: 稳雨 · 暖区: 阴 · 双锋前: 晴',
    r.x + 12,
    r.y + 17,
  )
  ctx.textAlign = 'right'
  ctx.fillStyle = accent(5)
  ctx.fillText('虚线=明日锋线 · 点击或拖拽县区填报', r.x + r.w - 12, r.y + 17)
}

/** 绘制单条锋面影响的半透明气象带（精确在网格坐标系内构造再映射像素）。 */
function drawFrontBand(
  ctx: CanvasRenderingContext2D,
  layout: GridLayout,
  front: Front,
  dMin: number,
  dMax: number,
  fill: string,
): void {
  const n = frontNormal(front)
  const span = 14
  const p1 = gridToPixel(layout, front.x + dMin * n.nx - span * n.ny, front.y + dMin * n.ny + span * n.nx)
  const p2 = gridToPixel(layout, front.x + dMax * n.nx - span * n.ny, front.y + dMax * n.ny + span * n.nx)
  const p3 = gridToPixel(layout, front.x + dMax * n.nx + span * n.ny, front.y + dMax * n.ny - span * n.nx)
  const p4 = gridToPixel(layout, front.x + dMin * n.nx + span * n.ny, front.y + dMin * n.ny - span * n.nx)
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.moveTo(p1.x, p1.y)
  ctx.lineTo(p2.x, p2.y)
  ctx.lineTo(p3.x, p3.y)
  ctx.lineTo(p4.x, p4.y)
  ctx.closePath()
  ctx.fill()
}

/** 绘制单条锋线（含蓝冷锋三角或红暖锋半圆符号，支持今日实线与明日虚线）。 */
function drawFrontLine(
  ctx: CanvasRenderingContext2D,
  layout: GridLayout,
  front: Front,
  projected: boolean,
  timeSec: number,
): void {
  const n = frontNormal(front)
  const span = 12
  const pA = gridToPixel(layout, front.x - span * n.ny, front.y + span * n.nx)
  const pB = gridToPixel(layout, front.x + span * n.ny, front.y - span * n.nx)
  const anchorPx = gridToPixel(layout, front.x, front.y)
  const aheadPx = gridToPixel(layout, front.x + n.nx, front.y + n.ny)

  // 计算像素空间中的锋线切向与推进侧法向，防止非等比格子扭曲三角与半圆。
  const ldx = pB.x - pA.x
  const ldy = pB.y - pA.y
  const lLen = Math.hypot(ldx, ldy)
  if (lLen < 1e-4) return
  const tx = ldx / lLen
  const ty = ldy / lLen
  let pnx = -ty
  let pny = tx
  if ((aheadPx.x - anchorPx.x) * pnx + (aheadPx.y - anchorPx.y) * pny < 0) {
    pnx = -pnx
    pny = -pny
  }

  const isCold = front.kind === 'cold'
  const mainColor = isCold
    ? (projected ? 'rgba(125,207,255,0.82)' : '#54a9ff')
    : (projected ? 'rgba(247,118,142,0.82)' : '#f7768e')

  ctx.save()
  if (!projected) glow(ctx, mainColor, 8)
  ctx.strokeStyle = mainColor
  ctx.lineWidth = projected ? 2 : 3
  if (projected) ctx.setLineDash([8, 6])
  ctx.beginPath()
  ctx.moveTo(pA.x, pA.y)
  ctx.lineTo(pB.x, pB.y)
  ctx.stroke()
  ctx.setLineDash([])
  noGlow(ctx)

  // 沿锋线布置经典气象符号：冷锋三角、暖锋半圆。
  const spacing = projected ? 44 : 38
  const drift = projected ? 0 : (timeSec * 12) % spacing
  const halfBase = projected ? 5.5 : 7
  const height = projected ? 7.5 : 10
  const radius = projected ? 5.5 : 7
  ctx.fillStyle = mainColor
  ctx.strokeStyle = mainColor
  ctx.lineWidth = 1.5
  for (let d = drift; d < lLen; d += spacing) {
    const sx = pA.x + tx * d
    const sy = pA.y + ty * d
    if (isCold) {
      ctx.beginPath()
      ctx.moveTo(sx - tx * halfBase, sy - ty * halfBase)
      ctx.lineTo(sx + tx * halfBase, sy + ty * halfBase)
      ctx.lineTo(sx + pnx * height, sy + pny * height)
      ctx.closePath()
      if (projected) ctx.stroke()
      else ctx.fill()
    } else {
      const baseAngle = Math.atan2(ty, tx)
      const cross = tx * pny - ty * pnx
      ctx.beginPath()
      ctx.arc(sx, sy, radius, baseAngle, baseAngle + Math.PI, cross < 0)
      ctx.closePath()
      if (projected) ctx.stroke()
      else ctx.fill()
    }
  }
  ctx.restore()
}

/** 绘制从今日锋线指向明日投影线的速度箭头（直观展示航向与速度）。 */
function drawFrontVelocityArrow(
  ctx: CanvasRenderingContext2D,
  layout: GridLayout,
  front: Front,
  rows: number,
): void {
  const n = frontNormal(front)
  const targetY = rows * 0.5
  // 将箭头起点平移到锋线上最靠近地图垂直中线的位置。
  let startGx = front.x
  let startGy = front.y
  if (Math.abs(n.nx) > 0.25) {
    const s = (targetY - front.y) / n.nx
    startGx = front.x - s * n.ny
    startGy = targetY
  }
  const p0 = gridToPixel(layout, startGx, startGy)
  const p1 = gridToPixel(layout, startGx + front.vx, startGy + front.vy)
  const dx = p1.x - p0.x
  const dy = p1.y - p0.y
  const len = Math.hypot(dx, dy)
  if (len < 6) return
  const ux = dx / len
  const uy = dy / len
  const color = front.kind === 'cold' ? '#7dcfff' : '#ff9e64'

  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 2.2
  ctx.beginPath()
  ctx.moveTo(p0.x, p0.y)
  ctx.lineTo(p1.x - ux * 6, p1.y - uy * 6)
  ctx.stroke()
  // 箭头头部。
  ctx.beginPath()
  ctx.moveTo(p1.x, p1.y)
  ctx.lineTo(p1.x - ux * 11 - uy * 5.5, p1.y - uy * 11 + ux * 5.5)
  ctx.lineTo(p1.x - ux * 11 + uy * 5.5, p1.y - uy * 11 - ux * 5.5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** 绘制单个县区卡片（顶部名称与冷区/过锋标识、居中天气瓦片、底部瞬时结算反馈）。 */
function drawCountyCell(
  ctx: CanvasRenderingContext2D,
  layout: GridLayout,
  county: County,
  placed: WeatherTile | null,
  hovered: boolean,
  result: TurnCountyResult | undefined,
  showFeedback: boolean,
): void {
  const pitchX = layout.cellW + layout.gap
  const pitchY = layout.cellH + layout.gap
  const x = layout.originX + county.col * pitchX
  const y = layout.originY + county.row * pitchY
  const w = layout.cellW
  const h = layout.cellH

  const visual = placed !== null ? TILE_VISUALS[placed] : null
  let baseFill = county.coldAir ? 'rgba(34,48,70,0.88)' : 'rgba(28,31,46,0.88)'
  if (visual !== null) baseFill = visual.fill
  let border = county.coldAir ? 'rgba(125,207,255,0.52)' : 'rgba(72,78,108,0.72)'
  if (visual !== null) border = visual.color
  if (hovered) border = THEME.text

  roundRectPath(ctx, x, y, w, h, 8)
  ctx.fillStyle = baseFill
  ctx.fill()
  ctx.strokeStyle = border
  ctx.lineWidth = hovered ? 2 : 1.2
  ctx.stroke()

  // 顶部行：左县名、右单合集状态徽章（冷空气区 / 已过锋），净距 ≥ 56px。
  ctx.font = '600 11px system-ui, sans-serif'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText(county.name, x + CELL_TEXT_PAD, y + 16)

  let badge = ''
  let badgeColor: string = accent(5)
  if (county.coldAir && county.behindColdTurns >= 1) {
    badge = '❄冷·已过'
    badgeColor = accent(5)
  } else if (county.coldAir) {
    badge = '❄冷'
    badgeColor = accent(5)
  } else if (county.behindColdTurns >= 1) {
    badge = '已过锋'
    badgeColor = THEME.good
  }
  if (badge !== '') {
    ctx.textAlign = 'right'
    ctx.fillStyle = badgeColor
    ctx.fillText(badge, x + w - CELL_TEXT_PAD, y + 16)
  }

  // 中部行：已放天气瓦片或待填提示。
  const midY = y + Math.round(h * 0.57)
  ctx.textAlign = 'center'
  if (visual !== null) {
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.fillStyle = visual.color
    ctx.fillText(visual.icon + ' ' + visual.label, x + w / 2, midY)
  } else {
    ctx.font = '600 12px system-ui, sans-serif'
    ctx.fillStyle = 'rgba(226,226,238,0.32)'
    ctx.fillText('待填报', x + w / 2, midY)
  }

  // 底部反馈行（刚结算完一回合时显示上轮命中/实况）。
  if (showFeedback && result !== undefined) {
    const actualVis = TILE_VISUALS[result.actual]
    ctx.font = '600 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = result.correct ? THEME.good : THEME.bad
    const fbText = result.correct ? '✓ 命中' : '✗ 实' + actualVis.label
    ctx.fillText(fbText, x + w / 2, y + h - 7)
  }
}

/** 绘制主气象地图框、县区网格与锋面叠加层。 */
function drawWeatherMap(
  ctx: CanvasRenderingContext2D,
  state: WeatherFrontState,
  hoverCounty: number,
): void {
  const frame = UI_RECTS.mapFrame
  drawCard(ctx, frame, '#131724', THEME.panelEdge, 10)

  const layout = computeGridLayout(state.cols, state.rows)
  const innerX = frame.x + MAP_PAD
  const innerY = frame.y + MAP_PAD
  const innerW = frame.w - MAP_PAD * 2
  const innerH = frame.h - MAP_PAD * 2

  // 裁剪在地图内框中绘制背景经纬线、明日锋带底色、县区与锋线。
  ctx.save()
  roundRectPath(ctx, innerX, innerY, innerW, innerH, 6)
  ctx.clip()

  // 淡色经纬底纹。
  ctx.strokeStyle = 'rgba(122,162,247,0.08)'
  ctx.lineWidth = 1
  for (let gx = 0; gx <= state.cols; gx += 1) {
    const px = gridToPixel(layout, gx, 0).x
    ctx.beginPath()
    ctx.moveTo(px, innerY)
    ctx.lineTo(px, innerY + innerH)
    ctx.stroke()
  }
  for (let gy = 0; gy <= state.rows; gy += 1) {
    const py = gridToPixel(layout, 0, gy).y
    ctx.beginPath()
    ctx.moveTo(innerX, py)
    ctx.lineTo(innerX + innerW, py)
    ctx.stroke()
  }

  // 县区卡片。
  const showFeedback = state.feedbackTimer > 0 && state.lastResults.length === state.counties.length
  for (let i = 0; i < state.counties.length; i += 1) {
    const county = state.counties[i]!
    drawCountyCell(
      ctx,
      layout,
      county,
      state.tiles[i] ?? null,
      hoverCounty === county.id,
      showFeedback ? state.lastResults[i] : undefined,
      showFeedback,
    )
  }

  // 明日投影影响带（极淡透明层，便于直观对照锋线带边界）。
  const nextFronts = projectFronts(state.fronts)
  for (const nf of nextFronts) {
    if (nf.kind === 'cold') {
      drawFrontBand(ctx, layout, nf, -COLD_BAND, 0, 'rgba(84,169,255,0.10)')
    } else {
      drawFrontBand(ctx, layout, nf, -WARM_BAND_BEHIND, WARM_BAND_AHEAD, 'rgba(247,118,142,0.10)')
    }
  }

  // 明日虚线锋线 + 今日实线锋线 + 速度方向箭头。
  for (const nf of nextFronts) {
    drawFrontLine(ctx, layout, nf, true, state.time)
  }
  for (const f of state.fronts) {
    drawFrontLine(ctx, layout, f, false, state.time)
    drawFrontVelocityArrow(ctx, layout, f, state.rows)
  }

  ctx.restore()
}

/** 绘制底部五类天气瓦片选择器、清空按钮与「发布预报」主按钮。 */
function drawActionBar(
  ctx: CanvasRenderingContext2D,
  state: WeatherFrontState,
  selectedTile: WeatherTile,
): void {
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'

  for (const tile of WEATHER_TILES) {
    const vis = TILE_VISUALS[tile]
    const active = tile === selectedTile
    const r = vis.rect
    if (active) glow(ctx, vis.color, 10)
    drawCard(
      ctx,
      r,
      active ? vis.fill : 'rgba(28,30,44,0.92)',
      active ? vis.color : THEME.panelEdge,
      8,
    )
    noGlow(ctx)
    ctx.font = active ? 'bold 15px system-ui, sans-serif' : '600 14px system-ui, sans-serif'
    ctx.fillStyle = active ? vis.color : THEME.text
    ctx.fillText(vis.keyLabel + ' ' + vis.icon + ' ' + vis.label, r.x + r.w / 2, r.y + 30)
  }

  // 清空本轮按钮。
  const clR = UI_RECTS.clearBtn
  drawCard(ctx, clR, 'rgba(34,34,50,0.92)', THEME.panelEdge, 8)
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('清空本轮', clR.x + clR.w / 2, clR.y + 29)

  // 发布预报主按钮。
  const fcR = UI_RECTS.forecastBtn
  const allFilled = countPlacedTiles(state) === state.counties.length && state.counties.length > 0
  const btnColor = allFilled ? THEME.good : accent(0)
  if (allFilled && !state.over) glow(ctx, THEME.good, 12)
  drawCard(
    ctx,
    fcR,
    allFilled ? 'rgba(62,118,52,0.42)' : 'rgba(52,72,126,0.45)',
    btnColor,
    8,
  )
  noGlow(ctx)
  ctx.font = 'bold 15px system-ui, sans-serif'
  ctx.fillStyle = allFilled ? '#d9f9b8' : THEME.text
  ctx.fillText('发布预报 (空格)', fcR.x + fcR.w / 2, fcR.y + 30)
}

/** 绘制右上角 60×24「说明」按钮（始终位于遮罩之上）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  const r = UI_RECTS.help
  drawCard(ctx, r, THEME.panel, helpOpen ? accent(5) : THEME.panelEdge, 6)
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = helpOpen ? accent(5) : THEME.text
  ctx.fillText('说明', r.x + r.w / 2, r.y + 16)
}

/** 绘制帮助面板（15px 正文，7 行 ≤ 8 行，位于整个渲染的最顶层）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const p = UI_RECTS.helpPanel
  roundRectPath(ctx, p.x, p.y, p.w, p.h, 12)
  ctx.fillStyle = 'rgba(22,24,36,0.97)'
  ctx.fill()
  ctx.strokeStyle = accent(5)
  ctx.lineWidth = 1.5
  ctx.stroke()

  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('气象台 · 预报规则说明', p.x + p.w / 2, p.y + 40)

  ctx.font = '600 15px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  for (let i = 0; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, p.x + 28, p.y + 82 + i * 36)
  }

  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('点击右上角「说明」或按 H 关闭，任意阶段均可查看', p.x + p.w / 2, p.y + p.h - 22)
}

/**
 * 绘制气象台完整一帧：背景 → 顶部 HUD → 图例/通知带 → 气象地图与锋面 →
 * 底部操作栏 → 粒子 → 显式状态遮罩分支 → 最末尾的「说明」按钮与帮助面板。
 * @param ctx - 已应用逻辑坐标变换的 2D 画布上下文。
 * @param state - 只读气象台游戏状态。
 * @param opts - 渲染附加选项（当前画笔、悬停格、暂停与帮助标志、粒子）。
 */
export function renderWeatherFront(
  ctx: CanvasRenderingContext2D,
  state: WeatherFrontState,
  opts: RenderOptions,
): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawLegendBar(ctx, state)
  drawWeatherMap(ctx, state, opts.hoverCounty)
  drawActionBar(ctx, state, opts.selectedTile)

  if (opts.particles !== undefined) {
    opts.particles.tick(ctx, opts.dtMs ?? 0)
  }

  // 显式按 playing / paused / over / win 四个状态分支调度遮罩层。
  const mode = resolveRenderMode(state, opts.paused)
  switch (mode) {
    case 'playing':
      break
    case 'paused':
      drawOverlay(ctx, VIEW_W, VIEW_H, '暂停', '按 P 继续预报 · 锋面已暂停推进')
      break
    case 'over':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '预报失职',
        '失误超出上限 · 总分 ' + state.score + ' · 按 R 或点击重开',
        THEME.bad,
      )
      break
    case 'win':
      drawOverlay(
        ctx,
        VIEW_W,
        VIEW_H,
        '首席预报员',
        '通关全部 5 场景 · 总分 ' + state.score + ' · 准度 ' + accuracyPercent(state) + '% · 按 R 再来一局',
        THEME.good,
      )
      break
  }

  // 说明按钮与帮助面板永远绘制在最末尾，盖在所有棋盘与状态遮罩之上。
  drawHelpButton(ctx, opts.helpOpen)
  if (opts.helpOpen) {
    drawHelpPanel(ctx)
  }
}
