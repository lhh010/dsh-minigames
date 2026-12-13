/**
 * 考古发掘（fossil）纯逻辑引擎：俯视网格遗址中埋藏着一段 4-连通的化石骨架
 * （由注入的 mulberry32 随机游走生成）。每格按硬度堆叠多层沉积岩（软沙、
 * 粗砾、硬岩），越硬的岩层所需清刷时长越长。按住清刷逐层剥离表层沉积；
 * 骨节的最后一层清净后若继续过刷会磕伤化石并累计损伤，采用短刷加轻点
 * 收尾可无伤露出骨骼。扫描仪（有限次数）可揭示目标格是否藏骨及到最近
 * 骨节的曼哈顿距离。全部骨节完整暴露且损伤低于上限、未超时即过关，共 5 关。
 * 本模块无 DOM、无定时器、无全局随机状态，所有随机性由注入 rng 驱动。
 */

/** 关卡总数。 */
export const LEVEL_COUNT = 5

/** 沉积岩硬度分级：1 软沙，2 粗砾，3 硬岩。 */
export type Hardness = 1 | 2 | 3

/** 各硬度岩层完全刷除所需时间（秒）。 */
export const LAYER_DURATION: Readonly<Record<Hardness, number>> = {
  1: 0.30,
  2: 0.60,
  3: 1.00,
}

/** 各硬度岩层的中文名称。 */
export const HARDNESS_NAME: Readonly<Record<Hardness, string>> = {
  1: '软沙',
  2: '粗砾',
  3: '硬岩',
}

/** 单次轻点清刷时长（秒），用于最后一层安全收尾。 */
export const TAP_DT = 0.05

/** 刚刷破最后一层时的微幅安全宽限（秒），保证轻点收尾不误伤。 */
export const FINAL_BREAK_GRACE = 0.05

/** 过刷裸露骨骼时的损伤累积速率（损伤点/秒）。 */
export const BONE_DAMAGE_RATE = 40

/** 最后一层剩余比例不高于此值时，骨节轮廓隐约透出表层。 */
export const PEEK_RATIO = 0.55

/** 网格坐标（0 基行列）。 */
export interface CellCoord {
  /** 行号（0..rows-1）。 */
  r: number
  /** 列号（0..cols-1）。 */
  c: number
}

/** 单关难度配置。 */
export interface LevelConfig {
  /** 1 基关卡号。 */
  level: number
  /** 遗址列数。 */
  cols: number
  /** 遗址行数。 */
  rows: number
  /** 埋藏的连通骨节格数。 */
  boneCount: number
  /** 每格最少沉积层数。 */
  minLayers: number
  /** 每格最多沉积层数。 */
  maxLayers: number
  /** 生成单层为硬岩的概率。 */
  hardChance: number
  /** 生成单层为粗砾的概率。 */
  medChance: number
  /** 本关扫描仪可用次数。 */
  scans: number
  /** 本关化石损伤上限（达到或超过即失败）。 */
  damageLimit: number
  /** 本关发掘时限（秒）。 */
  timeLimit: number
}

/** 五关配置：场地递增、骨节递增、岩层更硬、扫描递减、损伤上限收紧。 */
export const LEVELS: readonly LevelConfig[] = [
  {
    level: 1, cols: 7, rows: 5, boneCount: 5,
    minLayers: 2, maxLayers: 3, hardChance: 0.10, medChance: 0.40,
    scans: 8, damageLimit: 40, timeLimit: 75,
  },
  {
    level: 2, cols: 8, rows: 6, boneCount: 6,
    minLayers: 2, maxLayers: 3, hardChance: 0.25, medChance: 0.45,
    scans: 7, damageLimit: 34, timeLimit: 90,
  },
  {
    level: 3, cols: 9, rows: 7, boneCount: 8,
    minLayers: 3, maxLayers: 3, hardChance: 0.40, medChance: 0.40,
    scans: 6, damageLimit: 28, timeLimit: 110,
  },
  {
    level: 4, cols: 10, rows: 7, boneCount: 9,
    minLayers: 3, maxLayers: 3, hardChance: 0.58, medChance: 0.30,
    scans: 5, damageLimit: 22, timeLimit: 130,
  },
  {
    level: 5, cols: 11, rows: 8, boneCount: 11,
    minLayers: 3, maxLayers: 3, hardChance: 0.75, medChance: 0.20,
    scans: 4, damageLimit: 16, timeLimit: 150,
  },
]

