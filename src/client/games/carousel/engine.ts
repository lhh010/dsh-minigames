/**
 * 旋转木马纯物理逻辑：俯视视角，中央木马转盘绕圆心匀速旋转，多匹木马分布
 * 在固定半径的轨道上；外围按注入随机源排布一圈距离与大小各异的目标环。
 * 玩家控制主座木马上的圆球，按空格脱手后圆球仅携当前圆周切线速度
 * （v = ω × r，与径向严格正交）沿直线匀速飞出。落入目标环计分（越远、
 * 越小的环分值越高），飞出边界脱靶不计分。共 5 关，每关转速加快且旋转
 * 方向会在关中定时反转，需在球数预算内命中 N 个环晋级。本文件无 DOM 依赖，
 * 所有随机均来自注入的 mulberry32，同种子同输入完全确定。
 */

/** 逻辑画布宽（像素）。 */
export const VIEW_W = 640
/** 逻辑画布高（像素）。 */
export const VIEW_H = 520
/** 转盘圆心 x（水平居中）。 */
export const CX = 320
/** 转盘圆心 y（位于顶栏 HUD 与底栏之间正中）。 */
export const CY = 257
/** 转盘外檐半径（像素）。 */
export const CAROUSEL_R = 88
/** 外圈木马及玩家圆球骑乘半径（像素）。 */
export const HORSE_R = 76
/** 内圈装饰木马半径（像素）。 */
export const INNER_HORSE_R = 46
/** 圆球半径（像素）。 */
export const BALL_R = 7
/** 赛场有效圆域半径（所有目标环完全落在圆域内）。 */
export const ARENA_R = 212
/** 圆球越出该半径即判脱靶回收。 */
export const EXIT_R = 224
/** 固定物理最大子步（秒），避免大 dt 穿透目标环。 */
export const MAX_SUBSTEP = 1 / 120
/** 总关卡数。 */
export const LEVEL_COUNT = 5
/** 整周弧度常数。 */
const TWO_PI = Math.PI * 2
/** 过关时每颗结余球奖励分。 */
export const BUDGET_BONUS = 25

/** 转盘旋转方向：1 为顺时针，-1 为逆时针。 */
export type SpinDir = 1 | -1

/** 游戏主阶段：进行中 / 失败结束 / 全部通关。 */
export type CarouselPhase = 'playing' | 'over' | 'win'

/** 单关配置参数。 */
export interface CarouselLevel {
  /** 本关角速度大小（弧度/秒）。 */
  omega: number
  /** 过关所需命中目标环数量 N。 */
  targetHits: number
  /** 本关可用圆球预算。 */
  budget: number
  /** 本关生成的目标环总数（大于 targetHits 以保留策略选择）。 */
  hoopCount: number
  /** 目标环心最小径向距离（像素）。 */
  minDist: number
  /** 目标环心最大径向距离（像素）。 */
  maxDist: number
  /** 目标环最小半径（像素）。 */
  minR: number
  /** 目标环最大半径（像素）。 */
  maxR: number
  /** 关中转向基准间隔（秒）。 */
  reverseInterval: number
}

/** 5 关递进配置：转速逐关递增、环更小更远、转向更频繁。 */
export const LEVELS: readonly CarouselLevel[] = [
  { omega: 1.9, targetHits: 3, budget: 6, hoopCount: 6, minDist: 132, maxDist: 166, minR: 21, maxR: 26, reverseInterval: 7.5 },
  { omega: 2.3, targetHits: 4, budget: 7, hoopCount: 7, minDist: 134, maxDist: 172, minR: 19, maxR: 24, reverseInterval: 6.2 },
  { omega: 2.7, targetHits: 5, budget: 8, hoopCount: 8, minDist: 134, maxDist: 178, minR: 17, maxR: 22, reverseInterval: 5.2 },
  { omega: 3.1, targetHits: 6, budget: 9, hoopCount: 9, minDist: 136, maxDist: 184, minR: 16, maxR: 21, reverseInterval: 4.3 },
  { omega: 3.5, targetHits: 7, budget: 10, hoopCount: 10, minDist: 136, maxDist: 186, minR: 15, maxR: 20, reverseInterval: 3.6 },
]

/** 转盘上的固定木马位（0 号为玩家所乘主座）。 */
export interface HorseSlot {
  /** 相对主座的固定角度偏移（弧度）。 */
  offset: number
  /** 固定轨道半径（像素）。 */
  radius: number
  /** 主题配色索引。 */
  colorIndex: number
  /** 是否为玩家圆球骑乘位。 */
  isPlayer: boolean
}

