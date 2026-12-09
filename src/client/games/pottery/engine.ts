/**
 * 拉坯陶艺 (Pottery) 纯逻辑。转轮侧视：坯体沿中轴左右对称，按带
 * (band)离散成若干高度层，每层一个半径。按住鼠标向外推（半径增大）、
 * 松手后泥料自然收缩（超过目标的部分缓慢回落）；↑/↓ 或滚轮切换当前
 * 工作带。把某带推得远超目标曲线会开裂（出现偏差），需轻轻松劲修复。
 * 3 件作品进窑烧制计分，平均误差低于阈值过关；共 5 关。无 DOM、无
 * 定时器，随机性全部来自注入的 mulberry32。
 */

/** 起始半径（新坯每带从此开始）。 */
export const BASE_R = 46
/** 半径下限。 */
export const MIN_R = 16
/** 半径上限。 */
export const MAX_R = 118
/** 按住时半径增长速度（px/秒）。 */
export const PUSH_RATE = 40
/** 松手后超目标部分的自然收缩速度（px/秒，只降不升）。 */
export const SLUMP_RATE = 3.2
/** 超出目标多少开始开裂（px）。 */
export const CRACK_MARGIN = 16
/** 开裂累积速度（每秒）。 */
export const CRACK_RATE = 0.7
/** 松劲修复速度（每秒）。 */
export const REPAIR_RATE = 0.55
/** 满裂纹折算的误差惩罚（px）。 */
export const CRACK_PENALTY = 9
/** 每关需完成的作品数。 */
export const PIECES_PER_LEVEL = 3
/** 关卡总数。 */
export const LEVEL_COUNT = 5

/** 单关参数：带数（更高更瘦的曲线）、容差、过关阈值、目标曲线振幅。 */
export interface PotteryLevel {
  /** 高度带数量（越大作品越高）。 */
  bands: number
  /** 容差带半宽（px），渲染与评分共用。 */
  tolerance: number
  /** 三件作品平均误差的过关阈值（px/带）。 */
  threshold: number
  /** 目标曲线振幅系数（后期更平缓）。 */
  amp: number
}

/** 五个关卡：带数渐增、容差渐窄、曲线变化渐缓。 */
export const LEVELS: readonly PotteryLevel[] = [
  { bands: 12, tolerance: 9, threshold: 6, amp: 1 },
  { bands: 14, tolerance: 7.5, threshold: 5, amp: 0.88 },
  { bands: 16, tolerance: 6, threshold: 4, amp: 0.78 },
  { bands: 18, tolerance: 5, threshold: 3.4, amp: 0.7 },
  { bands: 20, tolerance: 4.2, threshold: 2.9, amp: 0.64 },
]

/**
 * 取 1 基关卡参数（越界循环）。
 * @param level - 1 基关卡号。
 * @returns 该关参数。
 */
export function levelConfig(level: number): PotteryLevel {
  return LEVELS[((level - 1) % LEVELS.length + LEVELS.length) % LEVELS.length]!
}

/** 对局状态（纯数据，引擎函数就地更新）。 */
export interface PotteryState {
  /** 1 基关卡号。 */
  level: number
  /** 本关第几件作品（0 基）。 */
  piece: number
  /** 每带当前半径（index 0 = 底部）。 */
  bands: number[]
  /** 每带裂纹程度 0..1。 */
  crack: number[]
  /** 目标曲线每带半径。 */
  target: number[]
  /** 当前工作带下标。 */
  workBand: number
  /** 本关已进窑作品数。 */
  fired: number
  /** 已进窑各件的平均误差。 */
  results: number[]
  /** 累计得分。 */
  score: number
  /** 失败（未达标）结束。 */
  over: boolean
  /** 通过全部关卡。 */
  win: boolean
  /** 注入的伪随机源（目标曲线生成）。 */
  rng: () => number
}

/** mulberry32 伪随机数发生器：小而快，同 seed 序列确定。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x9e3779f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 生成一条目标曲线：基线叠加两支随机相位/频率的正弦并夹取到
 * 合法半径区间，保证曲线连续平滑。
 * @param rng - 伪随机源。
 * @param level - 1 基关卡号。
 * @returns 每带目标半径（长度 = 该关带数）。
 */