/** 单格遗址状态。 */
export interface FossilCell {
  /** 所在行（0 基）。 */
  r: number
  /** 所在列（0 基）。 */
  c: number
  /** 底层是否埋藏化石骨节。 */
  hasBone: boolean
  /** 剩余沉积层栈（自底向顶，末尾为当前表层）。 */
  layers: Hardness[]
  /** 当前表层剩余清刷时长（秒，无层时为 0）。 */
  layerHp: number
  /** 当前表层完整清刷时长（秒，无层时为 0）。 */
  maxLayerHp: number
  /** 是否所有沉积层均已清净。 */
  exposed: boolean
  /** 是否已被扫描仪探测过。 */
  scanned: boolean
  /** 扫描得到的最近骨节曼哈顿距离（未扫描为 -1，本身含骨为 0）。 */
  scanHint: number
  /** 该骨节裂纹程度（0..1，仅含骨格会升高）。 */
  cracked: number
}

/** 刷子交互状态。 */
export interface BrushState {
  /** 当前对准的格坐标，离开遗址为 null。 */
  cell: CellCoord | null
  /** 是否处于持续按住清刷状态。 */
  active: boolean
  /** 本次连续刷动累计时长（秒，松手清零）。 */
  strokeTime: number
  /** 刷动视觉相位（秒）。 */
  phase: number
}

/** 对局阶段：发掘中 / 单关完成 / 全部通关 / 失败结束。 */
export type GamePhase = 'playing' | 'levelClear' | 'win' | 'over'

/** 失败原因：破损超限或发掘超时。 */
export type FailReason = 'damage' | 'timeout'

/** 考古发掘完整纯逻辑状态。 */
export interface FossilState {
  /** 遗址格子一维数组（行优先 r * cols + c）。 */
  grid: FossilCell[]
  /** 刷子实时状态。 */
  brush: BrushState
  /** 本关累计化石损伤。 */
  damage: number
  /** 本关剩余扫描次数。 */
  scans: number
  /** 本关剩余发掘时间（秒）。 */
  time: number
  /** 当前 1 基关卡号（1..5）。 */
  level: number
  /** 是否失败结束。 */
  over: boolean
  /** 遗址列数。 */
  cols: number
  /** 遗址行数。 */
  rows: number
  /** 显式对局阶段。 */
  phase: GamePhase
  /** 失败原因（未失败时为 null）。 */
  failReason: FailReason | null
  /** 本关允许的损伤上限。 */
  damageLimit: number
  /** 本关总时限（秒）。 */
  timeLimit: number
  /** 本关化石骨节总数。 */
  totalBones: number
  /** 已完全暴露的骨节数。 */
  exposedBones: number
  /** 跨关累计得分。 */
  score: number
  /** 底部状态栏中文提示。 */
  message: string
  /** 注入的确定性伪随机源。 */
  rng: () => number
}

/** 单次清刷的结果摘要。 */
export interface BrushResult {
  /** 是否产生了有效清刷。 */
  applied: boolean
  /** 本次剥离的沉积层数量。 */
  layersRemoved: number
  /** 本次是否刚完整暴露出一格骨节。 */
  exposedBone: boolean
  /** 本次是否磕伤了化石骨骼。 */
  crackedBone: boolean
  /** 本次增加的损伤值。 */
  damageDelta: number
  /** 本次是否达成过关或通关。 */
  cleared: boolean
}

