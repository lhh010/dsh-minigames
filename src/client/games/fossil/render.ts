/**
 * 考古发掘（fossil）纯 Canvas 渲染层：暗夜考古工作台风格。
 * 顶部 HUD（关卡、骨节进度、扫描余量、右锚倒计时、右锚得分）与右上角
 * 60x24「说明」按钮；左侧遗址挖掘区（多层沉积岩纹理、层数条、刷除
 * 进度、薄层透骨预警、连通象牙白化石骨节、扫描雷达标记与裂纹）；右侧
 * 三联面板（化石损伤仪表、悬停岩层剖面、地层图例）；底部状态与快捷键栏。
 * 渲染末尾按显式状态分支绘制各阶段遮罩（playing / levelClear / win /
 * over / paused），最后在最顶层绘制帮助面板（15-16px，8 行）与「说明」
 * 按钮。本模块纯绘制，不持有或修改游戏逻辑状态，不含反引号模板字符串。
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
  HARDNESS_NAME,
  LAYER_DURATION,
  LEVEL_COUNT,
  getCell,
  peeksBone,
  topHardness,
  type CellCoord,
  type FossilCell,
  type FossilState,
  type Hardness,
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

/** 顶部 HUD 面板矩形（16..632 x 10..44）。 */
export const HUD_RECT: Rect = { x: 16, y: 10, w: 616, h: 34 }
/** 右上角 60x24 说明按钮矩形（644..704 x 15..39，与 HUD 间距 12px）。 */
export const HELP_RECT: Rect = { x: 644, y: 15, w: 60, h: 24 }
/** 左侧遗址网格面板矩形（16..516 x 54..470）。 */
export const SITE_RECT: Rect = { x: 16, y: 54, w: 500, h: 416 }
/** 右上化石损伤面板矩形（528..704 x 54..166）。 */
export const DAMAGE_RECT: Rect = { x: 528, y: 54, w: 176, h: 112 }
/** 右中岩层剖面检视面板矩形（528..704 x 178..340）。 */
export const INSPECT_RECT: Rect = { x: 528, y: 178, w: 176, h: 162 }
/** 右下地层图例面板矩形（528..704 x 352..470）。 */
export const TOOL_RECT: Rect = { x: 528, y: 352, w: 176, h: 118 }
/** 底部状态栏矩形（16..704 x 480..510）。 */
export const STATUS_RECT: Rect = { x: 16, y: 480, w: 688, h: 30 }
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，70..650 x 84..436）。 */
export const HELP_PANEL: Rect = { x: 70, y: 84, w: 580, h: 352 }

/** 单格最大显示尺寸（px）。 */
const MAX_CELL = 56
/** 遗址面板内边距（px）。 */
const SITE_PAD = 14

/** 网格在画布中的几何布局。 */
export interface GridLayout {
  /** 网格左上角 x。 */
  ox: number
  /** 网格左上角 y。 */
  oy: number
  /** 单格边长（px）。 */
  cell: number
}

/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'levelClear' | 'win' | 'over' | 'paused'

/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface FossilView {
  /** 是否暂停。 */
  paused: boolean
  /** 帮助面板是否展开。 */
  helpOpen: boolean
  /** 鼠标悬停的遗址格，不在遗址上为 null。 */
  hover: CellCoord | null
  /** 粒子池（刷尘与出土特效）。 */
  particles: ParticleSystem
  /** 距上一帧毫秒数（驱动粒子与脉冲）。 */
  dtMs: number
  /** 累计渲染毫秒数（驱动柔和光晕动画）。 */
  clockMs: number
}

/** 各硬度岩层主色、亮边与纹路色。 */
const LAYER_FILL: Readonly<Record<Hardness, string>> = {
  1: '#c6a46c',
  2: '#8c6142',
  3: '#555d73',
}
const LAYER_LIGHT: Readonly<Record<Hardness, string>> = {
  1: '#e0c48f',
  2: '#ab7b57',
  3: '#737d99',
}
const LAYER_DARK: Readonly<Record<Hardness, string>> = {
  1: '#9c7d4b',
  2: '#634129',
  3: '#393f52',
}

