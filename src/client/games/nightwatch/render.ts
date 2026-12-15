/**
 * 夜巡手电（nightwatch）纯 Canvas 渲染层：夜班货场俯视图。
 * 顶部 HUD（关卡、已抓、被盗、右锚得分）与右上角 60x24「说明」按钮；
 * 左侧 9x7 货场（地面格、墙、箱子、手电 90° 光锥、保安、小偷）；右侧
 * 上中下三联卡片（手电电量表、抓捕要领、图例）；底部状态栏。
 * 渲染末尾按显式状态分支绘制遮罩（playing / paused / clear / win / lose / help），
 * 帮助面板（15-16px，8 行）与「说明」按钮永远画在最顶层。本模块纯绘制，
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
  BATTERY_MAX,
  BATTERY_MIN_ON,
  COLS,
  CONE_RANGE,
  FINAL_LEVEL,
  LEVELS,
  ROWS,
  DIR_VEC,
  inCone,
  lightOn,
  readPhase,
  type NightwatchState,
  type Thief,
} from './engine.ts'

/** 逻辑画布宽度（px）。 */
export const VIEW_W = 720
/** 逻辑画布高度（px）。 */
export const VIEW_H = 520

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

/**
 * 全部常驻 UI 与模态帮助面板矩形表（常驻矩形两两互不重叠）。
 * 顶带：hud 16..632 x 10..44，help 644..704 x 15..39（净距 12px）。
 * 中带：site 16..520 x 54..470；battery 528..704 x 54..166；tips 528..704 x 178..340；
 * legend 528..704 x 352..470（与 site 净距 8px，彼此净距 12px）。
 * 底带：status 16..704 x 480..510（与中带净距 10px）。
 * 模态：helpPanel 70..650 x 84..436，仅 helpOpen 时绘于最顶层并遮罩全屏。
 */
export const UI_RECTS = {
  hud: { x: 16, y: 10, w: 616, h: 34 },
  help: { x: 644, y: 15, w: 60, h: 24 },
  site: { x: 16, y: 54, w: 504, h: 416 },
  battery: { x: 528, y: 54, w: 176, h: 112 },
  tips: { x: 528, y: 178, w: 176, h: 162 },
  legend: { x: 528, y: 352, w: 176, h: 118 },
  status: { x: 16, y: 480, w: 688, h: 30 },
  helpPanel: { x: 70, y: 84, w: 580, h: 352 },
} as const

/** 货场单格边长（px）。 */
const CELL = 52

/** 货场网格在画布中的几何布局。 */
export interface GridLayout {
  /** 网格左上角 x。 */
  ox: number
  /** 网格左上角 y。 */
  oy: number
  /** 单格边长（px）。 */
  cell: number
}

/** 渲染层使用的显式阶段枚举（含暂停态与帮助态）。 */
export type RenderPhase = 'playing' | 'paused' | 'clear' | 'win' | 'lose' | 'help'

/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface NightwatchView {
  /** 是否暂停。 */
  paused: boolean
  /** 帮助面板是否展开（展开时逻辑层同时冻结）。 */
  helpOpen: boolean
  /** 粒子池（抓捕与失窃特效）。 */
  particles: ParticleSystem
  /** 距上一帧毫秒数（驱动粒子与光晕脉动）。 */
  dtMs: number
  /** 累计渲染毫秒数（驱动光锥呼吸）。 */
  clockMs: number
}

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '夜巡手电 · 规则与技巧',
  '1. 目标：抓光本关全部小偷；被抓前带箱子逃走会丢 1 条命，丢 3 箱即败。',
  '2. 移动：WASD 逐格移动（不改变朝向），Q/E 顺 / 逆时针转 90°。',
  '3. 手电：朝向前方 4 格、90° 张角的光锥，被照到的小偷立刻定住。',
  '4. 抓捕：走到定住小偷的格子，或在其相邻格按空格 / 点击画面。',
  '5. 电量：开灯耗电、关灯充电；耗尽自动熄灭，充到 20% 才能再开。',
  '6. 技巧：先守住箱子密集的一侧，关灯充电时小偷会放开脚步。',
  '7. 按键：F 开关手电 · P 暂停 · R 重开 · H 或点右上「说明」开关本页。',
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
  return inside(UI_RECTS.help, x, y)
}

/**
 * 货场 9x7 网格在 site 卡片内的居中布局（固定单格 52px）。
 * @returns 网格左上角与单格尺寸。
 */