/** 单次扫描的结果摘要。 */
export interface ScanResult {
  /** 是否成功消耗 1 次扫描并揭示目标格。 */
  applied: boolean
  /** 目标格是否藏有化石骨节。 */
  hasBone: boolean
  /** 到最近化石骨节的曼哈顿距离（未生效为 -1）。 */
  nearestBoneDist: number
}

/** 四邻域偏移表（上、右、下、左）。 */
export const DIRS: readonly CellCoord[] = [
  { r: -1, c: 0 },
  { r: 0, c: 1 },
  { r: 1, c: 0 },
  { r: 0, c: -1 },
]

/**
 * mulberry32 确定性伪随机数生成器，返回 [0, 1) 浮点数序列。
 * @param seed - 32 位整数种子。
 * @returns 伪随机采样函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 读取 1 基关卡配置（越界夹取至 [1, LEVEL_COUNT]）。
 * @param level - 1 基关卡号。
 * @returns 对应关卡参数。
 */
export function levelConfig(level: number): LevelConfig {
  const clamped = Math.max(1, Math.min(LEVEL_COUNT, Math.floor(level)))
  return LEVELS[clamped - 1]!
}

/**
 * 将行列坐标转为一维下标。
 * @param cols - 网格列数。
 * @param r - 行号。
 * @param c - 列号。
 * @returns 一维数组下标。
 */
export function cellIndex(cols: number, r: number, c: number): number {
  return r * cols + c
}

/**
 * 安全获取遗址内指定坐标的格子，越界返回 null。
 * @param state - 对局状态。
 * @param r - 行号。
 * @param c - 列号。
 * @returns 对应格子或 null。
 */
export function getCell(state: FossilState, r: number, c: number): FossilCell | null {
  if (r < 0 || r >= state.rows || c < 0 || c >= state.cols) return null
  return state.grid[r * state.cols + c] ?? null
}

/**
 * 查询格子的当前表层硬度，无剩余岩层时返回 null。
 * @param cell - 遗址格子。
 * @returns 表层硬度或 null。
 */
export function topHardness(cell: FossilCell): Hardness | null {
  if (cell.layers.length === 0) return null
  return cell.layers[cell.layers.length - 1]!
}

/**
 * 计算清空一格全部剩余沉积层所需的总刷时（秒）。
 * @param cell - 遗址格子。
 * @returns 剩余总刷时（秒）。
 */
export function remainingBrushTime(cell: FossilCell): number {
  if (cell.layers.length === 0) return 0
  let total = cell.layerHp
  for (let i = 0; i < cell.layers.length - 1; i += 1) {
    total += LAYER_DURATION[cell.layers[i]!]
  }
  return total
}

/**
 * 判断某格最后一层是否已刷薄到可见骨节轮廓（公平视觉提示）。
 * @param cell - 遗址格子。
 * @returns 是否透出骨节轮廓。
 */
export function peeksBone(cell: FossilCell): boolean {
  if (!cell.hasBone || cell.layers.length !== 1 || cell.maxLayerHp <= 0) return false
  return cell.layerHp <= cell.maxLayerHp * PEEK_RATIO
}

/**
 * 使用随机游走生成指定数量的 4-连通化石骨节坐标集合。
 * @param cols - 网格列数。
 * @param rows - 网格行数。
 * @param count - 骨节格数。
 * @param rng - 注入的随机源。
 * @returns 骨节一维下标集合。
 */
