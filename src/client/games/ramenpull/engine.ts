/**
 * 拉面拉制纯逻辑：面团从 1 根粗条开始，每次在绿色目标带内松手完成一次「拉」——
 * 面条股数翻倍、粗细减半，面团自动折回可操作长度；松手不在带内则这一拉白费
 * （质量下降，股数不变），连续三次白费面团断掉、本团重来。订单要求精确股数
 * （2 的幂），可随时选择停止并出餐——只有精确股数得满分。面团会随时间变干，
 * 绿带变窄；揉面可恢复。最多拉到 2^MAX_PULLS 根，再多拉一下面团会断。
 * 全部随机来自注入 rng（mulberry32），同 seed 逐步重放完全确定。时间单位秒。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 400
/** 最大拉的次数（2^7 = 128 根）。 */
export const MAX_PULLS = 7
/** 总关数。 */
export const LEVEL_COUNT = 5
/** 总命数。 */
export const MAX_LIVES = 3
/** 连续白费几次面团断掉。 */
export const BREAK_AT = 3
/** 拉力计每秒上升速率（越接近 1 越慢，ease-out）。 */
export const METER_RATE = 1.6
/** 揉面冷却秒数。 */
export const KNEAD_CD = 1.2
/** 揉面后干燥度归零、绿带恢复满宽所需秒数。 */
export const DRY_RATE = 0.04

/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win'

/** 一张订单。 */
export interface Order {
  /** 编号（递增）。 */
  id: number
  /** 面名（中文）。 */
  name: string
  /** 要求的精确股数（2 的幂）。 */
  strands: number
  /** 已等待秒数。 */
  waited: number
  /** 耐心上限秒数。 */
  patience: number
}

