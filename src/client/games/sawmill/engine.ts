/**
 * 木匠下锯 Sawmill 纯逻辑：木板订单切割谜题。每单提供若干按纹理定向的
 * 木料（沿纹理长度 len × 垂直纹理宽度 wid），玩家在 240×120 标准木板上
 * 选位下锯。规则：木纹自左向右，木料长边必须顺纹（横纹旋转被拒）；
 * 每条切缝消耗 1 单位锯路（KERF = 1），相邻木料净距不得小于锯路；
 * 下锯为铡切式通切，取料后所在余料沿直通切缝分成新余料，只有足够容纳
 * 剩余木料的余料才可复用，过小即成废料；每单限定木板预算，预算用尽仍
 * 有木料无处安放即失败。全部随机来自注入的 mulberry32，无 DOM 依赖。
 */

/** 锯路宽度：每条切缝消耗的木板单位数。 */
export const KERF = 1
/** 标准木板沿纹理方向长度（网格单位，纹理自左向右）。 */
export const BOARD_W = 240
/** 标准木板垂直纹理方向宽度（网格单位）。 */
export const BOARD_H = 120
/** 吸附到余料边缘的距离阈值（木板单位）。 */
export const SNAP_EDGE = 6

/** 一单的关卡生成参数。 */
export interface LevelConfig {
  /** 订单木料件数。 */
  count: number
  /** 允许使用的最大木板数（预算）。 */
  maxBoards: number
  /** 目标总面积下限（占单板面积倍数）。 */
  targetMinFill: number
  /** 目标总面积上限（占单板面积倍数）。 */
  targetMaxFill: number
  /** 沿纹理长度下限。 */
  lenMin: number
  /** 沿纹理长度上限。 */
  lenMax: number
  /** 垂直纹理宽度下限。 */
  widMin: number
  /** 垂直纹理宽度上限。 */
  widMax: number
}

/** 五张递进订单：件数递增、零碎尺寸、木板预算 1→1→2→2→3。 */
export const LEVELS: readonly LevelConfig[] = [
  { count: 4, maxBoards: 1, targetMinFill: 0.48, targetMaxFill: 0.64, lenMin: 67, lenMax: 117, widMin: 27, widMax: 51 },
  { count: 6, maxBoards: 1, targetMinFill: 0.54, targetMaxFill: 0.68, lenMin: 53, lenMax: 103, widMin: 21, widMax: 43 },
  { count: 8, maxBoards: 2, targetMinFill: 1.04, targetMaxFill: 1.28, lenMin: 61, lenMax: 119, widMin: 23, widMax: 49 },
  { count: 10, maxBoards: 2, targetMinFill: 1.14, targetMaxFill: 1.36, lenMin: 51, lenMax: 113, widMin: 21, widMax: 43 },
  { count: 13, maxBoards: 3, targetMinFill: 1.72, targetMaxFill: 2.02, lenMin: 49, lenMax: 117, widMin: 19, widMax: 43 },
]

/** 订单总关数。 */
export const LEVEL_COUNT = LEVELS.length

/** 木料尺寸规格（len 沿纹理、wid 垂直纹理）。 */
export interface PlankSpec {
  /** 沿纹理长度。 */
  len: number
  /** 垂直纹理宽度。 */
  wid: number
}

/** 订单中的一块木料。 */
export interface OrderPlank extends PlankSpec {
  /** 订单内稳定编号（0 起）。 */
  id: number
  /** 是否已锯切下料。 */
  placed: boolean
}

/** 已在木板上落位的料块。 */
export interface PlacedPiece {
  /** 对应订单木料 id。 */
  plankId: number
  /** 左上角 x（木板单位）。 */
  x: number
  /** 左上角 y（木板单位）。 */
  y: number
  /** 沿纹理实占宽。 */
  w: number
  /** 垂直纹理实占高。 */
  h: number
  /** 是否旋转放置。 */
  rotated: boolean
}

/** 铡切后产生的一块矩形余料（木板单位）。 */
export interface Offcut {
  x: number
  y: number
  w: number
  h: number
}

/** 一条直通锯缝（用于绘制锯路切线）。 */
export interface CutLine {
  x1: number
  y1: number
  x2: number
  y2: number
  axis: 'horizontal' | 'vertical'
}

/** 铡切优先方向：自动取最大余料 / 顺纹通切 / 横截通切。 */
export type CutAxis = 'auto' | 'horizontal' | 'vertical'