function generateSkeleton(cols: number, rows: number, count: number, rng: () => number): Set<number> {
  const target = Math.max(1, Math.min(cols * rows, count))
  const innerR = rows >= 3 ? 1 + Math.floor(rng() * (rows - 2)) : Math.floor(rng() * rows)
  const innerC = cols >= 3 ? 1 + Math.floor(rng() * (cols - 2)) : Math.floor(rng() * cols)
  const start: CellCoord = { r: innerR, c: innerC }
  const bones: CellCoord[] = [start]
  const visited = new Set<number>([cellIndex(cols, start.r, start.c)])

  const freeNeighbors = (pos: CellCoord): CellCoord[] => {
    const out: CellCoord[] = []
    for (const d of DIRS) {
      const nr = pos.r + d.r
      const nc = pos.c + d.c
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue
      if (!visited.has(cellIndex(cols, nr, nc))) out.push({ r: nr, c: nc })
    }
    return out
  }

  while (bones.length < target) {
    // 优先沿末端延伸成脊柱，25% 概率从已有骨节分叉出肋骨或肢节。
    const tip = bones[bones.length - 1]!
    let base = rng() < 0.75 ? tip : bones[Math.floor(rng() * bones.length)]!
    let neighbors = freeNeighbors(base)
    if (neighbors.length === 0) {
      const expandable: CellCoord[] = []
      for (const b of bones) {
        if (freeNeighbors(b).length > 0) expandable.push(b)
      }
      if (expandable.length === 0) break
      base = expandable[Math.floor(rng() * expandable.length)]!
      neighbors = freeNeighbors(base)
    }
    const next = neighbors[Math.floor(rng() * neighbors.length)]!
    bones.push(next)
    visited.add(cellIndex(cols, next.r, next.c))
  }
  return visited
}

/**
 * 按关卡硬度概率为一格生成自底向顶（由硬到软）的沉积层栈。
 * @param cfg - 关卡配置。
 * @param rng - 注入的随机源。
 * @returns 沉积层硬度数组（末尾为表层）。
 */
function generateLayers(cfg: LevelConfig, rng: () => number): Hardness[] {
  const span = cfg.maxLayers - cfg.minLayers + 1
  const count = cfg.minLayers + Math.floor(rng() * span)
  const layers: Hardness[] = []
  for (let i = 0; i < count; i += 1) {
    const u = rng()
    if (u < cfg.hardChance) layers.push(3)
    else if (u < cfg.hardChance + cfg.medChance) layers.push(2)
    else layers.push(1)
  }
  // 深层更硬、表层更软，符合沉积地层且使收尾层更有张力。
  layers.sort((a, b) => b - a)
  return layers
}

/**
 * 创建指定关卡的初始发掘状态。
 * @param rng - 注入的伪随机数生成器（默认 mulberry32(1)）。
 * @param level - 1 基关卡号（默认 1）。
 * @param carryScore - 跨关继承的累计得分（默认 0）。
 * @returns 全新初始化的对局状态。
 */
export function createState(
  rng: () => number = mulberry32(1),
  level = 1,
  carryScore = 0,
): FossilState {
  const cfg = levelConfig(level)
  const bones = generateSkeleton(cfg.cols, cfg.rows, cfg.boneCount, rng)
  const grid: FossilCell[] = []
  for (let r = 0; r < cfg.rows; r += 1) {
    for (let c = 0; c < cfg.cols; c += 1) {
      const layers = generateLayers(cfg, rng)
      const top = layers[layers.length - 1]!
      const hp = LAYER_DURATION[top]
      grid.push({
        r,
        c,
        hasBone: bones.has(cellIndex(cfg.cols, r, c)),
        layers,
        layerHp: hp,
        maxLayerHp: hp,
        exposed: false,
        scanned: false,
        scanHint: -1,
        cracked: 0,
      })
    }
  }
  return {
    grid,
    brush: { cell: null, active: false, strokeTime: 0, phase: 0 },
    damage: 0,
    scans: cfg.scans,
    time: cfg.timeLimit,
    level: cfg.level,
    over: false,
    cols: cfg.cols,
    rows: cfg.rows,
    phase: 'playing',
    failReason: null,
    damageLimit: cfg.damageLimit,
    timeLimit: cfg.timeLimit,
    totalBones: bones.size,
    exposedBones: 0,
    score: carryScore,
    message: '按住左键清刷岩层 · 轻点收尾防磕伤 · S 扫描悬停格',
    rng,
  }
}