export function gridLayout(): GridLayout {
  const r = UI_RECTS.site
  return {
    ox: Math.floor(r.x + (r.w - CELL * COLS) / 2),
    oy: Math.floor(r.y + (r.h - CELL * ROWS) / 2),
    cell: CELL,
  }
}

/**
 * 某格在画布中的中心像素坐标。
 * @param x - 格列。
 * @param y - 格行。
 * @returns 格中心坐标。
 */
export function cellCenter(x: number, y: number): { px: number, py: number } {
  const lay = gridLayout()
  return { px: lay.ox + x * lay.cell + lay.cell / 2, py: lay.oy + y * lay.cell + lay.cell / 2 }
}

/**
 * 根据逻辑状态与视图标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: NightwatchState, view: NightwatchView): RenderPhase {
  if (view.helpOpen) return 'help'
  if (view.paused) return 'paused'
  const phase = readPhase(state)
  if (phase === 'clear') return 'clear'
  if (phase === 'win') return 'win'
  if (phase === 'lose') return 'lose'
  return 'playing'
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

/** 顶部 HUD：左三项 + 右锚得分（左侧各项锚点相距 >= 100px，同带净距 >= 50px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: NightwatchState): void {
  drawCard(ctx, UI_RECTS.hud, 9)
  const y = 31
  hudPair(ctx, 24, y, '关卡', state.level + '/' + FINAL_LEVEL, 'left', THEME.text)
  hudPair(ctx, 130, y, '已抓', String(state.arrested), 'left', accent(2))
  hudPair(ctx, 236, y, '被盗', String(state.stolen), 'left', state.stolen > 0 ? THEME.bad : THEME.textMuted)
  hudPair(ctx, 620, y, '得分', String(state.score), 'right', THEME.gold)
}

/** 地面单格：深色石板，稀疏网纹，被光锥照到时叠加暖色。 */
function drawFloorCell(ctx: CanvasRenderingContext2D, state: NightwatchState, x: number, y: number): void {
  const lay = gridLayout()
  const px = lay.ox + x * lay.cell
  const py = lay.oy + y * lay.cell
  roundRectPath(ctx, px + 1.5, py + 1.5, lay.cell - 3, lay.cell - 3, 5)
  ctx.fillStyle = '#171823'
  ctx.fill()
  ctx.strokeStyle = 'rgba(122,162,247,0.08)'
  ctx.stroke()
  // 边缘格是围墙内侧，略亮以示分界。
  if (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1) {
    ctx.fillStyle = 'rgba(226,226,238,0.05)'
    ctx.fill()
  }
  if (lightOn(state) && inCone(state, x, y)) {
    roundRectPath(ctx, px + 1.5, py + 1.5, lay.cell - 3, lay.cell - 3, 5)
    ctx.fillStyle = 'rgba(255,226,150,0.17)'
    ctx.fill()
  }
}

/** 墙体：带顶部高光的深灰石块。 */
function drawWall(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const lay = gridLayout()
  const px = lay.ox + x * lay.cell
  const py = lay.oy + y * lay.cell
  roundRectPath(ctx, px + 3, py + 3, lay.cell - 6, lay.cell - 6, 6)
  ctx.fillStyle = '#3b3f52'
  ctx.fill()
  ctx.fillStyle = '#565b74'
  ctx.fillRect(px + 7, py + 6, lay.cell - 14, 4)
  ctx.strokeStyle = '#23263a'
  ctx.stroke()
}

/** 货箱：棕色木箱带金色捆带与高光。 */
function drawLoot(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const c = cellCenter(x, y)
  const s = 26
  roundRectPath(ctx, c.px - s / 2, c.py - s / 2, s, s, 4)
  ctx.fillStyle = '#8b5e34'
  ctx.fill()
  ctx.strokeStyle = '#c98f4e'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(c.px - s / 2 + 3, c.py)
  ctx.lineTo(c.px + s / 2 - 3, c.py)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.fillStyle = 'rgba(255,255,255,0.18)'
  ctx.fillRect(c.px - s / 2 + 3, c.py - s / 2 + 3, s - 6, 3)
}