/** 一块木板及其已切料块、剩余余料与锯缝。 */
export interface Board {
  /** 木板宽（沿纹理）。 */
  w: number
  /** 木板高（垂直纹理）。 */
  h: number
  /** 已切出的木料列表。 */
  pieces: PlacedPiece[]
  /** 当前剩余矩形余料列表。 */
  offcuts: Offcut[]
  /** 已下锯的直通锯缝列表。 */
  cuts: CutLine[]
}

/** 对局阶段。 */
export type Phase = 'playing' | 'order_won' | 'win' | 'over'

/** 撤销快照。 */
interface Snapshot {
  boards: Board[]
  placedFlags: boolean[]
  cursor: number
  activeBoard: number
}

/** 木匠下锯完整纯逻辑状态。 */
export interface SawmillState {
  /** 当前订单已启用的木板列表。 */
  boards: Board[]
  /** 当前订单木料清单。 */
  order: OrderPlank[]
  /** 当前选中订单木料下标（全部切完时为 -1）。 */
  cursor: number
  /** 当前查看与操作的木板下标。 */
  activeBoard: number
  /** 当前关卡号（0 起，共 5 单）。 */
  level: number
  /** 当前订单木板预算上限。 */
  maxBoards: number
  /** 铡切通切方向策略。 */
  cutMode: CutAxis
  /** 显式状态分支：进行中 / 单单完成 / 全部通关 / 预算耗尽失败。 */
  phase: Phase
  /** 是否失败结束（与 phase === 'over' 同步）。 */
  over: boolean
  /** 已完成各单的利用率百分比记录。 */
  orderScores: number[]
  /** 经过时间（秒，由 step 推进）。 */
  elapsed: number
  /** 最近一次下锯高亮剩余秒数。 */
  cutFlash: number
  /** 底部状态提示文案（中文）。 */
  notice: string | null
  /** 状态提示剩余显示秒数。 */
  noticeTimer: number
  /** 撤销栈。 */
  history: Snapshot[]
}

/** 撤销栈上限。 */
const HISTORY_MAX = 64

/**
 * mulberry32 伪随机数发生器：确定性序列，取值 [0, 1)。
 * @param seed - 无符号整数种子。
 * @returns 随机数生成器函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 关卡默认种子（同关卡稳定可复现）。
 * @param level - 0 起的关卡号。
 * @returns 种子数值。
 */
export function defaultLevelSeed(level: number): number {
  return ((level + 1) * 0x9e3779b1) >>> 0
}

/**
 * 获取关卡配置（越界夹到有效范围）。
 * @param level - 0 起的关卡号。
 * @returns 关卡配置。
 */
export function levelConfig(level: number): LevelConfig {
  return LEVELS[Math.min(Math.max(Math.floor(level), 0), LEVEL_COUNT - 1)]!
}

/**
 * 新建一块未切割的标准木板（初始余料即整块木板）。
 * @param w - 木板宽，默认 BOARD_W。
 * @param h - 木板高，默认 BOARD_H。
 * @returns 空木板对象。
 */
export function makeBoard(w = BOARD_W, h = BOARD_H): Board {
  return {
    w,
    h,
    pieces: [],
    offcuts: [{ x: 0, y: 0, w, h }],
    cuts: [],
  }
}

/**
 * 计算木料按旋转标志落位后的实占宽高。
 * @param piece - 木料规格。
 * @param rotated - 是否旋转 90 度。
 * @returns 宽 w（沿纹理）与高 h（垂直纹理）。
 */
export function pieceDims(piece: PlankSpec, rotated = false): { w: number; h: number } {
  return rotated ? { w: piece.wid, h: piece.len } : { w: piece.len, h: piece.wid }
}

/**
 * 检查木料方向是否符合顺纹规则：非正方形木料长边必须沿水平木纹（w >= h）。
 * @param piece - 木料规格。
 * @param rotated - 是否旋转 90 度。
 * @returns 顺纹合法返回 true，横纹返回 false。
 */
export function isGrainValid(piece: PlankSpec, rotated = false): boolean {
  const { w, h } = pieceDims(piece, rotated)
  if (w <= 0 || h <= 0) return false
  if (piece.len === piece.wid) return true
  return w >= h
}

/**
 * 校验两块矩形料块在任一轴向的净距是否满足最小锯路 KERF。
 * @returns 满足锯路且不重叠返回 true。
 */