/** 帮助面板完整文案（共 8 行：1 行 16px 标题 + 7 行 15px 规则）。 */
const HELP_LINES: readonly string[] = [
  '考古发掘 · 规则与技巧',
  '1. 目标：时限内刷净全部连通骨节，且化石损伤低于上限。',
  '2. 清刷：按住左键剥离表层岩层（软沙 < 粗砾 < 硬岩）。',
  '3. 风险：骨节末层清完后继续按住会过刷磕伤，达上限即败。',
  '4. 技巧：末层透出淡白骨影时松手，改用短刷或轻点收尾。',
  '5. 扫描：悬停按 S 或右键扫描，揭示有无骨节及最近距离。',
  '6. 探索：骨节上下左右相连，找到一节后沿四邻推进最稳。',
  '7. 按键：P 暂停 · R 重开 · H 或点右上「说明」开关本页。',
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
 * 计算当前关卡网格在 SITE_RECT 内的居中布局。
 * @param cols - 遗址列数。
 * @param rows - 遗址行数。
 * @returns 网格左上角与单格尺寸。
 */
export function gridLayout(cols: number, rows: number): GridLayout {
  const innerW = SITE_RECT.w - SITE_PAD * 2
  const innerH = SITE_RECT.h - SITE_PAD * 2
  const cell = Math.min(MAX_CELL, Math.floor(Math.min(innerW / cols, innerH / rows)))
  return {
    ox: Math.floor(SITE_RECT.x + (SITE_RECT.w - cell * cols) / 2),
    oy: Math.floor(SITE_RECT.y + (SITE_RECT.h - cell * rows) / 2),
    cell,
  }
}

/**
 * 将画布逻辑坐标转为遗址格坐标，越界返回 null。
 * @param state - 当前对局状态。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 对应格坐标或 null。
 */
export function cellAt(state: FossilState, x: number, y: number): CellCoord | null {
  const lay = gridLayout(state.cols, state.rows)
  const c = Math.floor((x - lay.ox) / lay.cell)
  const r = Math.floor((y - lay.oy) / lay.cell)
  if (r < 0 || r >= state.rows || c < 0 || c >= state.cols) return null
  return { r, c }
}

/**
 * 计算指定遗址格在画布中的中心像素坐标。
 * @param state - 当前对局状态。
 * @param cell - 格坐标。
 * @returns 格中心坐标。
 */
export function cellCenter(state: FossilState, cell: CellCoord): { px: number, py: number } {
  const lay = gridLayout(state.cols, state.rows)
  return {
    px: lay.ox + cell.c * lay.cell + lay.cell / 2,
    py: lay.oy + cell.r * lay.cell + lay.cell / 2,
  }
}

/**
 * 根据逻辑状态与暂停标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export function resolveRenderPhase(state: FossilState, view: FossilView): RenderPhase {
  if (view.paused) return 'paused'
  if (state.phase === 'over' || state.over) return 'over'
  if (state.phase === 'win') return 'win'
  if (state.phase === 'levelClear') return 'levelClear'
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

/** 顶部 HUD：左三项 + 右锚倒计时与得分（同水平带净距均 >= 41px）。 */
function drawHud(ctx: CanvasRenderingContext2D, state: FossilState): void {
  drawCard(ctx, HUD_RECT, 9)
  const y = 31
  hudPair(ctx, 24, y, '关卡', state.level + '/' + LEVEL_COUNT, 'left', THEME.text)
  hudPair(ctx, 130, y, '骨节', state.exposedBones + '/' + state.totalBones, 'left', accent(5))
  hudPair(
    ctx, 250, y, '扫描', String(state.scans), 'left',
    state.scans <= 1 ? THEME.bad : accent(0),
  )
  const timeColor = state.time <= 15 ? THEME.bad : (state.time <= 30 ? THEME.gold : THEME.text)
  hudPair(ctx, 472, y, '时间', formatTime(state.time), 'right', timeColor)
  hudPair(ctx, 620, y, '得分', String(state.score), 'right', THEME.gold)
}

/** 绘制沉积岩格：按表层硬度上色、确定性颗粒纹理、底部层数条、刷除进度与透骨预警。 */
function drawSedimentCell(
  ctx: CanvasRenderingContext2D,
  cell: FossilCell,
  x: number,
  y: number,
  s: number,
): void {
  const hard = topHardness(cell)
  if (hard === null) return
  const pad = 2
  const bx = x + pad
  const by = y + pad
  const bw = s - pad * 2
  const bh = s - pad * 2

  roundRectPath(ctx, bx, by, bw, bh, 5)
  ctx.fillStyle = LAYER_FILL[hard]
  ctx.fill()

  // 顶边高光与底边阴影模拟岩块厚度。
  ctx.fillStyle = LAYER_LIGHT[hard]
  ctx.fillRect(bx + 2, by + 1, bw - 4, 3)
  ctx.fillStyle = LAYER_DARK[hard]
  ctx.fillRect(bx + 2, by + bh - 4, bw - 4, 3)

  // 按行列确定性绘制颗粒/裂纹纹理（不调用随机数）。
  const hash = ((cell.r * 31 + cell.c * 17 + hard * 7) % 11) + 1
  ctx.fillStyle = LAYER_DARK[hard]
  if (hard === 1) {
    // 软沙细点。
    for (let i = 0; i < 4; i += 1) {
      const gx = bx + 6 + ((hash * (i + 3) * 7) % Math.max(6, bw - 12))
      const gy = by + 8 + ((hash * (i + 5) * 5) % Math.max(6, bh - 18))
      ctx.fillRect(gx, gy, 2, 2)
    }
  } else if (hard === 2) {
    // 粗砾石粒。
    for (let i = 0; i < 3; i += 1) {
      const gx = bx + 6 + ((hash * (i + 2) * 9) % Math.max(8, bw - 14))
      const gy = by + 7 + ((hash * (i + 4) * 7) % Math.max(8, bh - 18))
      ctx.fillRect(gx, gy, 4, 3)
    }
  } else {
    // 硬岩折线纹。
    ctx.strokeStyle = LAYER_DARK[hard]
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(bx + 6, by + bh * 0.35)
    ctx.lineTo(bx + bw * 0.45, by + bh * 0.52)
    ctx.lineTo(bx + bw - 7, by + bh * 0.38)
    ctx.stroke()
    ctx.lineWidth = 1
  }

  // 当前表层已被刷掉的比例（0..1），用于显示磨损与进度条。
  const worn = cell.maxLayerHp > 0 ? Math.max(0, Math.min(1, 1 - cell.layerHp / cell.maxLayerHp)) : 0
  if (worn > 0.02) {
    ctx.fillStyle = 'rgba(20,20,30,' + (0.28 * worn).toFixed(2) + ')'
    roundRectPath(ctx, bx + 2, by + 2, bw - 4, bh - 4, 4)
    ctx.fill()
    // 顶部细进度条：直观展示本层剩余厚度。
    const remainW = Math.max(0, (bw - 8) * (1 - worn))
    ctx.fillStyle = cell.layers.length === 1 && cell.hasBone ? THEME.gold : '#e2e2ee'
    ctx.fillRect(bx + 4, by + 5, remainW, 3)
  }

  // 最后一层刷薄后隐约透出象牙白化石轮廓（公平视觉预警）。
  if (peeksBone(cell)) {
    const alpha = 0.25 + 0.45 * worn
    ctx.fillStyle = 'rgba(239,229,200,' + alpha.toFixed(2) + ')'
    ctx.beginPath()
    ctx.arc(x + s / 2, y + s / 2, s * 0.18, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = THEME.gold
    ctx.lineWidth = 1.5
    roundRectPath(ctx, bx + 1, by + 1, bw - 2, bh - 2, 5)
    ctx.stroke()
    ctx.lineWidth = 1
  }

  // 底部岩层栈指示条：每个色块代表尚未清净的一层（自左向右 = 由深到浅）。
  const count = cell.layers.length
  const pipW = Math.floor((bw - 10 - (count - 1) * 2) / Math.max(1, count))
  for (let i = 0; i < count; i += 1) {
    const h = cell.layers[i]!
    const px = bx + 5 + i * (pipW + 2)
    const py = by + bh - 8
    ctx.fillStyle = LAYER_LIGHT[h]
    ctx.fillRect(px, py, pipW, 4)
  }
}

/** 绘制已暴露格：基岩底盘；若为骨节则按相邻骨节绘制连通骨架与裂纹。 */
function drawExposedCell(
  ctx: CanvasRenderingContext2D,
  state: FossilState,
  cell: FossilCell,
  x: number,
  y: number,
  s: number,
): void {
  const pad = 2
  roundRectPath(ctx, x + pad, y + pad, s - pad * 2, s - pad * 2, 5)
  ctx.fillStyle = cell.hasBone ? '#1c202e' : '#141620'
  ctx.fill()
  ctx.strokeStyle = cell.hasBone ? 'rgba(224,175,104,0.38)' : 'rgba(122,162,247,0.10)'
  ctx.stroke()

  if (!cell.hasBone) return

  const cx = x + s / 2
  const cy = y + s / 2
  const boneColor = cell.cracked > 0.45 ? '#e4c5b8' : '#efe5c8'
  const boneEdge = '#b8a882'
  const thick = Math.max(8, Math.floor(s * 0.24))

  glow(ctx, 'rgba(224,175,104,0.45)', 6)
  ctx.strokeStyle = boneColor
  ctx.lineWidth = thick
  ctx.lineCap = 'round'

  // 检查四邻是否有骨节，向相邻骨节延伸骨杆，形成连续骨架。
  let links = 0
  const dirs: readonly [number, number][] = [[-1, 0], [0, 1], [1, 0], [0, -1]]
  for (const [dr, dc] of dirs) {
    const nb = getCell(state, cell.r + dr, cell.c + dc)
    if (nb !== null && nb.hasBone) {
      links += 1
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + dc * (s * 0.46), cy + dr * (s * 0.46))
      ctx.stroke()
    }
  }

  // 中心椎节/关节圆盘。
  ctx.fillStyle = boneColor
  ctx.beginPath()
  ctx.arc(cx, cy, links <= 1 ? s * 0.24 : s * 0.20, 0, Math.PI * 2)
  ctx.fill()
  noGlow(ctx)

  // 骨骼内描边增加立体感。
  ctx.strokeStyle = boneEdge
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(cx, cy, links <= 1 ? s * 0.14 : s * 0.11, 0, Math.PI * 2)
  ctx.stroke()

  // 若被过刷磕伤，叠绘红色裂纹。
  if (cell.cracked > 0) {
    ctx.strokeStyle = THEME.bad
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx - s * 0.18, cy - s * 0.14)
    ctx.lineTo(cx - s * 0.02, cy + s * 0.02)
    ctx.lineTo(cx + s * 0.16, cy - s * 0.08)
    if (cell.cracked > 0.35) {
      ctx.moveTo(cx - s * 0.02, cy + s * 0.02)
      ctx.lineTo(cx + s * 0.10, cy + s * 0.20)
    }
    ctx.stroke()
  }
  ctx.lineCap = 'butt'
  ctx.lineWidth = 1
}