/** 6 匹固定半径木马（内外两圈交替排布）。 */
export const HORSES: readonly HorseSlot[] = [
  { offset: 0, radius: HORSE_R, colorIndex: 3, isPlayer: true },
  { offset: Math.PI / 3, radius: INNER_HORSE_R, colorIndex: 0, isPlayer: false },
  { offset: (2 * Math.PI) / 3, radius: HORSE_R, colorIndex: 1, isPlayer: false },
  { offset: Math.PI, radius: INNER_HORSE_R, colorIndex: 5, isPlayer: false },
  { offset: (4 * Math.PI) / 3, radius: HORSE_R, colorIndex: 4, isPlayer: false },
  { offset: (5 * Math.PI) / 3, radius: INNER_HORSE_R, colorIndex: 7, isPlayer: false },
]

/** 飞行轨迹点。 */
export interface TrailPoint {
  /** 逻辑坐标 x。 */
  x: number
  /** 逻辑坐标 y。 */
  y: number
}

/** 脱手飞行中的圆球状态。 */
export interface Projectile {
  /** 当前中心 x。 */
  x: number
  /** 当前中心 y。 */
  y: number
  /** 水平速度分量（像素/秒，飞行中恒定）。 */
  vx: number
  /** 竖直速度分量（像素/秒，飞行中恒定）。 */
  vy: number
  /** 球半径（像素）。 */
  r: number
  /** 脱手瞬间的转盘角度（弧度）。 */
  releaseAngle: number
  /** 飞行尾迹采样点（旧到新）。 */
  trail: TrailPoint[]
}

/** 外圈目标环数据。 */
export interface Hoop {
  /** 环编号（关内唯一）。 */
  id: number
  /** 环心 x。 */
  x: number
  /** 环心 y。 */
  y: number
  /** 环心距转盘圆心的距离（像素）。 */
  dist: number
  /** 环心所在方位角（弧度）。 */
  angle: number
  /** 环半径（像素）。 */
  r: number
  /** 命中该环可得分数（越远越小分值越高）。 */
  points: number
  /** 是否已被命中。 */
  hit: boolean
}

/** 单步模拟产生的表现事件（供渲染层触发粒子与动效）。 */
export type CarouselEvent =
  | { type: 'release'; x: number; y: number }
  | { type: 'hit'; x: number; y: number; points: number }
  | { type: 'miss'; x: number; y: number }
  | { type: 'reverse'; x: number; y: number; dir: SpinDir }
  | { type: 'clear'; x: number; y: number; level: number }

/** 旋转木马完整游戏状态（纯数据，无 DOM）。 */
export interface CarouselState {
  /** 注入的确定性随机源。 */
  rng: () => number
  /** 当前角速度大小（弧度/秒）。 */
  omega: number
  /** 当前旋转方向（1=顺时针，-1=逆时针）。 */
  dir: SpinDir
  /** 主座木马当前角度（弧度，[0, 2π)）。 */
  angle: number
  /** 飞行中的圆球；骑乘待发时为 null。 */
  ball: Projectile | null
  /** 本关目标环列表。 */
  hoops: Hoop[]
  /** 本关已命中环数。 */
  hits: number
  /** 本关过关所需命中数 N。 */
  targetHits: number
  /** 本关剩余可用圆球数。 */
  budget: number
  /** 当前关卡（1 基，1..5）。 */
  level: number
  /** 累计得分。 */
  score: number
  /** 显式局态：进行中 / 失败 / 通关。 */
  phase: CarouselPhase
  /** 本局是否已结束（失败或通关）。 */
  over: boolean
  /** 是否已全部通关。 */
  win: boolean
  /** 是否处于暂停态。 */
  paused: boolean
  /** 是否展开帮助面板。 */
  helpOpen: boolean
  /** 距下次方向反转的倒计时（秒）。 */
  reverseTimer: number
  /** 本关转向基准周期（秒）。 */
  reverseInterval: number
  /** 本局累计已发生的反转次数。 */
  reverseCount: number
  /** 反转瞬间的视觉闪烁余晖（秒）。 */
  reverseFlash: number
  /** 底栏临时状态提示文案。 */
  banner: string
  /** 临时提示残余秒数。 */
  bannerTimer: number
  /** 累计有效模拟秒数。 */
  time: number
  /** 最近一次 step 产生的视觉事件列表。 */
  events: CarouselEvent[]
}

/**
 * mulberry32 伪随机数生成器：同种子产生完全一致的 [0, 1) 序列。
 * @param seed - 32 位整数种子。
 * @returns 无参随机源函数，每次调用返回 [0, 1) 浮点数。
 */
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
 * 将任意弧度归一化到 [0, 2π)。
 * @param rad - 输入弧度。
 * @returns 归一化后的弧度值。
 */