export function kerfClear(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  const gapX = Math.max(bx - (ax + aw), ax - (bx + bw))
  const gapY = Math.max(by - (ay + ah), ay - (by + bh))
  return gapX >= KERF || gapY >= KERF
}

/**
 * 查找完整包含矩形 [x, x+w] × [y, y+h] 的那块余料。
 * @param board - 木板。
 * @param x - 左上角 x。
 * @param y - 左上角 y。
 * @param w - 宽。
 * @param h - 高。
 * @returns 命中的余料，无则返回 null。
 */
export function containingOffcut(board: Board, x: number, y: number, w: number, h: number): Offcut | null {
  for (const oc of board.offcuts) {
    if (x >= oc.x && y >= oc.y && x + w <= oc.x + oc.w && y + h <= oc.y + oc.h) return oc
  }
  return null
}

/**
 * 判断单块木料能否在指定木板的 (x, y) 合法下锯落位。
 * 依次校验：顺纹方向、木板边界、完整落入单块余料（铡切约束）、与已有料块保持 ≥ KERF 锯路。
 * @param board - 目标木板。
 * @param piece - 木料规格。
 * @param x - 左上角 x（木板单位）。
 * @param y - 左上角 y（木板单位）。
 * @param rotated - 是否旋转 90 度（横纹旋转会被拒）。
 * @returns 全部规则通过返回 true。
 */
export function canPlace(
  board: Board,
  piece: PlankSpec,
  x: number,
  y: number,
  rotated = false,
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false
  if (!isGrainValid(piece, rotated)) return false
  const { w, h } = pieceDims(piece, rotated)
  if (x < 0 || y < 0 || x + w > board.w || y + h > board.h) return false
  if (containingOffcut(board, x, y, w, h) === null) return false
  for (const existing of board.pieces) {
    if (!kerfClear(x, y, w, h, existing.x, existing.y, existing.w, existing.h)) return false
  }
  return true
}

/** 按固定主切方向执行一次铡切通切，返回新余料与锯缝线段。 */
function splitAlongAxis(
  oc: Offcut,
  x: number,
  y: number,
  w: number,
  h: number,
  axis: 'horizontal' | 'vertical',
): { offcuts: Offcut[]; cuts: CutLine[] } {
  const offcuts: Offcut[] = []
  const cuts: CutLine[] = []
  const farX = oc.x + oc.w
  const farY = oc.y + oc.h
  if (axis === 'horizontal') {
    // 先顺纹水平通切，再在条带内横截竖切。
    if (y > oc.y) {
      cuts.push({ x1: oc.x, y1: y - KERF / 2, x2: farX, y2: y - KERF / 2, axis: 'horizontal' })
      if (y - KERF > oc.y) offcuts.push({ x: oc.x, y: oc.y, w: oc.w, h: y - KERF - oc.y })
    }
    if (y + h < farY) {
      cuts.push({ x1: oc.x, y1: y + h + KERF / 2, x2: farX, y2: y + h + KERF / 2, axis: 'horizontal' })
      if (y + h + KERF < farY) offcuts.push({ x: oc.x, y: y + h + KERF, w: oc.w, h: farY - (y + h + KERF) })
    }
    if (x > oc.x) {
      cuts.push({ x1: x - KERF / 2, y1: y, x2: x - KERF / 2, y2: y + h, axis: 'vertical' })
      if (x - KERF > oc.x) offcuts.push({ x: oc.x, y, w: x - KERF - oc.x, h })
    }
    if (x + w < farX) {
      cuts.push({ x1: x + w + KERF / 2, y1: y, x2: x + w + KERF / 2, y2: y + h, axis: 'vertical' })
      if (x + w + KERF < farX) offcuts.push({ x: x + w + KERF, y, w: farX - (x + w + KERF), h })
    }
    return { offcuts, cuts }
  }
  // 先横截竖向通切，再在列带内顺纹横切。
  if (x > oc.x) {
    cuts.push({ x1: x - KERF / 2, y1: oc.y, x2: x - KERF / 2, y2: farY, axis: 'vertical' })
    if (x - KERF > oc.x) offcuts.push({ x: oc.x, y: oc.y, w: x - KERF - oc.x, h: oc.h })
  }
  if (x + w < farX) {
    cuts.push({ x1: x + w + KERF / 2, y1: oc.y, x2: x + w + KERF / 2, y2: farY, axis: 'vertical' })
    if (x + w + KERF < farX) offcuts.push({ x: x + w + KERF, y: oc.y, w: farX - (x + w + KERF), h: oc.h })
  }
  if (y > oc.y) {
    cuts.push({ x1: x, y1: y - KERF / 2, x2: x + w, y2: y - KERF / 2, axis: 'horizontal' })
    if (y - KERF > oc.y) offcuts.push({ x, y: oc.y, w, h: y - KERF - oc.y })
  }
  if (y + h < farY) {
    cuts.push({ x1: x, y1: y + h + KERF / 2, x2: x + w, y2: y + h + KERF / 2, axis: 'horizontal' })
    if (y + h + KERF < farY) offcuts.push({ x, y: y + h + KERF, w, h: farY - (y + h + KERF) })
  }
  return { offcuts, cuts }
}

