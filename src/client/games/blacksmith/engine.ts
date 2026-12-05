/**
 * 打铁锻造(blacksmith)纯逻辑:横移工件在三个工位之间控温——右侧熔炉快速
 * 升温、中央铁砧缓慢降温、左侧水槽快速冷却。点击=锤击(仅铁砧区有效):
 * 每锤质量取决于瞬时温度与工作带 [lo,hi] 的接近度(带心满分);随锤数
 * 增加带变窄且整体漂移。温度超上限持续积累过热值,满则开裂报废;冷锤
 * (低于 lo)积累形变扣分。N 锤成型后进入淬火阶段:水槽窗口按固定周期
 * 起伏,入水时机在窗内得淬火加成。每关 3 件工件,平均质量 ≥ 阈值过关;
 * 关卡递增锤数、带更窄、过热更快。随机源一律来自注入的 mulberry32,
 * 引擎本身无 DOM、无全局状态,整局可由种子复现。
 */

/** 逻辑画布宽 px。 */
export const VIEW_W = 640
/** 逻辑画布高 px。 */
export const VIEW_H = 420
/** 关卡总数(参数表长度)。 */
export const LEVEL_COUNT = 5
/** 每关工件数。 */
export const PIECES_PER_LEVEL = 3
/** 工作带基础中心(归一化温度 0..1)。 */
export const BASE_CENTER = 0.62
/** 过热判定温度上限。 */
export const OVERHEAT_T = 0.9
/** 熔炉升温速率(温度/秒)。 */
export const FORGE_HEAT = 0.85
/** 铁砧降温速率(温度/秒)。 */
export const ANVIL_COOL = 0.06
/** 水槽降温速率(温度/秒)。 */
export const TANK_COOL = 0.55
/** 过热衰减速率(每秒)。 */
export const OVERHEAT_DECAY = 0.25
/** 每次冷锤累积的形变量。 */
export const COLD_PENALTY = 0.03
/** 淬火窗口加成上限。 */
export const QUENCH_BONUS = 0.12
/** 淬火窗口周期(秒)。 */
export const QUENCH_PERIOD = 2.4
/** 淬火窗口半宽(占周期的比例)。 */
export const QUENCH_HALF = 0.18
/** 结算横幅停留时长(秒)。 */
export const RESULT_MS = 1.1

/** 单关参数。 */
export interface LevelSpec {
  /** 本关每件工件所需锤数 N。 */
  strikes: number
  /** 工作带初始半宽(归一化温度)。 */
  width: number
  /** 带中心随锤数的总漂移幅度。 */
  drift: number
  /** 过热积累系数(越大越快开裂)。 */
  overheatRate: number
  /** 过关所需平均质量。 */
  threshold: number
}

/** 5 关参数:锤数递增、带更窄、漂移更大、过热更快。 */
export const LEVELS: readonly LevelSpec[] = [
  { strikes: 4, width: 0.15, drift: 0.04, overheatRate: 0.5, threshold: 0.5 },
  { strikes: 5, width: 0.12, drift: 0.06, overheatRate: 0.7, threshold: 0.55 },
  { strikes: 6, width: 0.1, drift: 0.08, overheatRate: 0.9, threshold: 0.58 },
  { strikes: 7, width: 0.085, drift: 0.1, overheatRate: 1.1, threshold: 0.6 },
  { strikes: 8, width: 0.07, drift: 0.12, overheatRate: 1.4, threshold: 0.62 },
]

/** 工件所在工位。 */
export type Zone = 'tank' | 'anvil' | 'forge'
/** 局面阶段:锻打 / 等待淬火 / 结算横幅 / 失败终局 / 胜利终局。 */
export type Phase = 'forging' | 'quench' | 'result' | 'over' | 'won'
/** 结算横幅的种类。 */
export type ResultKind = 'piece' | 'crack' | 'pass'

