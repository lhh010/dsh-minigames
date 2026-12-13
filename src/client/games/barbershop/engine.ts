/**
 * 理发师(barbershop)纯逻辑:顾客头发以头皮圆心为极点,按角度切成 BANDS 条
 * 径向发束(角度 → 长度)。目标发型是每条发束的目标长度(虚线轮廓),推子
 * 经过处把发束剪到推子所在半径;误差 = 多剪 + 漏剪(按每束偏差 / 固定尺度
 * 归一成百分比),推子压到头皮再按束计刮伤。每关一位顾客,限时内推剪并结算,
 * 误差不超容差即过关;5 关容差收紧、轮廓更复杂、时间更短。随机源一律来自
 * 注入的 mulberry32,引擎无 DOM、无全局状态,整局可由种子复现。
 */

/** 逻辑画布宽 px。 */
export const VIEW_W = 640
/** 逻辑画布高 px。 */
export const VIEW_H = 420
/** 关卡总数(参数表长度)。 */
export const LEVEL_COUNT = 8
/** 头皮圆心横坐标。 */
export const HEAD_X = 310
/** 头皮圆心纵坐标。 */
export const HEAD_Y = 214
/** 头皮半径 px(发束起点)。 */
export const SCALP_R = 58
/** 径向发束条数。 */
export const BANDS = 56
/** 发区起始角(弧度,后颈处)。 */
export const HAIR_START = Math.PI * 0.78
/** 发区终止角(弧度,额前发际)。 */
export const HAIR_END = Math.PI * 1.88
/** 相邻发束的角步长(弧度)。 */
export const BAND_STEP = (HAIR_END - HAIR_START) / BANDS
/** 未剪时的原始发长 px。 */
export const HAIR_MAX = 70
/** 推子刀头半角宽(弧度,略小于单束间距以便精准修尖)。 */
export const BLADE_ARC = BAND_STEP * 0.75
/** 误差归一尺度:每束 px。 */
export const ERROR_SCALE = 40
/** 每条刮伤发束追加的误差百分点。 */
export const SKIN_PENALTY = 2
/** 过关/未过关横幅停留秒数。 */
export const RESULT_SECONDS = 1.4

/** 发型编号。 */
export type StyleId = 'bob' | 'pixie' | 'bowl' | 'mullet' | 'spiky' | 'mohawk' | 'wavy' | 'fauxhawk' | 'lightning' | 'crown' | 'feather'

/** 发型的中文名。 */
export const STYLE_NAMES: Record<StyleId, string> = {
  bob: '齐耳短发',
  pixie: '精灵短发',
  bowl: '锅盖头',
  mullet: '鲻鱼头',
  spiky: '锯齿刺头',
  mohawk: '莫西干',
  wavy: '波浪卷',
  fauxhawk: '假莫西干',
  lightning: '闪电纹',
  crown: '王冠头',
  feather: '羽层次',
}

/** 单关参数。 */
export interface LevelSpec {
  /** 过关允许的最大误差百分比。 */
  tolerance: number
  /** 本关限时(秒)。 */
  time: number
  /** 本关随机抽取的发型池。 */
  styles: readonly StyleId[]
}

/** 8 关参数:容差递减、限时递减、发型轮廓由简入繁(6-8 关为硬核发型高难关)。 */
export const LEVELS: readonly LevelSpec[] = [
  // 前 5 关为原难度曲线(容差略收紧),第 6-8 关为高难关:硬核发型 + 严容差 + 短限时。
  { tolerance: 24, time: 32, styles: ['bob', 'pixie'] },
  { tolerance: 20, time: 28, styles: ['bob', 'bowl', 'mullet'] },
  { tolerance: 17, time: 24, styles: ['bowl', 'mullet', 'wavy'] },
  { tolerance: 14, time: 21, styles: ['spiky', 'wavy', 'mohawk'] },
  { tolerance: 12, time: 18, styles: ['spiky', 'mohawk', 'wavy'] },
  { tolerance: 11, time: 17, styles: ['fauxhawk', 'feather', 'wavy'] },
  { tolerance: 10, time: 15, styles: ['lightning', 'feather', 'crown'] },
  { tolerance: 9, time: 13, styles: ['lightning', 'crown'] },
]