/**
 * 铡切余料：沿料块切边直通切开并扣除锯路 KERF，返回新余料与锯缝。
 * auto 模式比较顺纹先切与横截先切，取最大单块余料面积的切法。
 * @param offcut - 被切余料。
 * @param x - 料块左上角 x。
 * @param y - 料块左上角 y。
 * @param w - 料块宽。
 * @param h - 料块高。
 * @param mode - 切向模式，默认 auto。
 * @returns 新余料列表与本次新增锯缝。
 */
export function splitOffcut(
  offcut: Offcut,
  x: number,
  y: number,
  w: number,
  h: number,
  mode: CutAxis = 'auto',
): { offcuts: Offcut[]; cuts: CutLine[] } {
  if (mode === 'horizontal' || mode === 'vertical') {
    return splitAlongAxis(offcut, x, y, w, h, mode)
  }
  const hRes = splitAlongAxis(offcut, x, y, w, h, 'horizontal')
  const vRes = splitAlongAxis(offcut, x, y, w, h, 'vertical')
  const hMax = hRes.offcuts.reduce((m, o) => Math.max(m, o.w * o.h), 0)
  const vMax = vRes.offcuts.reduce((m, o) => Math.max(m, o.w * o.h), 0)
  return hMax >= vMax ? hRes : vRes
}

/** 调整尺寸避开 5 的整数倍，使订单保持零碎工艺感。 */
function makeAwkward(raw: number, min: number, max: number): number {
  let v = Math.max(min, Math.min(max, Math.round(raw)))
  if (v % 5 === 0) {
    if (v + 1 <= max) v += 1
    else if (v - 1 >= min) v -= 1
  }
  return v
}

/** 抽出一组候选订单木料并按目标填充率微调尺寸。 */
function drawCandidatePlanks(cfg: LevelConfig, rng: () => number): OrderPlank[] {
  const boardArea = BOARD_W * BOARD_H
  const minArea = cfg.targetMinFill * boardArea
  const maxArea = cfg.targetMaxFill * boardArea
  const planks: OrderPlank[] = []
  for (let i = 0; i < cfg.count; i += 1) {
    const rLen = cfg.lenMin + Math.floor(rng() * (cfg.lenMax - cfg.lenMin + 1))
    const rWid = cfg.widMin + Math.floor(rng() * (cfg.widMax - cfg.widMin + 1))
    const len = makeAwkward(Math.max(rLen, rWid + 4), cfg.lenMin, cfg.lenMax)
    const wid = makeAwkward(Math.min(rWid, len - 4), cfg.widMin, cfg.widMax)
    planks.push({ id: i, len, wid, placed: false })
  }
  for (let iter = 0; iter < 6; iter += 1) {
    const sum = planks.reduce((s, p) => s + p.len * p.wid, 0)
    if (sum >= minArea && sum <= maxArea) break
    const goal = (minArea + maxArea) / 2
    const scale = Math.sqrt(goal / sum)
    for (const p of planks) {
      const nextLen = makeAwkward(p.len * scale, cfg.lenMin, cfg.lenMax)
      const nextWid = makeAwkward(Math.min(p.wid * scale, nextLen - 4), cfg.widMin, cfg.widMax)
      p.len = nextLen
      p.wid = nextWid
    }
  }
  return planks
}

