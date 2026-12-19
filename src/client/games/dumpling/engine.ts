/**
 * 包饺子纯逻辑：订单排队的饺子工坊。每单客人要一只饺子：给一个馅量目标
 * （馅量计上的绿色区间）与捏褶个数。制作链：点击面团铺皮 → 按住挤馅
 * （馅量计先快后慢地上升，绿区内松手得准度分，超过硬上限皮被撑破，
 * 只能重新铺皮）→ 捏褶（小圆点沿饺子边左右扫动，路过每个褶点时点击，
 * 分完美/不错/捏歪三档，捏歪只掉质量不算失败），褶数捏满自动上桌。
 * 单只质量分 = 馅量准度 + 褶点命中。客人有耐心条，走单扣 1 命，
 * 3 命扣完失败；包满本关配额进入下一关，共 5 关：褶数 4→8、扫动更快、
 * 绿区更窄、双订单排队、黏馅在高位加速。所有随机都来自注入的 rng
 * （mulberry32），同 seed 逐步重放完全确定。时间单位秒，馅量为 0..1。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 400

/** 馅量硬上限：达到即撑破。 */
export const FILL_MAX = 1.0
/** 挤馅基础速率（馅量 / 秒）。 */
export const FILL_RATE = 0.55
/** 缓出系数：速率随馅量按 (1 - 系数×馅量) 衰减，先快后慢。 */
export const FILL_EASE = 0.7
/** 黏馅生效的馅量起点（仅最后一关）。 */
export const STICKY_START = 0.6
/** 黏馅增益：超过起点后额外速率的倍数。 */
export const STICKY_GAIN = 1.1
/** 总关数。 */
export const LEVEL_COUNT = 5
/** 总命数。 */
export const MAX_LIVES = 3
/** 两次捏褶之间的最小间隔秒数（防连点）。 */
export const PINCH_COOLDOWN = 0.12
/** 馅量准度满分。 */
export const FILL_ACC_POINTS = 40
/** 单个完美褶分值。 */
export const PLEAT_PERFECT_POINTS = 10
/** 单个不错褶分值。 */
export const PLEAT_GOOD_POINTS = 6
/** 上桌基础分。 */
export const SERVE_BASE = 20
/** 关卡分值加成系数（总分 = (基础 + 质量) × (1 + 系数×关)）。 */
export const LEVEL_BONUS = 0.2
/** 无客练习饺的质量分折算比例。 */
export const PRACTICE_RATIO = 0.5
/** 褶点在扫动轨道上的起点比例。 */
export const MARKER_LO = 0.1
/** 褶点分布在扫动轨道上的跨度比例。 */
export const MARKER_SPAN = 0.8

/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win'
/** 制作阶段：待铺皮 / 挤馅 / 捏褶。 */
export type CraftStage = 'dough' | 'fill' | 'pleat'
/** 褶点档位：完美 / 不错 / 捏歪。 */
export type PleatGrade = 'perfect' | 'good' | 'miss'
/** 挤馅动作结果：开始 / 定馅 / 无效。 */
export type FillAction = 'start' | 'commit' | 'none'

/** 一张订单（一位客人）。 */
export interface Order {
  /** 编号（递增）。 */
  id: number
  /** 馅量目标（绿色区间中心，0..1）。 */
  target: number
  /** 要求的捏褶个数。 */
  pleats: number
  /** 耐心秒数，超时走单。 */
  patience: number
  /** 已等待秒数。 */
  waited: number
}

/** 当前饺子的捏褶进度。 */
export interface Pleats {
  /** 需要捏的褶总数。 */
  total: number
  /** 已捏到第几个褶（下一个目标下标）。 */
  index: number
  /** 完美褶数。 */
  perfect: number
  /** 不错褶数。 */
  good: number
  /** 捏歪褶数。 */
  miss: number
  /** 捏褶冷却剩余秒数。 */
  cooldown: number
}

/** 沿饺子边左右扫动的光标。 */
export interface Sweep {
  /** 轨道位置 0..1。 */
  t: number
  /** 方向：1 向右，-1 向左。 */
  dir: 1 | -1
}