/** 局面阶段:推剪 / 结算横幅 / 失败终局 / 胜利终局。 */
export type Phase = 'cutting' | 'result' | 'over' | 'won'

/** 推子状态(逻辑坐标)。 */
export interface Blade {
  /** 刀头横坐标。 */
  x: number
  /** 刀头纵坐标。 */
  y: number
  /** 是否按住推剪中。 */
  cutting: boolean
}

/** 误差明细(均为百分比)。 */
export interface ErrorBreakdown {
  /** 多剪(比目标短)的偏差百分比。 */
  overCut: number
  /** 漏剪(比目标长)的偏差百分比。 */
  underCut: number
  /** 刮伤头皮追加的惩罚百分比。 */
  skin: number
  /** 三项合计总误差百分比。 */
  total: number
}

/** 理发师的完整可测状态。 */
export interface BarbershopState {
  /** 当前关卡(1 起)。 */
  level: number
  /** 当前阶段。 */
  phase: Phase
  /** 是否已失败终局。 */
  over: boolean
  /** 本关目标发型。 */
  style: StyleId
  /** 目标轮廓:每条发束的目标长度 px。 */
  targetOutline: number[]
  /** 当前发长:每条发束的实时长度 px(恒 ≥ 0)。 */
  hairBands: number[]
  /** 每条发束是否已被推子刮伤头皮。 */
  skinHit: boolean[]
  /** 推子位置与开关。 */
  blade: Blade
  /** 当前总误差百分比(每次推剪后刷新)。 */
  cutError: number
  /** 刮伤头皮的发束条数。 */
  skinPenalty: number
  /** 本关剩余时间(秒)。 */
  time: number
  /** 累计总分。 */
  score: number
  /** 各关得分记录。 */
  levelScores: number[]
  /** 最近一次结算是否达标过关。 */
  passed: boolean
  /** 结算横幅剩余停留秒数。 */
  resultTimer: number
  /** 本位顾客的肤色编号(0..3,由随机源确定)。 */
  skinTone: number
  /** 本位顾客的发色编号(0..4,由随机源确定)。 */
  hairTone: number
  /** 注入的随机源。 */
  rng: () => number
}

/**
 * mulberry32 确定性伪随机数发生器。
 * @param seed 32 位非负整数种子。
 * @returns 返回 0..1 均匀随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 计算第 index 条发束的中心角。
 * @param index 发束下标(0..BANDS-1)。
 * @returns 弧度,位于 HAIR_START..HAIR_END。
 */
export function bandAngle(index: number): number {
  return HAIR_START + (index + 0.5) * BAND_STEP
}

/**
 * 计算两个角度在圆周上的最短夹角绝对值。
 * @param a 角度一(弧度)。
 * @param b 角度二(弧度)。
 * @returns 非负夹角(0..π)。
 */
function angleDiff(a: number, b: number): number {
  const turn = Math.PI * 2
  let d = ((a - b) % turn + turn) % turn
  if (d > Math.PI) d = turn - d
  return d
}

/**
 * 把发束长度钳位到合法范围 [10, HAIR_MAX - 4]。
 * @param len 原始长度。
 * @returns 合法目标长度。
 */
function clampTarget(len: number): number {
  return Math.min(HAIR_MAX - 4, Math.max(10, len))
}

/**
 * 生成一种发型的平滑目标轮廓(整体参数由注入随机源决定)。
 * @param style 发型编号。
 * @param rng 注入随机源。
 * @returns 长度为 BANDS 的目标长度数组。
 */