/** 用首次适应降序（FFD）验证候选订单是否必可在预算木板数内排下。 */
function ffdFeasible(planks: readonly OrderPlank[], maxBoards: number): boolean {
  const sorted = [...planks].sort((a, b) => (b.len * b.wid) - (a.len * a.wid))
  const boards: Board[] = [makeBoard()]
  for (const p of sorted) {
    let placed = false
    for (const b of boards) {
      const fits = b.offcuts
        .filter((o) => o.w >= p.len && o.h >= p.wid)
        .sort((a, c) => (a.y - c.y) || (a.x - c.x))
      if (fits.length > 0) {
        const oc = fits[0]!
        const res = splitOffcut(oc, oc.x, oc.y, p.len, p.wid, 'auto')
        b.offcuts.splice(b.offcuts.indexOf(oc), 1, ...res.offcuts)
        b.pieces.push({ plankId: p.id, x: oc.x, y: oc.y, w: p.len, h: p.wid, rotated: false })
        placed = true
        break
      }
    }
    if (!placed) {
      if (boards.length >= maxBoards) return false
      const nb = makeBoard()
      const oc = nb.offcuts[0]!
      const res = splitOffcut(oc, 0, 0, p.len, p.wid, 'auto')
      nb.offcuts.splice(0, 1, ...res.offcuts)
      nb.pieces.push({ plankId: p.id, x: 0, y: 0, w: p.len, h: p.wid, rotated: false })
      boards.push(nb)
    }
  }
  return true
}

/**
 * 生成一张保证在预算内可解的订单（全部随机来自注入 rng）。
 * @param level - 0 起的关卡号（0..4）。
 * @param rng - 注入的伪随机数发生器。
 * @returns 订单木料清单与木板预算。
 */
export function generateOrder(
  level: number,
  rng: () => number,
): { planks: OrderPlank[]; maxBoards: number } {
  const cfg = levelConfig(level)
  let picked: OrderPlank[] | null = null
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const cand = drawCandidatePlanks(cfg, rng)
    if (ffdFeasible(cand, cfg.maxBoards)) {
      picked = cand
      break
    }
  }
  if (picked === null) {
    picked = Array.from({ length: cfg.count }, (_, id) => ({
      id,
      len: makeAwkward(cfg.lenMin, cfg.lenMin, cfg.lenMax),
      wid: makeAwkward(cfg.widMin, cfg.widMin, cfg.widMax),
      placed: false,
    }))
  }
  // Fisher-Yates 洗牌后重排稳定 id。
  for (let i = picked.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = picked[i]!
    picked[i] = picked[j]!
    picked[j] = tmp
  }
  for (let i = 0; i < picked.length; i += 1) {
    picked[i]!.id = i
  }
  return { planks: picked, maxBoards: cfg.maxBoards }
}

/**
 * 创建木匠下锯初始状态（全部随机经注入 rng 传入，默认用关卡确定性 mulberry32）。
 * @param level - 0 起的关卡号（默认 0）。
 * @param rng - 注入的随机函数（默认 mulberry32(defaultLevelSeed(level))）。
 * @returns 单块空木板、进行中的初始状态。
 */
export function createState(
  level = 0,
  rng: () => number = mulberry32(defaultLevelSeed(level)),
): SawmillState {
  const lv = Math.min(Math.max(Math.floor(level), 0), LEVEL_COUNT - 1)
  const { planks, maxBoards } = generateOrder(lv, rng)
  return {
    boards: [makeBoard()],
    order: planks,
    cursor: planks.length > 0 ? 0 : -1,
    activeBoard: 0,
    level: lv,
    maxBoards,
    cutMode: 'auto',
    phase: 'playing',
    over: false,
    orderScores: [],
    elapsed: 0,
    cutFlash: 0,
    notice: null,
    noticeTimer: 0,
    history: [],
  }
}

/** 深拷贝木板列表（供撤销快照使用）。 */
function cloneBoards(boards: readonly Board[]): Board[] {
  return boards.map((b) => ({
    w: b.w,
    h: b.h,
    pieces: b.pieces.map((p) => ({ plankId: p.plankId, x: p.x, y: p.y, w: p.w, h: p.h, rotated: p.rotated })),
    offcuts: b.offcuts.map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h })),
    cuts: b.cuts.map((c) => ({ x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, axis: c.axis })),
  }))
}

/** 压入一条撤销快照。 */
function pushSnapshot(state: SawmillState): void {
  state.history.push({
    boards: cloneBoards(state.boards),
    placedFlags: state.order.map((p) => p.placed),
    cursor: state.cursor,
    activeBoard: state.activeBoard,
  })
  if (state.history.length > HISTORY_MAX) state.history.shift()
}