/**
 * 推进到下一关（继承累计得分与同一随机源）；若已在末关则回到第 1 关。
 * @param state - 当前状态。
 * @returns 下一关的新状态。
 */
export function advanceLevel(state: FossilState): FossilState {
  const next = state.level >= LEVEL_COUNT ? 1 : state.level + 1
  const carry = state.level >= LEVEL_COUNT ? 0 : state.score
  return createState(state.rng, next, carry)
}

/**
 * 更新刷子悬停位置（越界置空，切换格时清零当前连续刷时）。
 * @param state - 对局状态。
 * @param cell - 悬停格坐标或 null。
 */
export function setBrushCell(state: FossilState, cell: CellCoord | null): void {
  if (cell === null || getCell(state, cell.r, cell.c) === null) {
    state.brush.cell = null
    state.brush.active = false
    state.brush.strokeTime = 0
    return
  }
  const prev = state.brush.cell
  if (prev === null || prev.r !== cell.r || prev.c !== cell.c) {
    state.brush.cell = { r: cell.r, c: cell.c }
    state.brush.strokeTime = 0
  }
}

/**
 * 设置刷子按住/松开状态（松手时清零连续刷时）。
 * @param state - 对局状态。
 * @param active - 是否按住刷动。
 */
export function setBrushActive(state: FossilState, active: boolean): void {
  if (!active || state.phase !== 'playing' || state.over) {
    state.brush.active = false
    state.brush.strokeTime = 0
    return
  }
  if (state.brush.cell !== null) {
    state.brush.active = true
  }
}

/**
 * 在指定格执行一段时长为 dt 的清刷动作（纯逻辑，不推进全局倒计时）。
 * 逐层剥离表层沉积；若在骨节最后一层清净后仍有明显过刷（或在已裸露骨节
 * 上继续清刷），则按过刷时长累计化石损伤并产生裂纹。损伤达到上限即判负，
 * 全部骨节完整暴露且损伤低于上限即过关。
 * @param state - 对局状态。
 * @param cell - 目标格坐标。
 * @param dt - 本次清刷时长（秒）。
 * @returns 本次清刷的事件摘要。
 */
export function brushAt(state: FossilState, cell: CellCoord, dt: number): BrushResult {
  const empty: BrushResult = {
    applied: false,
    layersRemoved: 0,
    exposedBone: false,
    crackedBone: false,
    damageDelta: 0,
    cleared: false,
  }
  if (state.phase !== 'playing' || state.over || dt <= 0) return empty
  const target = getCell(state, cell.r, cell.c)
  if (target === null) return empty

  state.brush.cell = { r: cell.r, c: cell.c }
  state.brush.strokeTime += dt
  state.brush.phase += dt

  const startedExposed = target.layers.length === 0
  let rem = dt
  let layersRemoved = 0
  let exposedBone = false
  let crackedBone = false
  let damageDelta = 0
  let cleared = false

  while (rem > 0 && target.layers.length > 0) {
    if (rem + 1e-9 >= target.layerHp) {
      rem = Math.max(0, rem - target.layerHp)
      target.layers.pop()
      layersRemoved += 1
      if (target.layers.length > 0) {
        const nextH = target.layers[target.layers.length - 1]!
        target.layerHp = LAYER_DURATION[nextH]
        target.maxLayerHp = target.layerHp
      } else {
        target.layerHp = 0
        target.maxLayerHp = 0
        target.exposed = true
        if (target.hasBone) {
          exposedBone = true
          state.exposedBones += 1
          state.score += 40
        }
        break
      }
    } else {
      target.layerHp -= rem
      rem = 0
    }
  }

  if (target.layers.length === 0 && target.hasBone && rem > 0) {
    const overshoot = startedExposed ? rem : Math.max(0, rem - FINAL_BREAK_GRACE)
    if (overshoot > 0) {
      damageDelta = overshoot * BONE_DAMAGE_RATE
      state.damage += damageDelta
      target.cracked = Math.min(1, target.cracked + damageDelta / 15)
      crackedBone = true
      state.message = '警告：过刷磕伤化石！'
    }
  }

  if (state.damage >= state.damageLimit) {
    state.over = true
    state.phase = 'over'
    state.failReason = 'damage'
    state.brush.active = false
    state.message = '化石受损达到上限，发掘失败'
  } else if (state.exposedBones >= state.totalBones) {
    const bonus = Math.round(
      120 * state.level +
      state.time * 2 +
      (state.damageLimit - state.damage) * 4 +
      state.scans * 15,
    )
    state.score += bonus
    state.brush.active = false
    cleared = true
    if (state.level >= LEVEL_COUNT) {
      state.phase = 'win'
      state.message = '五座遗址全部发掘完成！'
    } else {
      state.phase = 'levelClear'
      state.message = '第 ' + state.level + ' 关化石完整出土！'
    }
  } else if (exposedBone && !crackedBone) {
    state.message = '露出骨节（' + state.exposedBones + '/' + state.totalBones + '）'
  } else if (layersRemoved > 0 && target.layers.length === 1 && target.hasBone) {
    state.message = '仅剩最后一层岩层，请短刷轻点收尾'
  } else if (layersRemoved > 0 && target.layers.length === 0 && !target.hasBone) {
    state.message = '已清至基岩，此格无化石'
  }

  return {
    applied: true,
    layersRemoved,
    exposedBone,
    crackedBone,
    damageDelta,
    cleared,
  }
}