/** 游戏状态。 */
export interface DumplingState {
  /** 注入的伪随机源。 */
  rng: () => number
  /** 订单队列（队首为当前服务的客人）。 */
  orders: Order[]
  /** 制作阶段。 */
  stage: CraftStage
  /** 是否已铺皮。 */
  skin: boolean
  /** 是否按住挤馅中。 */
  holding: boolean
  /** 馅量计读数 0..1。 */
  fillMeter: number
  /** 定馅时的准度分 0..1（渲染与计分用）。 */
  fillAccuracy: number
  /** 扫动光标。 */
  sweep: Sweep
  /** 捏褶进度。 */
  pleats: Pleats
  /** 得分。 */
  score: number
  /** 剩余命数。 */
  lives: number
  /** 当前关（0 基）。 */
  level: number
  /** 本关已上桌只数。 */
  served: number
  /** 下一单补位倒计时秒数。 */
  spawnTimer: number
  /** 下一张订单编号。 */
  nextOrderId: number
  /** 阶段。 */
  phase: Phase
  /** 是否已结束（over 或 win）。 */
  over: boolean
  /** 撑破皮次数。 */
  bursts: number
  /** 走单次数。 */
  lostOrders: number
  /** 关卡横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
  /** 提示文案（上桌 / 撑破 / 走单）。 */
  notice: string
  /** 提示剩余秒数。 */
  noticeTimer: number
  /** 累计模拟秒数。 */
  time: number
}

/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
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

/** 第 level 关（0 基）订单要求的捏褶个数：4 → 8。 */
export function pleatCountFor(level: number): number {
  return 4 + level
}

/** 第 level 关（0 基）扫动速度（轨道比例 / 秒）。 */
export function sweepSpeedFor(level: number): number {
  return 0.5 + 0.1 * level
}

/** 第 level 关（0 基）绿色区间半宽（馅量比例）。 */
export function bandHalfFor(level: number): number {
  return 0.1 - 0.01 * level
}

/** 第 level 关（0 基）完美褶的距离判定（轨道比例）。 */
export function perfectWindowFor(level: number): number {
  return 0.045 - 0.0025 * level
}

/** 第 level 关（0 基）不错褶的距离判定（轨道比例）。 */
export function goodWindowFor(level: number): number {
  return 0.11 - 0.005 * level
}

/** 第 level 关（0 基）客人耐心秒数：22 → 18。 */
export function patienceFor(level: number): number {
  return 22 - level
}

/** 第 level 关（0 基）同时排队的订单上限：第 3 关起允许两单。 */
export function capacityFor(level: number): number {
  return level >= 2 ? 2 : 1
}

/** 第 level 关（0 基）需上桌的订单数。 */
export function quotaFor(level: number): number {
  return 2 + Math.floor(level / 2)
}

/** 第 level 关（0 基）订单补位间隔秒数。 */
export function spawnIntervalFor(level: number): number {
  return 5
}

/** 第 index 个褶点在轨道上的位置（0..1，均匀铺开）。 */
export function pleatMarker(index: number, total: number): number {
  if (total <= 1) return 0.5
  return MARKER_LO + MARKER_SPAN * (index / (total - 1))
}

/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export function readPhase(s: DumplingState): Phase {
  return s.phase
}

/** 当前馅量上升速率：缓出（先快后慢），最后一关高位黏馅加速。 */
export function fillRate(fill: number, level: number): number {
  let rate = FILL_RATE * (1 - FILL_EASE * fill)
  if (level >= LEVEL_COUNT - 1 && fill > STICKY_START) {
    rate += FILL_RATE * STICKY_GAIN * ((fill - STICKY_START) / (FILL_MAX - STICKY_START))
  }
  return rate
}

/**
 * 推进扫动光标：在 0..1 轨道上往返反弹。
 * @param t - 起点位置。
 * @param dir - 起点方向。
 * @param speed - 速度（轨道比例 / 秒）。
 * @param dt - 步长秒数。
 * @returns 终点位置与方向。
 */
export function advanceSweep(t: number, dir: 1 | -1, speed: number, dt: number): Sweep {
  let x = Math.min(1, Math.max(0, t))
  let d = dir
  let rem = Math.max(0, speed * dt)
  while (rem > 0) {
    if (d === 1) {
      const room = 1 - x
      if (rem <= room) { x += rem; rem = 0 }
      else { x = 1; rem -= room; d = -1 }
    } else {
      const room = x
      if (rem <= room) { x -= rem; rem = 0 }
      else { x = 0; rem -= room; d = 1 }
    }
  }
  return { t: x, dir: d }
}