/**
 * 某块余料是否仍可复用（能否容纳至少一块尚未切出的订单木料）。
 * @param offcut - 待检余料。
 * @param order - 当前订单木料列表。
 * @returns 可复用返回 true，废料返回 false。
 */
export function isOffcutUsable(offcut: Offcut, order: readonly OrderPlank[]): boolean {
  for (const p of order) {
    if (p.placed) continue
    if (p.len <= offcut.w && p.wid <= offcut.h) return true
  }
  return false
}

/**
 * 某块订单木料能否放入当前已开启的任意一块木板的余料中。
 * @param state - 对局状态。
 * @param pieceIndex - 订单木料下标。
 * @returns 存在可容余料返回 true。
 */
export function fitsAnyBoard(state: SawmillState, pieceIndex: number): boolean {
  const p = state.order[pieceIndex]
  if (p === undefined || p.placed) return false
  for (const board of state.boards) {
    for (const oc of board.offcuts) {
      if (p.len <= oc.w && p.wid <= oc.h) return true
    }
  }
  return false
}

/**
 * 检查是否已有尚未下料的木料在现有所有木板上都无处可放。
 * @param state - 对局状态。
 * @returns 若存在放不下的剩余木料返回 true。
 */
export function hasUnfittablePlank(state: SawmillState): boolean {
  for (let i = 0; i < state.order.length; i += 1) {
    const p = state.order[i]!
    if (!p.placed && !fitsAnyBoard(state, i)) return true
  }
  return false
}

/**
 * 设置一条短时中文提示消息。
 * @param state - 对局状态。
 * @param message - 中文提示文案。
 * @param seconds - 显示秒数，默认 1.8。
 */
export function setNotice(state: SawmillState, message: string, seconds = 1.8): void {
  state.notice = message
  state.noticeTimer = seconds
}

/** 落料后结算：全切完晋级或通关；预算已满且有木料无处安放则失败。 */
function settle(state: SawmillState): void {
  const allPlaced = state.order.every((p) => p.placed)
  if (allPlaced) {
    const score = utilization(state)
    state.orderScores[state.level] = score
    state.cursor = -1
    if (state.level >= LEVEL_COUNT - 1) {
      state.phase = 'win'
    } else {
      state.phase = 'order_won'
    }
    state.over = false
    return
  }
  if (state.boards.length >= state.maxBoards && hasUnfittablePlank(state)) {
    state.phase = 'over'
    state.over = true
    setNotice(state, '木板预算耗尽，剩余木料无法排入', 3.0)
  }
}

/** 查找下一块未切木料的下标。 */
function findNextUnplaced(order: readonly OrderPlank[], startFrom: number): number {
  const n = order.length
  for (let offset = 0; offset < n; offset += 1) {
    const idx = (startFrom + offset) % n
    if (!order[idx]!.placed) return idx
  }
  return -1
}

/**
 * 在木板指定坐标下锯切出一块订单木料，同时按铡切规则保留锯路并切分余料。
 * @param state - 对局状态（原地更新）。
 * @param piece - 订单木料下标或木料对象。
 * @param x - 左上角 x（木板单位）。
 * @param y - 左上角 y（木板单位）。
 * @param boardIndex - 目标木板下标（默认当前选中木板）。
 * @param rotated - 是否旋转 90 度（横纹旋转会被拒绝）。
 * @returns 成功下锯返回 true，非法则不改状态并返回 false。
 */
export function place(
  state: SawmillState,
  piece: number | OrderPlank,
  x: number,
  y: number,
  boardIndex = state.activeBoard,
  rotated = false,
): boolean {
  if (state.phase !== 'playing') return false
  const idx = typeof piece === 'number' ? piece : state.order.findIndex((p) => p.id === piece.id)
  const target = state.order[idx]
  if (target === undefined || target.placed) return false
  const board = state.boards[boardIndex]
  if (board === undefined) return false
  if (!canPlace(board, target, x, y, rotated)) {
    if (!isGrainValid(target, rotated)) setNotice(state, '横纹禁止：木料长边必须顺纹')
    else setNotice(state, '此处超出余料或锯路不足')
    return false
  }
  pushSnapshot(state)
  const { w, h } = pieceDims(target, rotated)
  const oc = containingOffcut(board, x, y, w, h)!
  const { offcuts, cuts } = splitOffcut(oc, x, y, w, h, state.cutMode)
  board.offcuts.splice(board.offcuts.indexOf(oc), 1, ...offcuts)
  for (const c of cuts) board.cuts.push(c)
  board.pieces.push({ plankId: target.id, x, y, w, h, rotated })
  target.placed = true
  state.activeBoard = boardIndex
  state.cursor = findNextUnplaced(state.order, idx + 1)
  state.cutFlash = 0.28
  state.notice = null
  state.noticeTimer = 0
  settle(state)
  return true
}