/** 游戏状态。 */
export interface RamenState {
  /** 注入的伪随机源。 */
  rng: () => number
  /** 当前股数（2 的幂）。 */
  strands: number
  /** 已拉的次数。 */
  pulls: number
  /** 拉力计读数 0..1（按住时上升）。 */
  meter: number
  /** 是否按住拉中。 */
  holding: boolean
  /** 绿带半宽（随干燥度收窄）。 */
  bandHalf: number
  /** 干燥度 0..1。 */
  dry: number
  /** 揉面冷却剩余秒数。 */
  kneadCd: number
  /** 连续白费次数。 */
  misses: number
  /** 面团质量 0..1。 */
  quality: number
  /** 订单队列（队首为当前）。 */
  orders: Order[]
  /** 下一张订单编号。 */
  nextId: number
  /** 本关已出餐数。 */
  served: number
  /** 得分。 */
  score: number
  /** 剩余命数。 */
  lives: number
  /** 当前关（0 基）。 */
  level: number
  /** 阶段。 */
  phase: Phase
  /** 是否已结束。 */
  over: boolean
  /** 累计模拟秒数。 */
  time: number
  /** 提示文案。 */
  notice: string
  /** 提示剩余秒数。 */
  noticeTimer: number
  /** 横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
}

/** 面名表：按拉的次数取名。 */
const NAMES: readonly string[] = ['团面', '二细', '韭叶', '细面', '龙须', '毛细', '银丝', '发丝']

/** 第 level 关（0 基）订单数。 */
export function ordersFor(level: number): number {
  return 2 + level
}

/** 第 level 关（0 基）绿带基础半宽。 */
export function bandHalfFor(level: number): number {
  return 0.17 - 0.015 * level
}

/** 第 level 关（0 基）顾客耐心秒数。 */
export function patienceFor(level: number): number {
  return 30 - 2 * level
}

/** 第 level 关（0 基）订单股数的最大指数（2^k）。 */
export function maxExpFor(level: number): number {
  return 3 + level
}

/** mulberry32 伪随机数生成器。 */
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

/** 经函数读取阶段（避开 TS 流分析对原地修改的窄化）。 */
export function readPhase(s: RamenState): Phase {
  return s.phase
}

/** 生成一张订单：股数在 [1, maxExp] 的指数中随机。 */
export function makeOrder(s: RamenState): Order {
  const exp = 1 + Math.floor(s.rng() * maxExpFor(s.level))
  return {
    id: s.nextId,
    name: NAMES[exp] ?? '细面',
    strands: Math.pow(2, exp),
    waited: 0,
    patience: patienceFor(s.level),
  }
}

/** 把面团重置为 1 根（新一团 / 出餐后）。 */
function resetDough(s: RamenState): void {
  s.strands = 1
  s.pulls = 0
  s.meter = 0
  s.holding = false
}

/** 新建一局（第 1 关，注入 rng）。 */
export function createState(rng: () => number): RamenState {
  const s: RamenState = {
    rng,
    strands: 1,
    pulls: 0,
    meter: 0,
    holding: false,
    bandHalf: bandHalfFor(0),
    dry: 0,
    kneadCd: 0,
    misses: 0,
    quality: 1,
    orders: [],
    nextId: 1,
    served: 0,
    score: 0,
    lives: MAX_LIVES,
    level: 0,
    phase: 'playing',
    over: false,
    time: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 1 关',
    bannerTimer: 2,
  }
  for (let i = 0; i < ordersFor(0); i += 1) s.orders.push(makeOrder(s))
  return s
}

/** 拉力计当前上升速率（ease-out：越接近 1 越慢）。 */
export function meterRate(meter: number): number {
  return METER_RATE * (1 - 0.75 * meter)
}

/** 按住 / 松开拉力。返回本次动作类型。 */
export function setPull(s: RamenState, on: boolean): 'start' | 'commit' | 'none' {
  if (s.phase !== 'playing') return 'none'
  if (on) {
    if (s.holding) return 'none'
    s.holding = true
    return 'start'
  }
  if (!s.holding) return 'none'
  s.holding = false
  // 绿带中心在 0.6；带内松手 = 完成一次拉。
  const inBand = Math.abs(s.meter - 0.6) <= s.bandHalf
  if (inBand) {
    if (s.pulls >= MAX_PULLS) {
      // 已经是 2^7 根，再拉一下面团断掉。
      s.quality -= 0.5
      s.misses += 1
      s.notice = '拉过头了，面团断了！'
      s.noticeTimer = 2
      resetDough(s)
      return 'commit'
    }
    s.strands *= 2
    s.pulls += 1
    s.misses = 0
    s.meter = 0
    s.quality = Math.min(1, s.quality + 0.05)
    return 'commit'
  }
  // 白费的一拉：质量下降，股数不变。
  s.quality -= 0.2
  s.misses += 1
  s.meter = 0
  s.notice = '没拉到位，白费一次'
  s.noticeTimer = 1.5
  if (s.misses >= BREAK_AT) {
    s.quality -= 0.3
    s.notice = '面团断了，重来一团'
    s.noticeTimer = 2.5
    resetDough(s)
  }
  return 'commit'
}

/** 揉面：干燥度归零、绿带恢复；有冷却。 */
export function knead(s: RamenState): boolean {
  if (s.phase !== 'playing' || s.holding) return false
  if (s.kneadCd > 0) return false
  s.dry = 0
  s.bandHalf = bandHalfFor(s.level)
  s.kneadCd = KNEAD_CD
  return true
}

/** 出餐：当前股数与队首订单精确匹配才得分。 */
export function serve(s: RamenState): 'ok' | 'wrong' | 'none' {
  if (s.phase !== 'playing' || s.holding) return 'none'
  const order = s.orders[0]
  if (order === undefined) return 'none'
  if (s.strands !== order.strands) {
    // 股数不对：扣一点质量，面团保留，订单不走。
    s.quality -= 0.1
    s.notice = '股数不对！订单要 ' + order.strands + ' 根'
    s.noticeTimer = 1.8
    return 'wrong'
  }
  const pts = Math.round(40 * order.strands / 4 * s.quality) + 20
  s.score += pts
  s.orders.shift()
  s.served += 1
  s.notice = order.name + ' 出餐 +' + pts
  s.noticeTimer = 1.5
  resetDough(s)
  if (s.orders.length === 0) advanceLevel(s)
  return 'ok'
}

/** 进入下一关（或通关）。 */
function advanceLevel(s: RamenState): void {
  s.level += 1
  if (s.level >= LEVEL_COUNT) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  s.orders = []
  for (let i = 0; i < ordersFor(s.level); i += 1) s.orders.push(makeOrder(s))
  s.served = 0
  s.bandHalf = bandHalfFor(s.level)
  s.banner = '第 ' + (s.level + 1) + ' 关'
  s.bannerTimer = 2
}

/** 推进一帧：拉力计、干燥、耐心、冷却、横幅。 */
export function step(s: RamenState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.kneadCd > 0) s.kneadCd = Math.max(0, s.kneadCd - dt)
  if (s.holding) {
    s.meter = Math.min(1, s.meter + meterRate(s.meter) * dt)
  }
  // 干燥：绿带线性收窄，最多收到基础宽度的 30%。
  s.dry = Math.min(1, s.dry + DRY_RATE * dt)
  s.bandHalf = bandHalfFor(s.level) * (1 - 0.7 * s.dry)
  // 耐心结算。
  for (let i = s.orders.length - 1; i >= 0; i -= 1) {
    const o = s.orders[i]!
    o.waited += dt
    if (o.waited < o.patience) continue
    s.orders.splice(i, 1)
    s.lives -= 1
    s.notice = '客人等不及走了 -1 命'
    s.noticeTimer = 2.5
    if (s.lives <= 0) {
      s.lives = 0
      s.phase = 'over'
      s.over = true
      return
    }
  }
  // 质量耗尽也算失败。
  if (s.quality <= 0) {
    s.quality = 0
    s.phase = 'over'
    s.over = true
  }
}