/** 新建捏褶进度。 */
function freshPleats(): Pleats {
  return { total: 0, index: 0, perfect: 0, good: 0, miss: 0, cooldown: 0 }
}

/** 重置当前饺子（回到待铺皮）。 */
function resetCraft(s: DumplingState): void {
  s.stage = 'dough'
  s.skin = false
  s.holding = false
  s.fillMeter = 0
  s.fillAccuracy = 0
  s.pleats = freshPleats()
}

/** 新建一局（第 1 关，注入 rng；开局队列里已有一单）。 */
export function createState(rng: () => number): DumplingState {
  const s: DumplingState = {
    rng,
    orders: [],
    stage: 'dough',
    skin: false,
    holding: false,
    fillMeter: 0,
    fillAccuracy: 0,
    sweep: { t: 0.5, dir: 1 },
    pleats: freshPleats(),
    score: 0,
    lives: MAX_LIVES,
    level: 0,
    served: 0,
    spawnTimer: spawnIntervalFor(0),
    nextOrderId: 1,
    phase: 'playing',
    over: false,
    bursts: 0,
    lostOrders: 0,
    banner: '第 1 关',
    bannerTimer: 2,
    notice: '',
    noticeTimer: 0,
    time: 0,
  }
  spawnOrder(s)
  return s
}

/**
 * 生成一张新订单并入队（自动补单与测试注入共用）。
 * @param s - 游戏状态。
 * @returns 新订单。
 */
export function spawnOrder(s: DumplingState): Order {
  const order: Order = {
    id: s.nextOrderId,
    target: 0.5 + s.rng() * 0.3,
    pleats: pleatCountFor(s.level),
    patience: patienceFor(s.level),
    waited: 0,
  }
  s.nextOrderId += 1
  s.orders.push(order)
  return order
}

/**
 * 点击面团铺一张皮：只在待铺皮阶段有效。
 * @param s - 游戏状态。
 * @returns 是否成功铺皮。
 */
export function laySkin(s: DumplingState): boolean {
  if (s.phase !== 'playing' || s.stage !== 'dough') return false
  s.skin = true
  s.stage = 'fill'
  s.fillMeter = 0
  s.fillAccuracy = 0
  return true
}

/** 按当前馅量与队首订单计算准度分（0..1）。 */
function accuracyOf(s: DumplingState): number {
  const front = s.orders[0]
  if (front === undefined) return 0
  const half = bandHalfFor(s.level)
  const low = front.target - half
  const high = front.target + half
  if (s.fillMeter < low || s.fillMeter > high) return 0
  return 1 - Math.abs(s.fillMeter - front.target) / half
}

/** 上桌结算：计分、走队、按配额过关或通关。 */
function serveDumpling(s: DumplingState): void {
  const quality =
    FILL_ACC_POINTS * s.fillAccuracy
    + PLEAT_PERFECT_POINTS * s.pleats.perfect
    + PLEAT_GOOD_POINTS * s.pleats.good
  const realOrder = s.orders.length > 0
  let advance = false
  if (realOrder) {
    const gained = SERVE_BASE + Math.round(quality * (1 + LEVEL_BONUS * s.level))
    s.score += gained
    s.served += 1
    s.orders.shift()
    s.notice = '上桌 +' + gained + ' 分'
    advance = s.served >= quotaFor(s.level)
  } else {
    const gained = Math.round(quality * PRACTICE_RATIO)
    s.score += gained
    s.notice = '没有客人，这只算练习'
  }
  s.noticeTimer = 1.6
  resetCraft(s)
  if (!advance) return
  s.level += 1
  if (s.level >= LEVEL_COUNT) {
    s.phase = 'win'
    s.over = true
    s.orders = []
    return
  }
  s.served = 0
  s.orders = []
  spawnOrder(s)
  s.spawnTimer = spawnIntervalFor(s.level)
  s.banner = '第 ' + (s.level + 1) + ' 关'
  s.bannerTimer = 2
}

/** 定馅：结算准度分；有客人则进入捏褶，无客按练习饺直接结算。 */
function commitFill(s: DumplingState): void {
  s.fillAccuracy = accuracyOf(s)
  const front = s.orders[0]
  if (front === undefined) {
    serveDumpling(s)
    return
  }
  s.pleats = { total: front.pleats, index: 0, perfect: 0, good: 0, miss: 0, cooldown: 0 }
  s.stage = 'pleat'
}