export function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI
  return m < 0 ? m + TWO_PI : m
}

/**
 * 计算两角之间的最短有向差值（范围 (-π, π]）。
 * @param target - 目标弧度。
 * @param current - 当前弧度。
 * @returns 从 current 转到 target 的最短有向弧度差。
 */
export function signedAngleDiff(target: number, current: number): number {
  let d = normalizeAngle(target - current)
  if (d > Math.PI) d -= TWO_PI
  return d
}

/**
 * 计算指定角度与半径处的木马中心坐标。
 * @param angle - 方位角（弧度）。
 * @param radius - 距转盘圆心的半径（默认主座 HORSE_R）。
 * @returns 逻辑画布坐标 { x, y }。
 */
export function horsePosition(angle: number, radius: number = HORSE_R): { x: number; y: number } {
  return {
    x: CX + Math.cos(angle) * radius,
    y: CY + Math.sin(angle) * radius,
  }
}

/**
 * 计算圆周运动在给定角度处的纯切线速度（v = ω × r，与径向严格正交）。
 * @param angle - 当前方位角（弧度）。
 * @param omega - 角速度大小（弧度/秒）。
 * @param dir - 旋转方向（1 顺时针 / -1 逆时针）。
 * @param radius - 旋转半径（默认 HORSE_R）。
 * @returns 切线速度向量 { vx, vy }。
 */
export function tangentVelocity(
  angle: number,
  omega: number,
  dir: SpinDir,
  radius: number = HORSE_R,
): { vx: number; vy: number } {
  const speed = omega * radius
  return {
    vx: -Math.sin(angle) * dir * speed,
    vy: Math.cos(angle) * dir * speed,
  }
}

/**
 * 根据目标环距圆心距离与半径计算分值：越远、越小分值越高（10 分整档）。
 * @param dist - 环心到转盘圆心的距离（像素）。
 * @param r - 目标环半径（像素）。
 * @returns 环的分值（>= 50）。
 */
export function hoopPoints(dist: number, r: number): number {
  const distFactor = (dist - 120) / 70
  const sizeFactor = (28 - r) / 14
  const raw = 60 + distFactor * 90 + sizeFactor * 110
  return Math.max(50, Math.round(raw / 10) * 10)
}

/**
 * 获取指定关卡号（1..5）的配置对象。
 * @param level - 1 基关卡号。
 * @returns 对应的关卡配置。
 */
export function levelConfig(level: number): CarouselLevel {
  const idx = Math.max(0, Math.min(LEVEL_COUNT - 1, Math.floor(level) - 1))
  return LEVELS[idx]!
}

/** 计算下一次方向反转的等待秒数（基准值附近做小幅确定性抖动）。 */
function nextReverseDelay(baseInterval: number, rng: () => number): number {
  const jitter = (rng() - 0.5) * 0.8
  return Math.max(2.0, baseInterval + jitter)
}

/** 检查候选目标环与已有环是否保持安全间距且同排文字不拥挤。 */
function hoopFits(x: number, y: number, r: number, existing: readonly Hoop[]): boolean {
  for (let i = 0; i < existing.length; i += 1) {
    const o = existing[i]!
    const d = Math.hypot(x - o.x, y - o.y)
    if (d < r + o.r + 14) return false
    // 同水平带（纵距 < 18px）确保环心水平距 >= 56px，使居中分值文字净距 >= 34px。
    if (Math.abs(y - o.y) < 18 && Math.abs(x - o.x) < 56) return false
  }
  return true
}

/**
 * 为当前关卡生成外圈目标环：均匀分扇区并叠加确定性角度/半径/大小变化，
 * 确保环间互不重叠、全部落在赛场圆域内且留出足够净距。
 * @param cfg - 关卡配置。
 * @param rng - 注入的随机源。
 * @returns 生成的目标环数组。
 */