export function generateTarget(rng: () => number, level: number): number[] {
  const cfg = levelConfig(level)
  const n = cfg.bands
  const a1 = (12 + rng() * 18) * cfg.amp
  const a2 = (4 + rng() * 10) * cfg.amp
  const f1 = 1 + Math.floor(rng() * 2)
  const f2 = 3 + Math.floor(rng() * 3)
  const p1 = rng() * Math.PI * 2
  const p2 = rng() * Math.PI * 2
  const out: number[] = []
  for (let i = 0; i < n; i += 1) {
    const u = i / (n - 1)
    const r = BASE_R + a1 * Math.sin(u * Math.PI * f1 + p1) + a2 * Math.sin(u * Math.PI * f2 + p2)
    out.push(Math.min(MAX_R - 8, Math.max(MIN_R + 4, r)))
  }
  return out
}

/**
 * 新开一关（重置坯体、目标与工作带，保留累计分与随机源）。
 * @param state - 状态（就地更新）。
 */
function startLevel(state: PotteryState): void {
  const cfg = levelConfig(state.level)
  state.target = generateTarget(state.rng, state.level)
  state.bands = new Array<number>(cfg.bands).fill(BASE_R)
  state.crack = new Array<number>(cfg.bands).fill(0)
  state.workBand = 0
  state.piece = 0
  state.fired = 0
  state.results = []
}

/**
 * 创建对局：从第 1 关第 1 件开始。
 * @param rng - 注入的伪随机源（测试传 mulberry32）。
 * @param level - 起始 1 基关卡号（默认 1）。
 * @returns 初始状态。
 */
export function createState(rng: () => number, level = 1): PotteryState {
  const state: PotteryState = {
    level,
    piece: 0,
    bands: [],
    crack: [],
    target: [],
    workBand: 0,
    fired: 0,
    results: [],
    score: 0,
    over: false,
    win: false,
    rng,
  }
  startLevel(state)
  return state
}

/**
 * 当前作品平均误差：每带偏差 |半径-目标| 加裂纹惩罚，取带均值。
 * @param state - 对局状态。
 * @returns 平均误差（px/带，越小越好）。
 */
export function evaluateError(state: PotteryState): number {
  let sum = 0
  for (let i = 0; i < state.bands.length; i += 1) {
    sum += Math.abs(state.bands[i]! - state.target[i]!) + state.crack[i]! * CRACK_PENALTY
  }
  return sum / state.bands.length
}

/**
 * 推进一帧。
 * @param state - 状态（就地更新）。
 * @param dt - 帧间隔秒（上游已钳制）。
 * @param press - 是否按住向外推（只作用于工作带）。
 * @param bandDelta - 工作带移动步数（边沿触发，负向上、正向下）。
 */
export function step(state: PotteryState, dt: number, press: boolean, bandDelta: number): void {
  if (state.over || state.win) return
  const n = state.bands.length
  state.workBand = Math.min(n - 1, Math.max(0, state.workBand + bandDelta))
  for (let i = 0; i < n; i += 1) {
    const t = state.target[i]!
    if (press && i === state.workBand) {
      const r = Math.min(MAX_R, state.bands[i]! + PUSH_RATE * dt)
      state.bands[i] = r
      if (r > t + CRACK_MARGIN) {
        state.crack[i] = Math.min(1, state.crack[i]! + CRACK_RATE * dt)
      }
    } else {
      // 自然收缩：只有超过目标的部分缓慢回落，低于目标不动。
      if (state.bands[i]! > t) {
        state.bands[i] = Math.max(t, state.bands[i]! - SLUMP_RATE * dt)
      }
      if (state.crack[i]! > 0) {
        state.crack[i] = Math.max(0, state.crack[i]! - REPAIR_RATE * dt)
      }
    }
  }
}

/**
 * 进窑烧制当前作品：记录误差、计分；三件烧完判过关/失败，过关则
 * 进入下一关（或通关），未达标则 over。
 * @param state - 状态（就地更新）。
 */
export function firePiece(state: PotteryState): void {
  if (state.over || state.win || state.fired >= PIECES_PER_LEVEL) return
  const avg = evaluateError(state)
  state.results.push(avg)
  state.fired += 1
  state.score += Math.max(0, Math.round(100 - avg * 10))
  const cfg = levelConfig(state.level)
  if (state.fired < PIECES_PER_LEVEL) {
    // 下一件：换一条目标曲线，坯体重置。
    state.piece += 1
    state.target = generateTarget(state.rng, state.level)
    state.bands = new Array<number>(cfg.bands).fill(BASE_R)
    state.crack = new Array<number>(cfg.bands).fill(0)
    state.workBand = 0
    return
  }
  const levelAvg = state.results.reduce((a, b) => a + b, 0) / state.results.length
  if (levelAvg > cfg.threshold) {
    state.over = true
    return
  }
  if (state.level >= LEVEL_COUNT) {
    state.win = true
  } else {
    state.level += 1
    startLevel(state)
  }
}