/** 手电光锥：以保安为顶点的 90° 楔形，径向渐变随呼吸微动。 */
function drawCone(ctx: CanvasRenderingContext2D, state: NightwatchState, view: NightwatchView): void {
  if (!lightOn(state)) return
  const g = state.guard
  const c = cellCenter(g.x, g.y)
  const f = DIR_VEC[g.dir]
  const px = -f.y
  const py = f.x
  const pulse = 0.9 + 0.1 * Math.sin(view.clockMs * 0.004)
  const reach = (CONE_RANGE + 0.5) * gridLayout().cell * pulse
  const tipX = c.px + f.x * 10
  const tipY = c.py + f.y * 10
  const gradient = ctx.createRadialGradient(tipX, tipY, 4, tipX, tipY, reach)
  gradient.addColorStop(0, 'rgba(255,236,170,0.42)')
  gradient.addColorStop(1, 'rgba(255,236,170,0.04)')
  ctx.beginPath()
  ctx.moveTo(tipX, tipY)
  ctx.lineTo(tipX + f.x * reach + px * reach, tipY + f.y * reach + py * reach)
  ctx.lineTo(tipX + f.x * reach - px * reach, tipY + f.y * reach - py * reach)
  ctx.closePath()
  ctx.fillStyle = gradient
  ctx.fill()
}

/** 小偷：潜行时的暗影；被定住时被照亮并带冰蓝描边；扛箱时背上有金箱。 */
function drawThief(ctx: CanvasRenderingContext2D, t: Thief, lit: boolean): void {
  const lay = gridLayout()
  const next = t.path[0]
  let fx = t.x
  let fy = t.y
  if (t.prog > 0 && next !== undefined) {
    fx = t.x + (next.x - t.x) * t.prog
    fy = t.y + (next.y - t.y) * t.prog
  }
  const cx = lay.ox + fx * lay.cell + lay.cell / 2
  const cy = lay.oy + fy * lay.cell + lay.cell / 2
  const alpha = lit ? 1 : 0.42
  ctx.globalAlpha = alpha
  if (t.frozen) {
    glow(ctx, 'rgba(125,207,255,0.9)', 10)
  }
  // 身体。
  ctx.beginPath()
  ctx.arc(cx, cy + 3, 11, 0, Math.PI * 2)
  ctx.fillStyle = t.frozen ? '#9fb4d8' : '#2a2d3f'
  ctx.fill()
  ctx.strokeStyle = t.frozen ? accent(5) : '#4a4f66'
  ctx.lineWidth = 2
  ctx.stroke()
  // 头与帽檐。
  ctx.beginPath()
  ctx.arc(cx, cy - 8, 7, 0, Math.PI * 2)
  ctx.fillStyle = t.frozen ? '#e6ecf7' : '#3a3e55'
  ctx.fill()
  ctx.fillRect(cx - 10, cy - 12, 20, 3)
  noGlow(ctx)
  ctx.lineWidth = 1
  if (t.carrying) {
    roundRectPath(ctx, cx + 5, cy - 4, 12, 10, 2)
    ctx.fillStyle = THEME.gold
    ctx.fill()
    ctx.strokeStyle = '#fff1c7'
    ctx.stroke()
  }
  if (t.frozen) {
    ctx.font = '700 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = accent(5)
    ctx.fillText('定', cx, cy - 18)
  }
  ctx.globalAlpha = 1
}

/** 保安：蓝色圆盘 + 朝向短棒 + 手电筒。 */
function drawGuard(ctx: CanvasRenderingContext2D, state: NightwatchState): void {
  const g = state.guard
  const c = cellCenter(g.x, g.y)
  const f = DIR_VEC[g.dir]
  glow(ctx, 'rgba(122,162,247,0.8)', 12)
  ctx.beginPath()
  ctx.arc(c.px, c.py, 13, 0, Math.PI * 2)
  ctx.fillStyle = accent(0)
  ctx.fill()
  ctx.strokeStyle = '#dbe6ff'
  ctx.lineWidth = 2
  ctx.stroke()
  noGlow(ctx)
  ctx.beginPath()
  ctx.arc(c.px, c.py, 5, 0, Math.PI * 2)
  ctx.fillStyle = '#15151b'
  ctx.fill()
  ctx.strokeStyle = lightOn(state) ? '#fff3b8' : '#8a8fa8'
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(c.px + f.x * 10, c.py + f.y * 10)
  ctx.lineTo(c.px + f.x * 17, c.py + f.y * 17)
  ctx.stroke()
  ctx.lineCap = 'butt'
  ctx.lineWidth = 1
}