/**
 * 开一块新标准木板（消耗 1 个木板预算）。
 * @param state - 对局状态。
 * @returns 开启成功返回 true，预算不足或非进行中返回 false。
 */
export function openBoard(state: SawmillState): boolean {
  if (state.phase !== 'playing') return false
  if (state.boards.length >= state.maxBoards) {
    setNotice(state, '已达本单木板预算上限')
    return false
  }
  pushSnapshot(state)
  state.boards.push(makeBoard())
  state.activeBoard = state.boards.length - 1
  setNotice(state, '已启用第 ' + state.boards.length + ' 块新木板', 1.4)
  return true
}

/**
 * 切换当前查看与操作的木板。
 * @param state - 对局状态。
 * @param index - 目标木板下标。
 * @returns 下标合法返回 true。
 */
export function selectBoard(state: SawmillState, index: number): boolean {
  if (index < 0 || index >= state.boards.length) return false
  state.activeBoard = index
  return true
}

/**
 * 选中指定订单木料（仅未切木料可选）。
 * @param state - 对局状态。
 * @param index - 订单木料下标。
 * @returns 选中成功返回 true。
 */
export function selectPlank(state: SawmillState, index: number): boolean {
  const p = state.order[index]
  if (p === undefined || p.placed) return false
  state.cursor = index
  return true
}

/**
 * 顺/逆序切换当前选中的未切订单木料。
 * @param state - 对局状态。
 * @param delta - 方向（正数向后，负数向前）。
 */
export function cyclePlank(state: SawmillState, delta: number): void {
  const n = state.order.length
  if (n === 0) return
  const stepDir = delta >= 0 ? 1 : -1
  const start = state.cursor < 0 ? 0 : state.cursor
  for (let i = 1; i <= n; i += 1) {
    const idx = ((start + i * stepDir) % n + n) % n
    if (!state.order[idx]!.placed) {
      state.cursor = idx
      return
    }
  }
}

/**
 * 循环切换铡切方向模式（自动 / 顺纹优先 / 横截优先）。
 * @param state - 对局状态。
 */
export function toggleCutMode(state: SawmillState): void {
  if (state.cutMode === 'auto') {
    state.cutMode = 'horizontal'
    setNotice(state, '切向：顺纹通切优先', 1.4)
  } else if (state.cutMode === 'horizontal') {
    state.cutMode = 'vertical'
    setNotice(state, '切向：横截通切优先', 1.4)
  } else {
    state.cutMode = 'auto'
    setNotice(state, '切向：自动取最大余料', 1.4)
  }
}

/**
 * 撤销上一步下锯或加板操作（失败态也可撤销重排）。
 * @param state - 对局状态。
 * @returns 成功撤销返回 true，无历史返回 false。
 */
export function undo(state: SawmillState): boolean {
  if (state.phase === 'win' || state.phase === 'order_won') return false
  const snap = state.history.pop()
  if (snap === undefined) return false
  state.boards = snap.boards
  for (let i = 0; i < state.order.length; i += 1) {
    state.order[i]!.placed = snap.placedFlags[i] ?? false
  }
  state.cursor = snap.cursor
  state.activeBoard = snap.activeBoard
  state.phase = 'playing'
  state.over = false
  state.notice = null
  state.noticeTimer = 0
  return true
}

/**
 * 重开当前订单（保留同一批订单木料尺寸，清空木板回到单板）。
 * @param state - 对局状态。
 */
export function resetOrder(state: SawmillState): void {
  state.boards = [makeBoard()]
  for (const p of state.order) p.placed = false
  state.cursor = state.order.length > 0 ? 0 : -1
  state.activeBoard = 0
  state.phase = 'playing'
  state.over = false
  state.cutFlash = 0
  state.notice = null
  state.noticeTimer = 0
  state.history = []
}

/**
 * 进入下一张订单（仅单单完成后可调用，沿用注入 rng 生成下一单）。
 * @param state - 对局状态。
 * @param rng - 注入的伪随机数发生器（默认按新关卡种子生成）。
 * @returns 成功晋级返回 true。
 */
