/**
 * 收银找零 Cashier Change 纯逻辑：营业高峰期，一位位顾客报出商品价与
 * 支付金额，玩家用面额磁贴在找零盘里凑出精确差额。金额一律以分（fen）
 * 的整数表示（1 元 = 100），避免浮点误差。5 关递进：顾客更多、金额更大、
 * 第 4 关起加入角面额；答对得分并进入下一位，答错提示差额并倒扣时间，
 * 连错 3 次或倒计时归零即失败。全部为确定性纯函数——无 DOM、无计时器，
 * 随机性全部经由注入的 rng（mulberry32）。
 */

/** 伪随机数函数：[0, 1) 均匀分布，由 mulberry32(seed) 构造。 */
export type Rng = () => number

/** 单位：分。10000 = 100 元，10 = 1 角。 */

/** 一位顾客：商品价格与支付金额（单位分，均为 10 的倍数）。 */
export interface Customer {
  /** 商品价格（分）。 */
  price: number
  /** 顾客支付金额（分），恒大于 price。 */
  paid: number
}

/** 一次确认后的回执提示：正确或差多少。 */
export interface Feedback {
  /** 'ok' 找对；'over' 找多了；'under' 找少了。 */
  kind: 'ok' | 'over' | 'under'
  /** 差额（分）：ok 时为 0，其余为盘内金额与应收差额的绝对值。 */
  diffFen: number
  /** 提示剩余展示毫秒数，由 tick 递减，归零即清除。 */
  ttlMs: number
}

/** 游戏状态：全部字段可序列化（不含函数）。 */
export interface ChangeState {
  /** 关卡 1..5。 */
  level: number
  /** 本关已服务顾客数。 */
  served: number
  /** 总得分。 */
  score: number
  /** 本关剩余毫秒数。 */
  timeMs: number
  /** 'playing' 进行中；'levelup' 过关待切换；'over' 失败；'win' 通关。 */
  status: 'playing' | 'levelup' | 'over' | 'win'
  /** 失败原因：'time' 倒计时归零；'errors' 连续答错；进行中为 null。 */
  failReason: 'time' | 'errors' | null
  /** 连续答错次数（答对清零）。 */
  streak: number
  /** 当前顾客。 */
  customer: Customer
  /** 本关可用面额表（分，从大到小）。 */
  denominations: number[]
  /** 找零盘内容：每项是 denominations 里的一个面额值（分）。 */
  tray: number[]
  /** 待展示的回执提示，或 null。 */
  feedback: Feedback | null
}

/** 面额表：1/5/10/20/50/100 元（分）。 */
const YUAN_DENOMS = [10000, 5000, 2000, 1000, 500, 100]
/** 角面额表：1/2/5 角（分），第 4 关起并入。 */
const JIAO_DENOMS = [50, 20, 10]

/** 一关的参数（levelParams 的返回结构）。 */
export interface LevelParams {
  /** 需要服务的顾客数。 */
  customers: number
  /** 每位顾客的可用秒数（整关倒计时 = customers × secPer）。 */
  secPer: number
  /** 价格上限（分）。 */
  maxPrice: number
  /** 是否启用角面额（价格也精确到角）。 */
  jiao: boolean
}

/** 5 关参数表：顾客数、每位秒数、金额上限、是否启用角面额。 */
export const LEVELS: readonly LevelParams[] = [
  { customers: 5, secPer: 15, maxPrice: 2000, jiao: false },
  { customers: 6, secPer: 15, maxPrice: 5000, jiao: false },
  { customers: 7, secPer: 14, maxPrice: 10000, jiao: false },
  { customers: 8, secPer: 17, maxPrice: 10000, jiao: true },
  { customers: 8, secPer: 17, maxPrice: 20000, jiao: true },
]

/** 找零盘容量上限（枚）：贪心分解最坏约 14 枚，留 2 枚余量。 */
export const TRAY_LIMIT = 16
/** 允许的最大连续答错次数，达到即失败。 */
export const MAX_STREAK = 3
/** 答错一次倒扣的时间（毫秒）。 */
export const ERROR_PENALTY_MS = 5000
/** 答对提示展示时长（毫秒）。 */
const OK_TTL_MS = 900
/** 答错提示展示时长（毫秒）。 */
const ERR_TTL_MS = 1600