/** 左侧货场：地面 → 光锥 → 墙 / 箱子 → 小偷 → 保安。 */
function drawSite(ctx: CanvasRenderingContext2D, state: NightwatchState, view: NightwatchView): void {
  drawCard(ctx, UI_RECTS.site, 12)
  const lay = gridLayout()
  ctx.fillStyle = '#0d0e15'
  ctx.fillRect(lay.ox - 3, lay.oy - 3, lay.cell * COLS + 6, lay.cell * ROWS + 6)
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) drawFloorCell(ctx, state, x, y)
  }
  drawCone(ctx, state, view)
  for (const key of state.walls) drawWall(ctx, key % COLS, Math.floor(key / COLS))
  for (const l of state.loots) drawLoot(ctx, l.x, l.y)
  const lit = lightOn(state)
  for (const t of state.thieves) drawThief(ctx, t, lit && t.frozen)
  drawGuard(ctx, state)
}

/** 右上：手电电量表（标签左对齐、百分比右锚，净距 >= 100px；下方独立状态行）。 */
function drawBatteryPanel(ctx: CanvasRenderingContext2D, state: NightwatchState): void {
  const r = UI_RECTS.battery
  drawCard(ctx, r, 10)
  const g = state.guard
  const ratio = Math.max(0, Math.min(1, g.battery / BATTERY_MAX))
  const barColor = g.light ? accent(4) : (state.locked ? THEME.bad : THEME.good)

  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('手电电量', r.x + 12, r.y + 22)
  ctx.textAlign = 'right'
  ctx.fillStyle = barColor
  ctx.fillText(Math.round(g.battery) + '%', r.x + r.w - 12, r.y + 22)

  const bx = r.x + 12
  const by = r.y + 36
  const bw = r.w - 24
  const bh = 16
  roundRectPath(ctx, bx, by, bw, bh, 6)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  if (ratio > 0) {
    roundRectPath(ctx, bx, by, Math.max(6, bw * ratio), bh, 6)
    ctx.fillStyle = barColor
    ctx.fill()
  }
  // 再开灯阈值刻度。
  const markX = bx + bw * (BATTERY_MIN_ON / BATTERY_MAX)
  ctx.fillStyle = 'rgba(226,226,238,0.7)'
  ctx.fillRect(markX, by - 2, 1.5, bh + 4)
  ctx.strokeStyle = THEME.panelEdge
  roundRectPath(ctx, bx, by, bw, bh, 6)
  ctx.stroke()

  let status = '关灯充电中 · F 开灯'
  let color: string = THEME.textMuted
  if (g.light) {
    status = '开灯耗电中 · 照到即定住'
    color = accent(4)
  } else if (state.locked) {
    status = '电量耗尽 · 充到 ' + BATTERY_MIN_ON + '% 才能再开'
    color = THEME.bad
  }
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = color
  ctx.fillText(status, r.x + r.w / 2, r.y + 84, r.w - 16)
}

/** 右中：抓捕要领卡片（每条独立水平带，间距 26px，固定宽度限宽）。 */
function drawTipsPanel(ctx: CanvasRenderingContext2D, state: NightwatchState): void {
  const r = UI_RECTS.tips
  drawCard(ctx, r, 10)
  const cx = r.x + r.w / 2
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('本关敌情', cx, r.y + 22)

  const cfg = LEVELS[state.level - 1]!
  const frozen = state.thieves.filter((t) => t.frozen).length
  const carrying = state.thieves.filter((t) => t.carrying).length
  const rows: readonly [string, string][] = [
    ['小偷', state.thieves.length + ' / ' + cfg.thieves + ' 在场'],
    ['定住', frozen > 0 ? frozen + ' 人正被照亮' : '暂无'],
    ['扛箱', carrying > 0 ? carrying + ' 人正搬箱子！' : '箱子安全'],
    ['箱余', state.loots.length + ' 个'],
  ]
  ctx.textAlign = 'left'
  ctx.font = '500 13px system-ui, sans-serif'
  for (let i = 0; i < rows.length; i += 1) {
    const [label, value] = rows[i]!
    const rowY = r.y + 50 + i * 26
    ctx.fillStyle = THEME.textMuted
    ctx.fillText(label, r.x + 14, rowY)
    ctx.fillStyle = label === '扛箱' && carrying > 0 ? THEME.bad : THEME.text
    ctx.fillText(value, r.x + 60, rowY, r.w - 74)
  }
}