export function styleOutline(style: StyleId, rng: () => number): number[] {
  const out: number[] = []
  const p1 = rng()
  const p2 = rng()
  const spikes = 4 + Math.floor(p1 * 3)
  const waveCycles = 2.5 + Math.floor(p1 * 3) * 0.5
  for (let i = 0; i < BANDS; i += 1) {
    const u = (i + 0.5) / BANDS
    let len = 36
    if (style === 'bob') {
      const base = 36 + p1 * 10
      const taper = u > 0.84 ? 1 - ((u - 0.84) / 0.16) * 0.42 : 1
      const fullness = 1 + 0.14 * Math.sin(u * Math.PI)
      len = base * taper * fullness
    } else if (style === 'pixie') {
      const base = 13 + p1 * 5
      const crown = 7 * Math.sin(u * Math.PI)
      const bangs = u > 0.78 ? (u - 0.78) * 28 : 0
      len = base + crown + bangs
    } else if (style === 'bowl') {
      const dome = 42 + p1 * 9
      const edge = 12 + p2 * 4
      len = u < 0.14 || u > 0.82 ? edge : dome + 4 * Math.sin(u * Math.PI)
    } else if (style === 'mullet') {
      const back = 48 + p1 * 10
      const front = 13 + p2 * 5
      const k = Math.min(1, Math.max(0, (u - 0.18) / 0.62))
      const smooth = k * k * (3 - 2 * k)
      len = back + (front - back) * smooth
    } else if (style === 'spiky') {
      const phase = (u * spikes) % 1
      const tri = phase < 0.5 ? phase * 2 : (1 - phase) * 2
      const low = 16 + p2 * 5
      const amp = 26 + p1 * 10
      len = low + tri * amp
    } else if (style === 'mohawk') {
      const lo = 0.28 + p2 * 0.06
      const hi = 0.64 + p2 * 0.06
      const crest = 52 + p1 * 10
      const shaved = 10 + p2 * 3
      if (u >= lo && u <= hi) {
        const mid = (u - lo) / (hi - lo)
        len = crest - 8 * Math.pow(mid * 2 - 1, 2)
      } else {
        len = shaved
      }
    } else if (style === 'fauxhawk') {
      // 假莫西干:两侧剃短但留渐变坡,顶部双峰(比莫西干多一道谷)。
      const lo = 0.2 + p2 * 0.06
      const hi = 0.8 - p2 * 0.06
      const crest = 46 + p1 * 12
      if (u >= lo && u <= hi) {
        const mid = (u - lo) / (hi - lo)
        const twin = Math.abs(Math.sin(mid * Math.PI * 2))
        len = 14 + crest * twin
      } else {
        len = 16 + p2 * 4
      }
    } else if (style === 'lightning') {
      // 闪电纹:陡峭方波,高低台交替且台阶边缘垂直(推子必须精确起落)。
      const step = Math.floor(u * (5 + Math.floor(p1 * 3)))
      const high = step % 2 === 0
      const hi = 52 + p1 * 10
      const lo = 12 + p2 * 4
      len = high ? hi : lo
      if (step > 0) {
        // 紧邻台阶边缘做 1 格过渡,避免纯垂直不可达。
        const edge = (u * (5 + Math.floor(p1 * 3))) % 1
        if (edge < 0.08) len = high ? lo + (hi - lo) * (edge / 0.08) : hi - (hi - lo) * (edge / 0.08)
      }
    } else if (style === 'crown') {
      // 王冠头:高基座上等距尖齿,齿尖窄、齿谷深。
      const teeth = 5 + Math.floor(p1 * 2)
      const phase = (u * teeth) % 1
      const spike = Math.pow(Math.max(0, 1 - Math.abs(phase - 0.5) * 3.2), 1.6)
      const base = 30 + p2 * 6
      len = base + (26 + p1 * 8) * spike
    } else if (style === 'feather') {
      // 羽层次:高频锯齿叠加低频起伏,尖端参差(最考验逐束精度)。
      const teeth = 8 + Math.floor(p1 * 4)
      const phase = (u * teeth) % 1
      const saw = phase < 0.6 ? phase / 0.6 : (1 - phase) / 0.4
      const swell = 1 + 0.3 * Math.sin(u * Math.PI * 3)
      const base = 18 + p2 * 5
      len = base + (28 + p1 * 8) * saw * swell
    } else {
      const base = 30 + p2 * 6
      const amp = 14 + p1 * 6
      len = base + amp * Math.sin(u * Math.PI * 2 * waveCycles)
    }
    out.push(clampTarget(len))
  }
  return out
}