/**
 * mulberry32：确定性 32 位伪随机数发生器。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 的 rng 函数；同种子同序列。
 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 关卡参数（关卡号越界时钳制到 1..5）。
 * @param level - 关卡号（1 起）。
 * @returns 该关的顾客数、时间、金额范围与面额配置。
 */
export function levelParams(level: number): LevelParams {
  const clamped = Math.min(Math.max(level, 1), LEVELS.length)
  return LEVELS[clamped - 1]!
}

/**
 * 某关可用面额表（从大到小）。
 * @param level - 关卡号（1 起）。
 * @returns 面额值数组（分）。
 */
export function denominationsFor(level: number): number[] {
  return levelParams(level).jiao ? [...YUAN_DENOMS, ...JIAO_DENOMS] : [...YUAN_DENOMS]
}

/**
 * 生成一位顾客：价格取整数元（角关精确到角）的「好数」，支付金额取
 * 向上取整到 1/5/10/50/100 元边界之一且严格大于价格。
 * @param rng - 注入的随机源。
 * @param level - 关卡号（1 起）。
 * @returns 顾客的价格与支付金额（分）。
 */
function nextCustomer(rng: Rng, level: number): Customer {
  const p = levelParams(level)
  const unit = p.jiao ? 10 : 100
  const minFen = p.jiao ? 500 : 100
  const steps = Math.floor((p.maxPrice - minFen) / unit)
  const price = minFen + Math.floor(rng() * (steps + 1)) * unit
  const roundSteps = [100, 500, 1000, 5000, 10000]
  const candidates = roundSteps
    .map((s) => Math.ceil(price / s) * s)
    .filter((v) => v > price)
  const paid = candidates.length === 0 ? price + 10000 : candidates[Math.floor(rng() * candidates.length)]!
  return { price, paid }
}

/**
 * 初始状态：从第 1 关开始，生成首位顾客。
 * @param seed - rng 种子（内部构造 mulberry32，供测试重放）。
 * @returns playing 状态。
 */
export function createState(seed: number): ChangeState {
  const p = levelParams(1)
  return {
    level: 1,
    served: 0,
    score: 0,
    timeMs: p.customers * p.secPer * 1000,
    status: 'playing',
    failReason: null,
    streak: 0,
    customer: nextCustomer(mulberry32(seed), 1),
    denominations: denominationsFor(1),
    tray: [],
    feedback: null,
  }
}

/**
 * 找零盘金额合计。
 * @param state - 当前状态。
 * @returns 盘内面额之和（分）。
 */
export function traySum(state: ChangeState): number {
  return state.tray.reduce((acc, v) => acc + v, 0)
}

/**
 * 把一枚面额磁贴放进找零盘（超容量时忽略）。
 * @param state - 当前状态。
 * @param denomIndex - state.denominations 的下标。
 * @returns 新状态；非 playing 或越界或满盘时原样返回。
 */
export function addCoin(state: ChangeState, denomIndex: number): ChangeState {
  if (state.status !== 'playing') return state
  if (denomIndex < 0 || denomIndex >= state.denominations.length) return state
  if (state.tray.length >= TRAY_LIMIT) return state
  return { ...state, tray: [...state.tray, state.denominations[denomIndex]!] }
}

/**
 * 从找零盘取回一枚（按下标）。
 * @param state - 当前状态。
 * @param trayIndex - state.tray 的下标。
 * @returns 新状态；非 playing 或越界时原样返回。
 */
export function removeCoin(state: ChangeState, trayIndex: number): ChangeState {
  if (state.status !== 'playing') return state
  if (trayIndex < 0 || trayIndex >= state.tray.length) return state
  return { ...state, tray: state.tray.filter((_, i) => i !== trayIndex) }
}

/**
 * 确认找零：金额恰好等于 paid - price 判对（计分、清盘、换下一位顾客；
 * 服务满该关人数进入 levelup / 第 5 关为 win）；否则按多了/少了提示差额、
 * 连错计数并倒扣时间，连错达到 MAX_STREAK 判负。
 * @param state - 当前状态。
 * @param rng - 注入的随机源，用于生成下一位顾客。
 * @returns 新状态。
 */