/** 右下：图例面板（图标 + 文字，每行独立水平带，间距 24px）。 */
function drawLegendPanel(ctx: CanvasRenderingContext2D): void {
  const r = UI_RECTS.legend
  drawCard(ctx, r, 10)
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('图例', r.x + r.w / 2, r.y + 22)

  const items: readonly [string, string][] = [
    [accent(0), '保安（你）· 手电朝向'],
    ['#9fb4d8', '被定住的小偷 · 可抓'],
    [THEME.gold, '货箱 · 被搬走扣命'],
    ['#565b74', '墙 · 挡光挡路'],
  ]
  ctx.textAlign = 'left'
  ctx.font = '500 12px system-ui, sans-serif'
  for (let i = 0; i < items.length; i += 1) {
    const [color, text] = items[i]!
    const rowY = r.y + 48 + i * 18
    roundRectPath(ctx, r.x + 16, rowY - 10, 12, 12, 3)
    ctx.fillStyle = color
    ctx.fill()
    ctx.fillStyle = THEME.textMuted
    ctx.fillText(text, r.x + 38, rowY, r.w - 50)
  }
}

/** 底部状态栏：左动态提示（固定限宽 420px）+ 右锚快捷键（净距 >= 100px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: NightwatchState): void {
  const r = UI_RECTS.status
  drawCard(ctx, r, 8)
  const y = r.y + 20
  let message = '守好货箱：用光锥定住小偷，再上前抓捕'
  let color: string = THEME.text
  const carrying = state.thieves.some((t) => t.carrying)
  if (carrying) {
    message = '有小偷扛着箱子往边缘跑！'
    color = THEME.bad
  } else if (state.locked) {
    message = '手电没电了，等它充一充'
    color = THEME.gold
  } else if (state.thieves.some((t) => t.frozen)) {
    message = '小偷被定住了：走过去或相邻按空格抓捕'
    color = accent(2)
  }
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = color
  ctx.fillText(message, r.x + 12, y, 420)
  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('F 手电 · P 暂停 · R 重开', r.x + r.w - 12, y)
}

/** 帮助覆盖面板（15-16px 大字，共 8 行；仅在 helpOpen 时绘于最顶层）。 */
function drawHelpPanel(ctx: CanvasRenderingContext2D): void {
  const r = UI_RECTS.helpPanel
  ctx.fillStyle = 'rgba(13,13,20,0.82)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 14)
  ctx.fillStyle = THEME.panel
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.lineWidth = 1

  ctx.textAlign = 'center'
  ctx.font = 'bold 16px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText(HELP_LINES[0]!, VIEW_W / 2, r.y + 34)

  ctx.textAlign = 'left'
  ctx.font = '500 15px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  for (let i = 1; i < HELP_LINES.length; i += 1) {
    ctx.fillText(HELP_LINES[i]!, r.x + 24, r.y + 42 + i * 38, r.w - 48)
  }
}

/** 右上角 60x24 说明按钮（永远绘于整帧最后，保证任何阶段可点）。 */
function drawHelpButton(ctx: CanvasRenderingContext2D, helpOpen: boolean): void {
  const r = UI_RECTS.help
  roundRectPath(ctx, r.x, r.y, r.w, r.h, 6)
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
  ctx.fillText(helpOpen ? '收起' : '说明', r.x + r.w / 2, r.y + r.h / 2)
  ctx.textBaseline = 'alphabetic'
}

/**
 * 渲染夜巡手电完整一帧。
 * 绘制顺序：背景 → HUD → 货场 → 右侧三联卡片 → 底部状态栏 → 粒子 →
 * 按显式阶段分支（playing / paused / clear / win / lose / help）绘制遮罩 →
 * 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export function renderNightwatch(ctx: CanvasRenderingContext2D, state: NightwatchState, view: NightwatchView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawSite(ctx, state, view)
  drawBatteryPanel(ctx, state)
  drawTipsPanel(ctx, state)
  drawLegendPanel(ctx)
  drawStatusBar(ctx, state)
  view.particles.tick(ctx, view.dtMs)

  // 显式状态渲染分派：每个阶段独立分支。
  const phase = resolveRenderPhase(state, view)
  if (phase === 'playing') {
    // 巡逻进行中：无遮罩，完整显示货场。
  } else if (phase === 'help') {
    // 帮助展开：逻辑冻结，货场保持原样，仅在最末尾叠加帮助面板。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续夜巡 · R 重开')
  } else if (phase === 'clear') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '第 ' + state.level + ' 关抓捕完成', '剩余 ' + state.lives + ' 条命 · 即将进入下一关', THEME.good)
  } else if (phase === 'win') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '夜巡结束', '五关小偷全部抓光 · 总分 ' + state.score + ' · 点击或按 R 再来一轮', THEME.gold)
  } else if (phase === 'lose') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '货箱失守', '三箱被偷走 · 总分 ' + state.score + ' · 点击或按 R 重试', THEME.bad)
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