/**
 * 读取指定关卡参数(越界钳位到 1..LEVEL_COUNT)。
 * @param level 关卡(1 起)。
 * @returns 对应关卡参数。
 */
export function levelOf(level: number): LevelSpec {
  return LEVELS[Math.min(LEVELS.length, Math.max(1, level)) - 1]!
}

/**
 * 按当前关卡为新顾客生成目标发型并恢复满头长发。
 * @param state 游戏状态(原地修改)。
 */
function dressCustomer(state: BarbershopState): void {
  const spec = levelOf(state.level)
  const style = spec.styles[Math.floor(state.rng() * spec.styles.length)] ?? 'bob'
  state.style = style
  state.targetOutline = styleOutline(style, state.rng)
  state.skinTone = Math.floor(state.rng() * 4)
  state.hairTone = Math.floor(state.rng() * 5)
  state.hairBands = []
  state.skinHit = []
  for (let i = 0; i < BANDS; i += 1) {
    state.hairBands.push(HAIR_MAX)
    state.skinHit.push(false)
  }
  state.time = spec.time
  state.passed = false
  state.resultTimer = 0
  state.blade.cutting = false
  refreshError(state)
}

/**
 * 创建第 1 关的初始状态。
 * @param rng 注入的确定性随机源。
 * @returns 初始化完成的理发师状态。
 */
export function createState(rng: () => number): BarbershopState {
  const state: BarbershopState = {
    level: 1,
    phase: 'cutting',
    over: false,
    style: 'bob',
    targetOutline: [],
    hairBands: [],
    skinHit: [],
    blade: { x: HEAD_X + SCALP_R + 104, y: HEAD_Y - 12, cutting: false },
    cutError: 0,
    skinPenalty: 0,
    time: 0,
    score: 0,
    levelScores: [],
    passed: false,
    resultTimer: 0,
    skinTone: 0,
    hairTone: 0,
    rng,
  }
  dressCustomer(state)
  return state
}

/**
 * 推子在极坐标 (angle, radius) 处修剪:刀头半角宽内、且发长超过推子半径的
 * 发束被剪到 radius - SCALP_R(不低于 0,永不穿透头皮);半径小于 SCALP_R
 * 时记作刮伤头皮。
 * @param state 游戏状态(原地修改)。
 * @param angle 推子相对头皮圆心的极角(弧度)。
 * @param radius 推子到头皮圆心的距离 px。
 * @returns 本次实际修剪或新刮伤的发束条数;非推剪阶段返回 0。
 */
export function trim(state: BarbershopState, angle: number, radius: number): number {
  if (state.phase !== 'cutting') return 0
  const len = Math.max(0, radius - SCALP_R)
  const skin = radius < SCALP_R
  let cut = 0
  for (let i = 0; i < BANDS; i += 1) {
    if (angleDiff(bandAngle(i), angle) > BLADE_ARC) continue
    const before = state.hairBands[i]!
    let changed = false
    if (len < before) {
      state.hairBands[i] = len
      changed = true
    }
    if (skin && !state.skinHit[i]) {
      state.skinHit[i] = true
      state.hairBands[i] = 0
      changed = true
    }
    if (changed) cut += 1
  }
  if (cut > 0) refreshError(state)
  return cut
}

/**
 * 推子在逻辑画布坐标 (x, y) 处修剪一次。
 * @param state 游戏状态(原地修改)。
 * @param x 逻辑横坐标。
 * @param y 逻辑纵坐标。
 * @returns 修剪或刮伤的发束条数。
 */
export function trimAt(state: BarbershopState, x: number, y: number): number {
  return trim(state, Math.atan2(y - HEAD_Y, x - HEAD_X), Math.hypot(x - HEAD_X, y - HEAD_Y))
}