/**
 * 使用扫描仪探测指定格，揭示该格是否藏有化石及到最近骨节的曼哈顿距离。
 * 已扫描、已清净、无余量或非进行中时返回 applied: false 且不消耗次数。
 * @param state - 对局状态。
 * @param cell - 被扫描格坐标。
 * @returns 扫描结果摘要。
 */
export function scan(state: FossilState, cell: CellCoord): ScanResult {
  if (state.phase !== 'playing' || state.over || state.scans <= 0) {
    return { applied: false, hasBone: false, nearestBoneDist: -1 }
  }
  const target = getCell(state, cell.r, cell.c)
  if (target === null || target.scanned || target.exposed) {
    return {
      applied: false,
      hasBone: target !== null && target.hasBone,
      nearestBoneDist: target !== null ? target.scanHint : -1,
    }
  }
  state.scans -= 1
  target.scanned = true
  let best = Number.POSITIVE_INFINITY
  for (const g of state.grid) {
    if (!g.hasBone) continue
    const d = Math.abs(g.r - target.r) + Math.abs(g.c - target.c)
    if (d < best) best = d
  }
  const nearestBoneDist = Number.isFinite(best) ? best : -1
  target.scanHint = nearestBoneDist
  if (target.hasBone) {
    state.message = '扫描发现化石！请短刷轻点防磕伤'
  } else {
    state.message = '扫描：此处无骨（距最近化石 ' + nearestBoneDist + ' 格）'
  }
  return { applied: true, hasBone: target.hasBone, nearestBoneDist }
}

/**
 * 推进一帧发掘逻辑：扣减剩余时间、判定超时，并在刷子按住时调用 brushAt。
 * @param state - 对局状态。
 * @param dt - 帧时长（秒）。
 * @returns 本帧若发生清刷则返回其 BrushResult，否则返回 null。
 */
export function step(state: FossilState, dt: number): BrushResult | null {
  if (state.phase !== 'playing' || state.over || dt <= 0) return null
  state.time = Math.max(0, state.time - dt)
  if (state.time <= 0) {
    state.over = true
    state.phase = 'over'
    state.failReason = 'timeout'
    state.brush.active = false
    state.message = '发掘时间耗尽，遗址封存'
    return null
  }
  if (state.brush.active && state.brush.cell !== null) {
    return brushAt(state, state.brush.cell, dt)
  }
  state.brush.strokeTime = 0
  return null
}