/** 撑破：皮与馅全部作废，回到待铺皮。 */
function burstSkin(s: DumplingState): void {
  s.bursts += 1
  s.notice = '皮撑破了！重新铺皮'
  s.noticeTimer = 2
  resetCraft(s)
}

/**
 * 按住 / 松开挤馅。松手即定馅：绿区内按离中心距离得准度分，
 * 区外得 0 分但照常进入捏褶。
 * @param s - 游戏状态。
 * @param on - true 开始挤馅，false 松手定馅。
 * @returns 动作结果（无效 / 开始 / 定馅）。
 */
export function setFill(s: DumplingState, on: boolean): FillAction {
  if (s.phase !== 'playing') return 'none'
  if (on) {
    if (s.stage !== 'fill' || s.holding) return 'none'
    s.holding = true
    return 'start'
  }
  if (!s.holding) return 'none'
  s.holding = false
  commitFill(s)
  return 'commit'
}

/**
 * 捏一褶：对当前第 index 个褶点按光标距离判定档位并推进；最后一个褶
 * 捏完自动上桌。冷却期内或非捏褶阶段点击无效。
 * @param s - 游戏状态。
 * @returns 档位（完美 / 不错 / 捏歪），无效点击返回 null。
 */
export function clickPleat(s: DumplingState): PleatGrade | null {
  if (s.phase !== 'playing' || s.stage !== 'pleat') return null
  if (s.pleats.cooldown > 0) return null
  const pos = pleatMarker(s.pleats.index, s.pleats.total)
  const d = Math.abs(s.sweep.t - pos)
  const grade: PleatGrade =
    d <= perfectWindowFor(s.level) ? 'perfect' : d <= goodWindowFor(s.level) ? 'good' : 'miss'
  if (grade === 'perfect') s.pleats.perfect += 1
  else if (grade === 'good') s.pleats.good += 1
  else s.pleats.miss += 1
  // 只有对准(完美 / 不错)才算捏上这一褶;捏歪不推进,这一褶要重新捏。
  // 捏歪掉质量(miss 计数)并进入冷却,但不计入完成。
  s.pleats.cooldown = PINCH_COOLDOWN
  if (grade !== 'miss') {
    s.pleats.index += 1
    if (s.pleats.index >= s.pleats.total) serveDumpling(s)
  } else {
    s.notice = '捏歪了，这一褶重来'
    s.noticeTimer = 1.2
  }
  return grade
}

/** 耐心结算：所有排队订单同步变老，超时走单扣命，命尽失败。 */
function updateOrders(s: DumplingState, dt: number): void {
  for (let i = s.orders.length - 1; i >= 0; i -= 1) {
    const order = s.orders[i]!
    order.waited += dt
    if (order.waited < order.patience) continue
    s.orders.splice(i, 1)
    s.lives -= 1
    s.lostOrders += 1
    s.notice = '客人等不及走了 -1 命'
    s.noticeTimer = 2.5
    if (s.lives <= 0) {
      s.lives = 0
      s.phase = 'over'
      s.over = true
      return
    }
  }
}

/**
 * 推进模拟：扫动光标、耐心结算、订单补位、按住时馅量上升（缓出 +
 * 最后一关黏馅加速）、超硬上限撑破。非进行中阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 */
export function step(s: DumplingState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.pleats.cooldown > 0) s.pleats.cooldown = Math.max(0, s.pleats.cooldown - dt)
  const swept = advanceSweep(s.sweep.t, s.sweep.dir, sweepSpeedFor(s.level), dt)
  s.sweep.t = swept.t
  s.sweep.dir = swept.dir
  updateOrders(s, dt)
  if (readPhase(s) !== 'playing') return
  s.spawnTimer = Math.max(0, s.spawnTimer - dt)
  if (s.orders.length < capacityFor(s.level) && s.spawnTimer <= 0) {
    spawnOrder(s)
    s.spawnTimer = spawnIntervalFor(s.level)
  }
  if (s.stage === 'fill' && s.holding) {
    s.fillMeter += fillRate(s.fillMeter, s.level) * dt
    if (s.fillMeter >= FILL_MAX) burstSkin(s)
  }
}