export function advanceOrder(
  state: SawmillState,
  rng?: () => number,
): boolean {
  if (state.phase !== 'order_won') return false
  const nextLevel = state.level + 1
  if (nextLevel >= LEVEL_COUNT) return false
  const gen = rng ?? mulberry32(defaultLevelSeed(nextLevel))
  const { planks, maxBoards } = generateOrder(nextLevel, gen)
  state.level = nextLevel
  state.order = planks
  state.maxBoards = maxBoards
  state.boards = [makeBoard()]
  state.cursor = planks.length > 0 ? 0 : -1
  state.activeBoard = 0
  state.phase = 'playing'
  state.over = false
  state.cutFlash = 0
  state.notice = null
  state.noticeTimer = 0
  state.history = []
  return true
}

/**
 * 将木板上的鼠标/点击坐标换算为合法落点（自动吸附余料边缘以便贴缝排料）。
 * @param state - 对局状态。
 * @param pieceIndex - 订单木料下标。
 * @param boardIndex - 木板下标。
 * @param px - 鼠标所在木板 x（木板单位）。
 * @param py - 鼠标所在木板 y（木板单位）。
 * @returns 合法落点坐标，无则返回 null。
 */
export function snapPosition(
  state: SawmillState,
  pieceIndex: number,
  boardIndex: number,
  px: number,
  py: number,
): { x: number; y: number } | null {
  const board = state.boards[boardIndex]
  const piece = state.order[pieceIndex]
  if (board === undefined || piece === undefined || piece.placed) return null
  for (const oc of board.offcuts) {
    if (px < oc.x || px > oc.x + oc.w || py < oc.y || py > oc.y + oc.h) continue
    if (piece.len > oc.w || piece.wid > oc.h) continue
    const maxX = oc.x + oc.w - piece.len
    const maxY = oc.y + oc.h - piece.wid
    let x = Math.min(Math.max(Math.round(px - piece.len / 2), oc.x), maxX)
    let y = Math.min(Math.max(Math.round(py - piece.wid / 2), oc.y), maxY)
    if (x - oc.x <= SNAP_EDGE) x = oc.x
    else if (maxX - x <= SNAP_EDGE) x = maxX
    if (y - oc.y <= SNAP_EDGE) y = oc.y
    else if (maxY - y <= SNAP_EDGE) y = maxY
    if (canPlace(board, piece, x, y, false)) return { x, y }
  }
  return null
}

/**
 * 计算当前订单已下料木块的总面积。
 * @param state - 对局状态。
 * @returns 已放木料面积和。
 */
export function placedArea(state: SawmillState): number {
  let total = 0
  for (const board of state.boards) {
    for (const p of board.pieces) total += p.w * p.h
  }
  return total
}

/**
 * 计算当前木板利用率百分比（已切木料总面积 / 已启用木板总面积 × 100）。
 * 尚未切出任何木料时返回 0。
 * @param state - 对局状态。
 * @returns 利用率百分比（0..100）。
 */
export function utilization(state: SawmillState): number {
  const used = placedArea(state)
  if (used <= 0 || state.boards.length === 0) return 0
  let boardArea = 0
  for (const board of state.boards) boardArea += board.w * board.h
  if (boardArea <= 0) return 0
  return (used / boardArea) * 100
}

/**
 * 计算当前应上报的分值（利用率百分比取整；五单通关取五单均值取整）。
 * @param state - 对局状态。
 * @returns 整型得分（0..100）。
 */
export function scoreValue(state: SawmillState): number {
  if (state.phase === 'win' && state.orderScores.length > 0) {
    const sum = state.orderScores.reduce((a, b) => a + b, 0)
    return Math.round(sum / state.orderScores.length)
  }
  return Math.round(utilization(state))
}

/**
 * 推进纯逻辑计时器与视觉闪烁衰减（按帧调用，纯函数不触碰 DOM）。
 * @param state - 对局状态。
 * @param dt - 帧间隔秒数（负值自动钳制为 0）。
 */
export function step(state: SawmillState, dt: number): void {
  const clamped = Math.max(0, Math.min(dt, 0.1))
  if (state.phase === 'playing') state.elapsed += clamped
  if (state.cutFlash > 0) state.cutFlash = Math.max(0, state.cutFlash - clamped)
  if (state.noticeTimer > 0) {
    state.noticeTimer = Math.max(0, state.noticeTimer - clamped)
    if (state.noticeTimer === 0) state.notice = null
  }
}