export function generateHoops(cfg: CarouselLevel, rng: () => number): Hoop[] {
  const hoops: Hoop[] = []
  const sector = TWO_PI / cfg.hoopCount
  const baseAngle = rng() * TWO_PI
  for (let i = 0; i < cfg.hoopCount; i += 1) {
    let placed: Hoop | null = null
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const jitterScale = attempt < 12 ? 0.24 : 0.08
      const angle = normalizeAngle(baseAngle + i * sector + (rng() - 0.5) * sector * jitterScale)
      const dist = cfg.minDist + rng() * (cfg.maxDist - cfg.minDist)
      const r = cfg.minR + rng() * (cfg.maxR - cfg.minR)
      const x = CX + Math.cos(angle) * dist
      const y = CY + Math.sin(angle) * dist
      if (dist + r > ARENA_R - 2) continue
      if (dist - r < CAROUSEL_R + 12) continue
      if (!hoopFits(x, y, r, hoops)) continue
      placed = {
        id: i + 1,
        x,
        y,
        dist,
        angle,
        r,
        points: hoopPoints(dist, r),
        hit: false,
      }
      break
    }
    if (placed === null) {
      // 确定性兜底：落在该扇区中心的中等距离与半径。
      const angle = normalizeAngle(baseAngle + i * sector)
      const dist = (cfg.minDist + cfg.maxDist) * 0.5
      const r = cfg.minR
      placed = {
        id: i + 1,
        x: CX + Math.cos(angle) * dist,
        y: CY + Math.sin(angle) * dist,
        dist,
        angle,
        r,
        points: hoopPoints(dist, r),
        hit: false,
      }
    }
    hoops.push(placed)
  }
  return hoops
}

/** 装载指定关卡的数据到已有状态对象中。 */
function loadLevel(state: CarouselState, level: number): void {
  const cfg = levelConfig(level)
  state.level = level
  state.omega = cfg.omega
  state.targetHits = cfg.targetHits
  state.budget = cfg.budget
  state.hits = 0
  state.ball = null
  state.hoops = generateHoops(cfg, state.rng)
  state.reverseInterval = cfg.reverseInterval
  state.reverseTimer = nextReverseDelay(cfg.reverseInterval, state.rng)
  state.banner = '第 ' + String(level) + ' 关'
  state.bannerTimer = 1.5
}

/**
 * 创建旋转木马初始状态（默认从第 1 关开始）。
 * @param rng - 注入的伪随机数发生器（如 mulberry32(seed)）。
 * @param startLevel - 起始关卡号（1..5，默认 1）。
 * @returns 初始化后的完整游戏状态。
 */
export function createState(rng: () => number, startLevel = 1): CarouselState {
  const clampedLevel = Math.max(1, Math.min(LEVEL_COUNT, Math.floor(startLevel)))
  const cfg = levelConfig(clampedLevel)
  const initialAngle = rng() * TWO_PI
  const state: CarouselState = {
    rng,
    omega: cfg.omega,
    dir: 1,
    angle: normalizeAngle(initialAngle),
    ball: null,
    hoops: [],
    hits: 0,
    targetHits: cfg.targetHits,
    budget: cfg.budget,
    level: clampedLevel,
    score: 0,
    phase: 'playing',
    over: false,
    win: false,
    paused: false,
    helpOpen: false,
    reverseTimer: cfg.reverseInterval,
    reverseInterval: cfg.reverseInterval,
    reverseCount: 0,
    reverseFlash: 0,
    banner: '',
    bannerTimer: 0,
    time: 0,
    events: [],
  }
  loadLevel(state, clampedLevel)
  return state
}

/**
 * 沿当前圆周运动切线释放圆球（速度 = ω × r，严格垂直于径向）。
 * 仅当处于进行态、未暂停、未开帮助、无在飞球且有余球时生效。
 * @param state - 游戏状态。
 * @returns 成功放球返回 true，否则返回 false。
 */
export function release(state: CarouselState): boolean {
  if (state.phase !== 'playing' || state.over || state.paused || state.helpOpen) return false
  if (state.ball !== null || state.budget <= 0) return false
  const pos = horsePosition(state.angle, HORSE_R)
  const vel = tangentVelocity(state.angle, state.omega, state.dir, HORSE_R)
  state.budget -= 1
  state.ball = {
    x: pos.x,
    y: pos.y,
    vx: vel.vx,
    vy: vel.vy,
    r: BALL_R,
    releaseAngle: state.angle,
    trail: [{ x: pos.x, y: pos.y }],
  }
  state.events.push({ type: 'release', x: pos.x, y: pos.y })
  return true
}