export function verifyChange(state: ChangeState, rng: Rng): ChangeState {
  if (state.status !== 'playing') return state
  const target = state.customer.paid - state.customer.price
  const sum = traySum(state)
  if (sum === target) {
    const p = levelParams(state.level)
    const bonus = 100 + state.level * 20 + Math.floor(state.timeMs / 1000) * 2
    const served = state.served + 1
    const cleared = served >= p.customers
    const next: ChangeState = {
      ...state,
      served,
      score: state.score + bonus,
      streak: 0,
      tray: [],
      feedback: { kind: 'ok', diffFen: 0, ttlMs: OK_TTL_MS },
      status: cleared ? (state.level >= LEVELS.length ? 'win' : 'levelup') : 'playing',
      customer: cleared ? state.customer : nextCustomer(rng, state.level),
    }
    return next
  }
  const streak = state.streak + 1
  const timeMs = Math.max(0, state.timeMs - ERROR_PENALTY_MS)
  const kind = sum > target ? 'over' : 'under'
  const diff = Math.abs(sum - target)
  const failed = streak >= MAX_STREAK || timeMs === 0
  return {
    ...state,
    streak,
    timeMs,
    feedback: { kind, diffFen: diff, ttlMs: ERR_TTL_MS },
    status: failed ? 'over' : 'playing',
    failReason: failed ? (timeMs === 0 && streak < MAX_STREAK ? 'time' : 'errors') : null,
  }
}

/**
 * 过关切换：levelup 状态下进入下一关（重置顾客数、倒计时、连错），
 * 其余状态下原样返回。
 * @param state - 当前状态。
 * @param rng - 注入的随机源，用于生成下一关首位顾客。
 * @returns 新状态。
 */
export function advanceLevel(state: ChangeState, rng: Rng): ChangeState {
  if (state.status !== 'levelup') return state
  const level = state.level + 1
  const p = levelParams(level)
  return {
    ...state,
    level,
    served: 0,
    streak: 0,
    tray: [],
    timeMs: p.customers * p.secPer * 1000,
    status: 'playing',
    customer: nextCustomer(rng, level),
    denominations: denominationsFor(level),
    feedback: null,
  }
}

/**
 * 推进时间：倒计时递减、回执提示到期清除；倒计时归零判负。非 playing
 * 状态原样返回（levelup / over / win 均冻结）。
 * @param state - 当前状态。
 * @param dtMs - 经过毫秒数（负数忽略）。
 * @returns 新状态。
 */
export function tick(state: ChangeState, dtMs: number): ChangeState {
  if (state.status !== 'playing' || dtMs <= 0) return state
  const timeMs = Math.max(0, state.timeMs - dtMs)
  let feedback = state.feedback
  if (feedback !== null) {
    const ttlMs = feedback.ttlMs - dtMs
    feedback = ttlMs > 0 ? { ...feedback, ttlMs } : null
  }
  if (timeMs === 0) {
    return { ...state, timeMs: 0, feedback, status: 'over', failReason: 'time' }
  }
  return { ...state, timeMs, feedback }
}

/**
 * 贪心凑零：面额从大到小逐枚取，直到凑满目标（1/2/5 体系下最优）。
 * 测试里的机器人用它证明关卡参数可通关。
 * @param target - 目标金额（分）。
 * @param denominations - 可用面额表（任意顺序）。
 * @returns 磁贴面额序列（分），剩余不足 1 角时无法精确凑出返回空。
 */
export function greedyChange(target: number, denominations: number[]): number[] {
  const sorted = [...denominations].sort((a, b) => b - a)
  const out: number[] = []
  let rest = target
  for (const d of sorted) {
    while (rest >= d) {
      out.push(d)
      rest -= d
    }
  }
  return rest === 0 ? out : []
}

/**
 * 金额格式化：分转 'xx.xx' 字符串（元）。
 * @param fen - 金额（分）。
 * @returns 形如 '37.50' 的两位小数字符串。
 */
export function formatFen(fen: number): string {
  return (fen / 100).toFixed(2)
}