/** 打铁锻造的完整可测状态(渲染辅助字段除外,引擎一概不改)。 */
export interface BlacksmithState {
  /** 关卡(1 起)。 */
  level: number
  /** 本关第几件工件(1 起)。 */
  piece: number
  /** 已完成的锤数(0..N)。 */
  strike: number
  /** 归一化温度 0..1。 */
  temp: number
  /** 过热积累值 0..1,满 1 开裂。 */
  overheat: number
  /** 本件工件累积形变(扣分项)。 */
  distortion: number
  /** 当前工位。 */
  zone: Zone
  /** 阶段。 */
  phase: Phase
  /** 本关流逝时间(秒),驱动淬火窗口。 */
  time: number
  /** 当前锤的工作带中心。 */
  bandCenter: number
  /** 当前锤的工作带半宽。 */
  bandHalf: number
  /** 本件工件各锤得分(0..1)。 */
  strikeScores: number[]
  /** 本关各工件质量(0..1)。 */
  pieceQualities: number[]
  /** 全局所有已完成工件质量(计总分用)。 */
  allQualities: number[]
  /** 当前工件是否已开裂。 */
  cracked: boolean
  /** 结算横幅种类。 */
  resultKind: ResultKind
  /** 结算横幅已停留秒数。 */
  resultTimer: number
  /** 最近一次锤击得分(渲染高亮用)。 */
  lastStrike: number
  /** 最近一次淬火加成(渲染高亮用)。 */
  lastQuench: number
  /** 注入的随机源。 */
  rng: () => number
  /** 本件工件的带漂移方向(±1,开局随机)。 */
  driftDir: number
  /** 本件工件淬火窗口的相位偏移(0..周期,开局随机)。 */
  quenchOffset: number
  /** 总分(百分,取整,随工件完成更新)。 */
  score: number
  /** 渲染辅助:工件当前绘制 x(渲染函数平滑逼近工位中心)。 */
  pieceX: number
  /** 渲染辅助:上一帧时间戳 ms(计算平滑步长)。 */
  lastT: number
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

/** 本关参数(越界钳回末关)。 */
function specOf(state: BlacksmithState): LevelSpec {
  const index = Math.min(LEVELS.length - 1, Math.max(0, state.level - 1))
  return LEVELS[index]!
}

/** 按当前锤数重算工作带(带变窄且随锤数漂移)。 */
function refreshBand(state: BlacksmithState): void {
  const spec = specOf(state)
  const denom = Math.max(1, spec.strikes - 1)
  const k = Math.min(state.strike, spec.strikes - 1) / denom
  state.bandHalf = spec.width * (1 - 0.45 * k)
  state.bandCenter = Math.min(0.92 - state.bandHalf, Math.max(0.2 + state.bandHalf,
    BASE_CENTER + state.driftDir * spec.drift * k))
}

/** 开一件新工件:清零锤击与形变,重算工作带与窗口相位。 */
function startPiece(state: BlacksmithState): void {
  state.strike = 0
  state.strikeScores = []
  state.distortion = 0
  state.overheat = 0
  state.cracked = false
  state.temp = 0.2
  state.driftDir = state.rng() < 0.5 ? -1 : 1
  state.quenchOffset = state.rng() * QUENCH_PERIOD
  refreshBand(state)
}

/**
 * 创建初始状态。
 * @param rng 注入的随机源(建议 mulberry32(seed))。
 * @param level 起始关卡(默认 1)。
 * @returns 就绪的 BlacksmithState(阶段 forging)。
 */
export function createState(rng: () => number, level = 1): BlacksmithState {
  const state: BlacksmithState = {
    level: Math.max(1, Math.min(LEVEL_COUNT, level)),
    piece: 1,
    strike: 0,
    temp: 0.2,
    overheat: 0,
    distortion: 0,
    zone: 'anvil',
    phase: 'forging',
    time: 0,
    bandCenter: BASE_CENTER,
    bandHalf: 0.15,
    strikeScores: [],
    pieceQualities: [],
    allQualities: [],
    cracked: false,
    resultKind: 'piece',
    resultTimer: 0,
    lastStrike: 0,
    lastQuench: 0,
    rng,
    driftDir: 1,
    quenchOffset: 0,
    score: 0,
    pieceX: 320,
    lastT: 0,
  }
  startPiece(state)
  return state
}

/** 本关剩余锤数(N - 已锤)。 */
export function strikesLeft(state: BlacksmithState): number {
  return specOf(state).strikes - state.strike
}

/**
 * 推进一帧:更新工位、温度、过热与结算横幅。
 * @param state 当前状态(就地更新)。
 * @param dt 步进秒数。
 * @param zone 本帧工件所在工位(由鼠标横移决定)。
 */
export function step(state: BlacksmithState, dt: number, zone: Zone): void {
  if (state.phase === 'over' || state.phase === 'won') return
  state.zone = zone
  state.time += dt
  if (state.phase === 'result') {
    state.resultTimer += dt
    if (state.resultTimer >= RESULT_MS) finishResult(state)
    return
  }
  // 温度按工位变化。
  if (zone === 'forge') state.temp += FORGE_HEAT * dt
  else if (zone === 'anvil') state.temp -= ANVIL_COOL * dt
  else state.temp -= TANK_COOL * dt
  state.temp = Math.min(1, Math.max(0, state.temp))
  // 过热积累/衰减。
  if (state.temp > OVERHEAT_T) {
    state.overheat += (state.temp - OVERHEAT_T) * specOf(state).overheatRate * 8 * dt
  } else {
    state.overheat = Math.max(0, state.overheat - OVERHEAT_DECAY * dt)
  }
  if (state.overheat >= 1 && state.phase === 'forging') {
    state.overheat = 1
    state.cracked = true
    finishPiece(state, 0)
    state.resultKind = 'crack'
  }
}

/**
 * 锤击:仅锻打阶段且工件在铁砧时有效。
 * @param state 当前状态。
 * @returns 本次锤击得分 0..1(带心满分);无效返回 null。
 */
export function hammer(state: BlacksmithState): number | null {
  if (state.phase !== 'forging' || state.zone !== 'anvil') return null
  const spec = specOf(state)
  if (state.strike >= spec.strikes) return null
  const dist = Math.abs(state.temp - state.bandCenter)
  const score = Math.max(0, Math.min(1, 1 - dist / state.bandHalf))
  if (state.temp < state.bandCenter - state.bandHalf) state.distortion += COLD_PENALTY
  state.strikeScores.push(score)
  state.lastStrike = score
  state.strike += 1
  if (state.strike >= spec.strikes) {
    state.phase = 'quench'
  } else {
    refreshBand(state)
  }
  return score
}

/** 淬火窗口相位(0..1,0.5 为窗口中心)。 */
export function quenchPhase(state: BlacksmithState): number {
  const raw = ((state.time + state.quenchOffset) % QUENCH_PERIOD) / QUENCH_PERIOD
  return raw
}

/**
 * 入水时机与窗口中心的归一化偏差;0=正中,>QUENCH_HALF 即在窗外。
 * @param state 当前状态。
 * @returns 偏差(始终 ≥ 0)。
 */
export function quenchOffsetFromCenter(state: BlacksmithState): number {
  return Math.abs(quenchPhase(state) - 0.5)
}

/** 当前入水可得的淬火加成(0..QUENCH_BONUS,窗内随接近中心线性增大)。 */
export function quenchBonusNow(state: BlacksmithState): number {
  const offset = quenchOffsetFromCenter(state)
  if (offset > QUENCH_HALF) return 0
  return QUENCH_BONUS * (1 - offset / QUENCH_HALF)
}

/**
 * 淬火:淬火阶段且工件在水槽时才有效;按当前窗口时机结算本件质量。
 * @param state 当前状态。
 * @returns 本件最终质量 0..1(含淬火加成与形变扣分);无效返回 null。
 */
export function quench(state: BlacksmithState): number | null {
  if (state.phase !== 'quench' || state.zone !== 'tank') return null
  const bonus = quenchBonusNow(state)
  const avg = state.strikeScores.length === 0
    ? 0
    : state.strikeScores.reduce((a, b) => a + b, 0) / state.strikeScores.length
  const quality = Math.max(0, Math.min(1, avg + bonus - state.distortion))
  state.lastQuench = bonus
  finishPiece(state, quality)
  state.resultKind = 'piece'
  return quality
}

/** 记录工件质量并进入结算横幅。 */
function finishPiece(state: BlacksmithState, quality: number): void {
  state.pieceQualities.push(quality)
  state.allQualities.push(quality)
  state.score = Math.round(
    (state.allQualities.reduce((a, b) => a + b, 0) / state.allQualities.length) * 100,
  )
  state.phase = 'result'
  state.resultTimer = 0
}

/** 结算横幅结束:未满 3 件则开新件,满 3 件则按平均质量过关判定。 */
function finishResult(state: BlacksmithState): void {
  if (state.piece < PIECES_PER_LEVEL) {
    state.piece += 1
    startPiece(state)
    state.phase = 'forging'
    return
  }
  const avg = state.pieceQualities.reduce((a, b) => a + b, 0) / state.pieceQualities.length
  if (avg < specOf(state).threshold) {
    state.phase = 'over'
    return
  }
  if (state.level >= LEVEL_COUNT) {
    state.phase = 'won'
    return
  }
  state.level += 1
  state.piece = 1
  state.pieceQualities = []
  startPiece(state)
  state.phase = 'forging'
}

/** 本关目标平均质量阈值(渲染与测试用)。 */
export function thresholdOf(state: BlacksmithState): number {
  return specOf(state).threshold
}

/** 本关锤数 N(渲染与测试用)。 */
export function strikesOf(state: BlacksmithState): number {
  return specOf(state).strikes
}