/** 求点 (px, py) 到线段 (x0, y0)-(x1, y1) 的最近参数 t（0..1）与距离。 */
function closestOnSegment(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { t: number; dist: number } {
  const dx = x1 - x0
  const dy = y1 - y0
  const lenSq = dx * dx + dy * dy
  let t = 0
  if (lenSq > 1e-12) {
    t = ((px - x0) * dx + (py - y0) * dy) / lenSq
    if (t < 0) t = 0
    else if (t > 1) t = 1
  }
  const cx = x0 + dx * t
  const cy = y0 + dy * t
  return { t, dist: Math.hypot(px - cx, py - cy) }
}

/** 检查本子步线段是否命中未击中的目标环（若穿过多个则取最先触达的环）。 */
function findHitHoop(state: CarouselState, x0: number, y0: number, x1: number, y1: number): Hoop | null {
  let best: Hoop | null = null
  let bestT = Infinity
  for (let i = 0; i < state.hoops.length; i += 1) {
    const h = state.hoops[i]!
    if (h.hit) continue
    const res = closestOnSegment(h.x, h.y, x0, y0, x1, y1)
    if (res.dist <= h.r && res.t < bestT) {
      bestT = res.t
      best = h
    }
  }
  return best
}

/** 结算单颗球落地或脱靶后的关内晋级/失败判定；返回 true 表示本步已切关或终局。 */
function settleShotOutcome(state: CarouselState): boolean {
  if (state.hits >= state.targetHits) {
    state.score += state.budget * BUDGET_BONUS
    state.events.push({ type: 'clear', x: CX, y: CY, level: state.level })
    if (state.level >= LEVEL_COUNT) {
      state.win = true
      state.over = true
      state.phase = 'win'
      state.banner = '全部通关!'
      state.bannerTimer = 2.0
      return true
    }
    loadLevel(state, state.level + 1)
    return true
  }
  if (state.budget <= 0) {
    state.over = true
    state.phase = 'over'
    state.banner = '余球耗尽'
    state.bannerTimer = 2.0
    return true
  }
  return false
}

/** 推进单个物理子步（h <= MAX_SUBSTEP）。 */
function stepSub(state: CarouselState, h: number): boolean {
  state.time += h
  if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - h)
  if (state.reverseFlash > 0) state.reverseFlash = Math.max(0, state.reverseFlash - h)

  // 1. 推进转盘旋转与关中反转倒计时。
  state.angle = normalizeAngle(state.angle + state.omega * state.dir * h)
  state.reverseTimer -= h
  if (state.reverseTimer <= 0) {
    state.dir = state.dir === 1 ? -1 : 1
    state.reverseCount += 1
    state.reverseFlash = 0.65
    state.banner = state.dir === 1 ? '顺时针反转!' : '逆时针反转!'
    state.bannerTimer = 1.4
    state.reverseTimer = nextReverseDelay(state.reverseInterval, state.rng)
    state.events.push({ type: 'reverse', x: CX, y: CY, dir: state.dir })
  }

  // 2. 推进飞行圆球（直线匀速，不受转盘后续旋转或反转影响）。
  const ball = state.ball
  if (ball === null) return false
  const x0 = ball.x
  const y0 = ball.y
  ball.x += ball.vx * h
  ball.y += ball.vy * h

  const lastTrail = ball.trail[ball.trail.length - 1]
  if (lastTrail === undefined || Math.hypot(ball.x - lastTrail.x, ball.y - lastTrail.y) >= 5) {
    ball.trail.push({ x: ball.x, y: ball.y })
    if (ball.trail.length > 26) ball.trail.shift()
  }

  // 3. 目标环命中检测（线段扫掠）。
  const hitHoop = findHitHoop(state, x0, y0, ball.x, ball.y)
  if (hitHoop !== null) {
    hitHoop.hit = true
    state.hits += 1
    state.score += hitHoop.points
    state.ball = null
    state.banner = '命中 +' + String(hitHoop.points)
    state.bannerTimer = 1.0
    state.events.push({ type: 'hit', x: hitHoop.x, y: hitHoop.y, points: hitHoop.points })
    return settleShotOutcome(state)
  }

  // 4. 越界脱靶检测。
  if (Math.hypot(ball.x - CX, ball.y - CY) > EXIT_R) {
    state.events.push({ type: 'miss', x: ball.x, y: ball.y })
    state.ball = null
    state.banner = '脱靶'
    state.bannerTimer = 0.8
    return settleShotOutcome(state)
  }

  return false
}

/**
 * 推进旋转木马模拟 dt 秒。暂停、帮助开启或局已结束时冻结状态。
 * @param state - 游戏状态。
 * @param dt - 步进时间（秒）。
 */
export function step(state: CarouselState, dt: number): void {
  state.events.length = 0
  if (state.phase !== 'playing' || state.over || state.paused || state.helpOpen) return
  if (!Number.isFinite(dt) || dt <= 0) return
  let remaining = dt
  while (remaining > 1e-9) {
    const h = remaining > MAX_SUBSTEP ? MAX_SUBSTEP : remaining
    remaining -= h
    if (stepSub(state, h)) break
  }
}