/**
 * 推子按住从 (x0, y0) 拖到 (x1, y1):沿线段每 3px 采样一次,快速拖动不漏剪。
 * @param state 游戏状态(原地修改,同时更新推子坐标)。
 * @param x0 起点横坐标。
 * @param y0 起点纵坐标。
 * @param x1 终点横坐标。
 * @param y1 终点纵坐标。
 * @returns 整段轨迹累计修剪或刮伤的发束次数。
 */
export function trimLine(state: BarbershopState, x0: number, y0: number, x1: number, y1: number): number {
  const dist = Math.hypot(x1 - x0, y1 - y0)
  const steps = Math.max(1, Math.ceil(dist / 3))
  let cut = 0
  for (let k = 1; k <= steps; k += 1) {
    const t = k / steps
    cut += trimAt(state, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
  }
  state.blade.x = x1
  state.blade.y = y1
  return cut
}

/**
 * 纯函数计算当前轮廓误差明细(不修改状态)。
 * @param state 游戏状态。
 * @returns 多剪 / 漏剪 / 刮伤惩罚 / 总误差百分比。
 */
export function evaluateError(state: BarbershopState): ErrorBreakdown {
  let overCut = 0
  let underCut = 0
  let skinCount = 0
  for (let i = 0; i < BANDS; i += 1) {
    const diff = state.targetOutline[i]! - state.hairBands[i]!
    if (diff > 0) overCut += diff
    else underCut -= diff
    if (state.skinHit[i]) skinCount += 1
  }
  const scale = BANDS * ERROR_SCALE
  const overPct = (overCut / scale) * 100
  const underPct = (underCut / scale) * 100
  const skinPct = skinCount * SKIN_PENALTY
  return { overCut: overPct, underCut: underPct, skin: skinPct, total: overPct + underPct + skinPct }
}

/**
 * 用 evaluateError 刷新状态中的 cutError 与 skinPenalty 缓存字段。
 * @param state 游戏状态(原地修改)。
 */
function refreshError(state: BarbershopState): void {
  const e = evaluateError(state)
  state.cutError = e.total
  state.skinPenalty = Math.round(e.skin / SKIN_PENALTY)
}

/**
 * 结束本关推剪并结算(限时耗尽或玩家主动交卷);非推剪阶段无操作。
 * @param state 游戏状态(原地修改)。
 */
export function finishCut(state: BarbershopState): void {
  if (state.phase !== 'cutting') return
  const e = evaluateError(state)
  state.cutError = e.total
  state.skinPenalty = Math.round(e.skin / SKIN_PENALTY)
  state.passed = e.total <= levelOf(state.level).tolerance
  const pts = state.passed ? Math.max(10, 100 - Math.round(e.total)) : 0
  state.levelScores.push(pts)
  state.score += pts
  state.phase = 'result'
  state.resultTimer = RESULT_SECONDS
  state.blade.cutting = false
}

/**
 * 结算横幅结束后推进局面:未达标失败终局,第 5 关达标胜利,否则进入下一关。
 * @param state 游戏状态(原地修改)。
 */
function advanceLevel(state: BarbershopState): void {
  if (!state.passed) {
    state.phase = 'over'
    state.over = true
    return
  }
  if (state.level >= LEVEL_COUNT) {
    state.phase = 'won'
    return
  }
  state.level += 1
  state.phase = 'cutting'
  dressCustomer(state)
}

/**
 * 推进时间步:推剪阶段递减限时并在归零时自动结算;结算阶段计时后推进关卡。
 * 终局阶段无操作。
 * @param state 游戏状态(原地修改)。
 * @param dt 步长秒(负数按 0 处理)。
 */
export function step(state: BarbershopState, dt: number): void {
  const clamped = Math.max(0, dt)
  if (state.phase === 'cutting') {
    state.time = Math.max(0, state.time - clamped)
    if (state.time <= 0) finishCut(state)
  } else if (state.phase === 'result') {
    state.resultTimer -= clamped
    if (state.resultTimer <= 0) advanceLevel(state)
  }
}