/** 绘制未暴露格上的扫描标记（含骨：发光青色菱形框；无骨：距最近骨节数字）。 */
function drawScanMark(
  ctx: CanvasRenderingContext2D,
  cell: FossilCell,
  x: number,
  y: number,
  s: number,
  clockMs: number,
): void {
  if (!cell.scanned || cell.exposed) return
  const cx = x + s / 2
  const cy = y + s / 2
  if (cell.hasBone) {
    const pulse = 0.65 + 0.35 * Math.sin(clockMs * 0.006)
    ctx.strokeStyle = 'rgba(125,207,255,' + pulse.toFixed(2) + ')'
    ctx.lineWidth = 2
    roundRectPath(ctx, x + 4, y + 4, s - 8, s - 8, 5)
    ctx.stroke()
    ctx.fillStyle = 'rgba(125,207,255,0.22)'
    ctx.beginPath()
    ctx.moveTo(cx, cy - 8)
    ctx.lineTo(cx + 8, cy)
    ctx.lineTo(cx, cy + 8)
    ctx.lineTo(cx - 8, cy)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.lineWidth = 1
  } else {
    // 无骨雷达数字：位于格心，与邻格距离 >= 42px（净距 >= 34px）。
    ctx.fillStyle = 'rgba(16,16,26,0.62)'
    ctx.beginPath()
    ctx.arc(cx, cy, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = '700 12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = accent(5)
    ctx.fillText(String(Math.max(0, cell.scanHint)), cx, cy + 0.5)
    ctx.textBaseline = 'alphabetic'
  }
}

/** 失败复盘：在尚未露出的真骨节格上画虚线轮廓，便于玩家复盘骨架走向。 */
function drawBoneTruth(ctx: CanvasRenderingContext2D, state: FossilState, lay: GridLayout): void {
  ctx.strokeStyle = THEME.gold
  ctx.lineWidth = 2
  ctx.setLineDash([4, 3])
  for (const cell of state.grid) {
    if (!cell.hasBone || cell.exposed) continue
    const x = lay.ox + cell.c * lay.cell
    const y = lay.oy + cell.r * lay.cell
    ctx.strokeRect(x + 5, y + 5, lay.cell - 10, lay.cell - 10)
  }
  ctx.setLineDash([])
  ctx.lineWidth = 1
}

/** 绘制左侧遗址挖掘区。 */
function drawSite(ctx: CanvasRenderingContext2D, state: FossilState, view: FossilView): void {
  drawCard(ctx, SITE_RECT, 12)
  const lay = gridLayout(state.cols, state.rows)
  const gw = state.cols * lay.cell
  const gh = state.rows * lay.cell

  // 遗址坑槽底框。
  ctx.fillStyle = '#11121a'
  ctx.fillRect(lay.ox - 2, lay.oy - 2, gw + 4, gh + 4)

  for (const cell of state.grid) {
    const x = lay.ox + cell.c * lay.cell
    const y = lay.oy + cell.r * lay.cell
    if (cell.exposed) {
      drawExposedCell(ctx, state, cell, x, y, lay.cell)
    } else {
      drawSedimentCell(ctx, cell, x, y, lay.cell)
      drawScanMark(ctx, cell, x, y, lay.cell, view.clockMs)
    }
  }

  // 仅在发掘中且未暂停时绘制刷头悬停框与动态刷圈。
  if (resolveRenderPhase(state, view) === 'playing' && view.hover !== null) {
    const hc = getCell(state, view.hover.r, view.hover.c)
    if (hc !== null) {
      const hx = lay.ox + hc.c * lay.cell
      const hy = lay.oy + hc.r * lay.cell
      const danger = hc.hasBone && (hc.exposed || peeksBone(hc))
      ctx.strokeStyle = danger ? THEME.bad : (state.brush.active ? THEME.gold : accent(5))
      ctx.lineWidth = state.brush.active ? 2.5 : 2
      roundRectPath(ctx, hx + 1.5, hy + 1.5, lay.cell - 3, lay.cell - 3, 6)
      ctx.stroke()
      if (state.brush.active) {
        const angle = state.brush.phase * 14
        const bx = hx + lay.cell / 2 + Math.cos(angle) * 5
        const by = hy + lay.cell / 2 + Math.sin(angle) * 3
        ctx.strokeStyle = 'rgba(255,255,255,0.75)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(bx, by, 7, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.lineWidth = 1
    }
  }
}

/** 右上：化石损伤仪表卡片（标签左对齐、数值右锚，净距 >= 60px）。 */
function drawDamagePanel(ctx: CanvasRenderingContext2D, state: FossilState): void {
  drawCard(ctx, DAMAGE_RECT, 10)
  const ratio = Math.min(1, state.damage / Math.max(1, state.damageLimit))
  const barColor = ratio >= 0.7 ? THEME.bad : (ratio >= 0.35 ? THEME.gold : THEME.good)

  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = THEME.text
  ctx.fillText('化石损伤', DAMAGE_RECT.x + 12, DAMAGE_RECT.y + 22)

  ctx.textAlign = 'right'
  ctx.fillStyle = barColor
  const dmgText = Math.round(state.damage) + '/' + state.damageLimit
  ctx.fillText(dmgText, DAMAGE_RECT.x + DAMAGE_RECT.w - 12, DAMAGE_RECT.y + 22)

  // 损伤进度槽。
  const bx = DAMAGE_RECT.x + 12
  const by = DAMAGE_RECT.y + 38
  const bw = DAMAGE_RECT.w - 24
  const bh = 16
  roundRectPath(ctx, bx, by, bw, bh, 6)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  if (ratio > 0) {
    roundRectPath(ctx, bx, by, Math.max(6, bw * ratio), bh, 6)
    ctx.fillStyle = barColor
    ctx.fill()
  }
  ctx.strokeStyle = THEME.panelEdge
  roundRectPath(ctx, bx, by, bw, bh, 6)
  ctx.stroke()

  // 状态文字（单独占据水平带）。
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = barColor
  const status = ratio >= 0.7 ? '状态：危急' : (ratio > 0 ? '状态：轻裂' : '状态：完好')
  ctx.fillText(status, DAMAGE_RECT.x + DAMAGE_RECT.w / 2, DAMAGE_RECT.y + 78)

  ctx.font = '500 11px system-ui, sans-serif'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('破损达上限即失败', DAMAGE_RECT.x + DAMAGE_RECT.w / 2, DAMAGE_RECT.y + 98)
}

/** 右中：悬停格岩层剖面卡片（直观展示剩余层叠与最后一层收尾提示）。 */
function drawInspectPanel(ctx: CanvasRenderingContext2D, state: FossilState, view: FossilView): void {
  drawCard(ctx, INSPECT_RECT, 10)
  const cx = INSPECT_RECT.x + INSPECT_RECT.w / 2
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('岩层剖面', cx, INSPECT_RECT.y + 22)

  const cell = view.hover !== null ? getCell(state, view.hover.r, view.hover.c) : null
  const boxX = INSPECT_RECT.x + 20
  const boxY = INSPECT_RECT.y + 34
  const boxW = INSPECT_RECT.w - 40
  const boxH = 66
  roundRectPath(ctx, boxX, boxY, boxW, boxH, 6)
  ctx.fillStyle = '#12131c'
  ctx.fill()
  ctx.strokeStyle = THEME.panelEdge
  ctx.stroke()

  let line1 = '移至遗址格查看'
  let line2 = '按住刷除 · S 扫描'
  let line2Color: string = THEME.textMuted

  if (cell !== null) {
    // 底层标示：已露出或已扫描含骨则画骨条，否则画基岩/未知。
    const baseY = boxY + boxH - 14
    if (cell.exposed || cell.scanned) {
      ctx.fillStyle = cell.hasBone ? '#efe5c8' : '#26293a'
    } else if (peeksBone(cell)) {
      ctx.fillStyle = 'rgba(239,229,200,0.55)'
    } else {
      ctx.fillStyle = '#1d2030'
    }
    ctx.fillRect(boxX + 6, baseY, boxW - 12, 10)

    // 自底向上绘制尚未刷除的岩层。
    for (let i = 0; i < cell.layers.length; i += 1) {
      const h = cell.layers[i]!
      const sy = baseY - (i + 1) * 16
      const isTop = i === cell.layers.length - 1
      const frac = isTop && cell.maxLayerHp > 0 ? cell.layerHp / cell.maxLayerHp : 1
      const sw = Math.max(4, Math.round((boxW - 12) * frac))
      ctx.fillStyle = LAYER_FILL[h]
      ctx.fillRect(boxX + 6, sy, sw, 13)
      ctx.strokeStyle = LAYER_LIGHT[h]
      ctx.strokeRect(boxX + 6, sy, boxW - 12, 13)
    }

    const top = topHardness(cell)
    if (top === null) {
      line1 = cell.hasBone ? '已清净：化石骨节' : '已清净：空基岩'
      line2 = cell.hasBone ? '请勿继续刷动！' : '可安全略过'
      line2Color = cell.hasBone ? THEME.bad : THEME.good
    } else {
      const pct = Math.max(0, Math.round((cell.layerHp / Math.max(0.01, LAYER_DURATION[top])) * 100))
      line1 = HARDNESS_NAME[top] + ' ' + pct + '% · 剩 ' + cell.layers.length + ' 层'
      if (cell.scanned) {
        line2 = cell.hasBone ? '已扫描：藏有化石' : '已扫描：距骨 ' + cell.scanHint + ' 格'
        line2Color = cell.hasBone ? accent(5) : THEME.textMuted
      } else if (peeksBone(cell)) {
        line2 = '透出骨影，轻点收尾！'
        line2Color = THEME.gold
      } else {
        line2 = cell.layers.length === 1 ? '最后一层，注意轻刷' : '按住左键剥离表层'
        line2Color = cell.layers.length === 1 ? THEME.gold : THEME.textMuted
      }
    }
  }

  ctx.font = '600 12px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText(line1, cx, INSPECT_RECT.y + 120, INSPECT_RECT.w - 16)
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.fillStyle = line2Color
  ctx.fillText(line2, cx, INSPECT_RECT.y + 144, INSPECT_RECT.w - 16)
}

/** 右下：地层图例面板（每条独立水平带，间距 24px）。 */
function drawLegendPanel(ctx: CanvasRenderingContext2D): void {
  drawCard(ctx, TOOL_RECT, 10)
  ctx.textAlign = 'center'
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.fillStyle = THEME.text
  ctx.fillText('地层硬度图例', TOOL_RECT.x + TOOL_RECT.w / 2, TOOL_RECT.y + 22)

  const items: readonly [Hardness, string][] = [
    [1, '软沙 · 快速刷除'],
    [2, '粗砾 · 中等刷时'],
    [3, '硬岩 · 耗时最久'],
  ]
  ctx.textAlign = 'left'
  ctx.font = '500 12px system-ui, sans-serif'
  for (let i = 0; i < items.length; i += 1) {
    const [h, text] = items[i]!
    const rowY = TOOL_RECT.y + 48 + i * 24
    roundRectPath(ctx, TOOL_RECT.x + 14, rowY - 10, 14, 14, 3)
    ctx.fillStyle = LAYER_FILL[h]
    ctx.fill()
    ctx.strokeStyle = LAYER_LIGHT[h]
    ctx.stroke()
    ctx.fillStyle = THEME.textMuted
    ctx.fillText(text, TOOL_RECT.x + 36, rowY + 1)
  }
}

/** 底部状态栏：左动态提示（限宽防碰）+ 右锚快捷键（净距 >= 96px）。 */
function drawStatusBar(ctx: CanvasRenderingContext2D, state: FossilState): void {
  drawCard(ctx, STATUS_RECT, 8)
  const y = STATUS_RECT.y + 20
  ctx.font = '500 12px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = state.failReason !== null ? THEME.bad : THEME.text
  ctx.fillText(state.message, STATUS_RECT.x + 12, y, 420)

  ctx.textAlign = 'right'
  ctx.fillStyle = THEME.textMuted
  ctx.fillText('S 扫描 · P 暂停 · R 重开', STATUS_RECT.x + STATUS_RECT.w - 12, y)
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
    ctx.fillText(HELP_LINES[i]!, HELP_PANEL.x + 24, HELP_PANEL.y + 42 + i * 38, HELP_PANEL.w - 48)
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
 * 渲染考古发掘完整一帧。
 * 绘制顺序：背景 → HUD → 遗址网格 → 右侧三联卡片 → 底部状态栏 → 粒子 →
 * 按显式阶段分支（playing / levelClear / win / over / paused）绘制遮罩 →
 * 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export function renderFossil(ctx: CanvasRenderingContext2D, state: FossilState, view: FossilView): void {
  drawBackground(ctx, VIEW_W, VIEW_H)
  drawHud(ctx, state)
  drawSite(ctx, state, view)
  drawDamagePanel(ctx, state)
  drawInspectPanel(ctx, state, view)
  drawLegendPanel(ctx)
  drawStatusBar(ctx, state)
  view.particles.tick(ctx, view.dtMs)

  // 显式状态渲染分派：每个对局阶段独立分支。
  const phase = resolveRenderPhase(state, view)
  if (phase === 'playing') {
    // 发掘进行中：无遮罩，完整显示盘面与刷头。
  } else if (phase === 'paused') {
    drawOverlay(ctx, VIEW_W, VIEW_H, '已暂停', '按 P 继续发掘 · R 重开本关')
  } else if (phase === 'levelClear') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '第 ' + state.level + ' 关出土完成',
      '损伤 ' + Math.round(state.damage) + '/' + state.damageLimit + ' · 点击或按空格进入下一关',
      THEME.good,
    )
  } else if (phase === 'win') {
    drawOverlay(
      ctx, VIEW_W, VIEW_H,
      '全关发掘完成',
      '五座遗址化石全部完整出土 · 总分 ' + state.score + ' · 点击或按 R 再来一轮',
      THEME.gold,
    )
  } else if (phase === 'over') {
    drawBoneTruth(ctx, state, gridLayout(state.cols, state.rows))
    const reason = state.failReason === 'timeout'
      ? '发掘时间耗尽 · 虚线为未露骨节 · 点击或按 R 重试本关'
      : '化石损伤达到上限 · 虚线为未露骨节 · 点击或按 R 重试本关'
    drawOverlay(ctx, VIEW_W, VIEW_H, '发掘失败', reason, THEME.bad)
  }

  // 最末尾层：帮助面板（help 分支）与 60x24 说明按钮，永远位于最上层。
  if (view.helpOpen) {
    drawHelpPanel(ctx)
  }
  drawHelpButton(ctx, view.helpOpen)
}
