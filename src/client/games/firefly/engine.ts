/**
 * 萤火虫（firefly）纯逻辑引擎：俯视夜间池塘。玩家移动发光诱饵把萤火虫引到
 * 未点亮的灯笼旁，按空格 / 点击让灯笼吸收附近萤火虫点亮；诱饵静止太久萤火虫
 * 会「厌倦」（吸引力衰减），需不停小幅画圈维持兴趣；青蛙会吞吃舌程内的萤火虫
 * 并短暂震晕诱饵；飞出池塘的萤火虫丢失。点亮全部灯笼进入下一关，共 5 关；
 * 超时或萤火虫余量不足以点亮剩余灯笼即失败。本模块不含 DOM，随机性全部来自
 * 注入的 mulberry32。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 720
/** 逻辑画布高。 */
export const VIEW_H = 480
/** 池塘矩形（萤火飞出即丢失）。 */
export const POND = { x: 16, y: 56, w: 688, h: 376 } as const
/** 灯笼吸收萤火虫的半径。 */
export const LANTERN_RADIUS = 60
/** 点灯时诱饵与灯笼的最大距离。 */
export const LIGHT_RANGE = 44
/** 灯笼点亮所需燃料（萤火虫电量之和）。 */
export const LANTERN_NEED = 2.4
/** 单次点灯最多吸收的萤火虫数。 */
export const LANTERN_ABSORB = 4
/** 青蛙舌头半径。 */
export const FROG_RADIUS = 40
/** 青蛙两次伸舌的最小间隔（秒）。 */
export const FROG_INTERVAL = 2.0
/** 青蛙一次伸舌最多吞吃的萤火虫数。 */
export const FROG_EAT = 2
/** 诱饵被舌头击中后的眩晕时长（秒）。 */
export const LURE_STUN = 1.0
/** 诱饵速度低于该值（px/s）视为静止，开始累积厌倦。 */
export const STILL_SPEED = 25
/** 诱饵静止时厌倦上升速率（1/s，乘以关卡系数）。 */
export const HABIT_RISE = 0.35
/** 诱饵移动时厌倦下降速率（1/s）。 */
export const HABIT_FALL = 0.7
/** 萤火虫朝诱饵的最大牵引速度（px/s，距离为零且未厌倦时）。 */
export const PULL = 190
/** 牵引力减半的参考距离（px）。 */
export const PULL_RANGE = 140
/** 近距收拢系数：距诱饵 d px 时牵引速度不超过 d × 该值，虫群紧贴诱饵而不绕圈。 */
export const ARRIVE = 4
/** 萤火虫闲逛速度（px/s）。 */
export const WANDER_SPEED = 40
/** 萤火虫闲逛转向噪声（rad/s）。 */
export const WANDER_TURN = 3
/** 萤火虫最大速度（px/s）。 */
export const MAX_SPEED = 170
/** 速度向期望值靠拢的速率（1/s）。 */
export const STEER = 4
/** 距池边小于该值时萤火虫受到向内的推力（px）。 */
export const EDGE_MARGIN = 14
/** 池边向内推力（px/s）。 */
export const EDGE_PUSH = 30
/** 关卡数。 */
export const LEVEL_COUNT = 5

/** 单关参数。 */
export interface LevelConfig {
  /** 灯笼数。 */
  lanterns: number
  /** 青蛙数。 */
  frogs: number
  /** 本关时长（秒）。 */
  time: number
  /** 厌倦速率倍数（越大越快厌倦）。 */
  habitMul: number
  /** 除点亮所需外多余的萤火虫数。 */
  spares: number
}

/** 五关参数：灯笼与青蛙增多、厌倦更快、余量更少。 */
export const LEVELS: ReadonlyArray<LevelConfig> = [
  { lanterns: 4, frogs: 2, time: 60, habitMul: 1.0, spares: 8 },
  { lanterns: 5, frogs: 2, time: 60, habitMul: 1.15, spares: 7 },
  { lanterns: 5, frogs: 3, time: 60, habitMul: 1.3, spares: 7 },
  { lanterns: 6, frogs: 3, time: 65, habitMul: 1.5, spares: 7 },
  { lanterns: 6, frogs: 4, time: 65, habitMul: 1.7, spares: 6 },
]

/** 一只萤火虫。 */
export interface Firefly {
  /** 横坐标。 */
  x: number
  /** 纵坐标。 */
  y: number
  /** 水平速度。 */
  vx: number
  /** 垂直速度。 */
  vy: number
  /** 闲逛航向（弧度）。 */
  heading: number
  /** 电量 0.8..1（灯笼吸收的燃料量）。 */
  charge: number
  /** 闪烁相位（秒）。 */
  blink: number
}

/** 玩家控制的发光诱饵。 */
export interface Lure {
  /** 横坐标。 */
  x: number
  /** 纵坐标。 */
  y: number
  /** 上一帧横坐标（用于测速）。 */
  px: number
  /** 上一帧纵坐标。 */
  py: number
  /** 当前速度（px/s）。 */
  speed: number
  /** 厌倦度 0..1，1 时完全失去吸引。 */
  habit: number
  /** 剩余眩晕秒数。 */
  stun: number
}

/** 一盏灯笼。 */
export interface Lantern {
  /** 横坐标。 */
  x: number
  /** 纵坐标。 */
  y: number
  /** 已吸收燃料。 */
  fuel: number
  /** 是否点亮。 */
  lit: boolean
  /** 点亮闪烁剩余秒数。 */
  flash: number
}

/** 一只青蛙。 */
export interface Frog {
  /** 横坐标。 */
  x: number
  /** 纵坐标。 */
  y: number
  /** 距下次可伸舌的秒数（0 表示待机）。 */
  cool: number
  /** 舌头显示剩余秒数。 */
  snap: number
}

/** 对局阶段。 */
export type Phase = 'playing' | 'over' | 'win'
/** 失败原因；null 表示未失败。 */
export type OverReason = null | 'timeout' | 'empty'

/** 萤火虫游戏全部可测状态。 */
export interface FireflyState {
  /** 在场萤火虫。 */
  fireflies: Firefly[]
  /** 诱饵。 */
  lure: Lure
  /** 本关灯笼。 */
  lanterns: Lantern[]
  /** 本关青蛙。 */
  frogs: Frog[]
  /** 当前关（1 起）。 */
  level: number
  /** 本关剩余时间（秒）。 */
  time: number
  /** 对局阶段。 */
  phase: Phase
  /** 失败原因。 */
  over: OverReason
  /** 总分。 */
  score: number
  /** 累计丢失（飞出池塘）数。 */
  lost: number
  /** 累计被吃数。 */
  eaten: number
  /** 已推进帧数。 */
  frame: number
  /** 注入的随机数发生器。 */
  rng: () => number
  /** 暂停标记（渲染层使用，逻辑不读）。 */
  paused: boolean
  /** 帮助面板开关（渲染层使用，逻辑不读）。 */
  helpOpen: boolean
}

/**
 * mulberry32 伪随机数发生器。
 * @param seed - 32 位种子。
 * @returns 返回 [0,1) 的随机函数。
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
 * 读取对局阶段（避免原位修改后的类型收窄误判）。
 * @param s - 对局状态。
 * @returns 当前阶段。
 */
export function readPhase(s: FireflyState): Phase {
  return s.phase
}

/**
 * 当前关参数。
 * @param level - 关卡（1 起）。
 * @returns 关卡参数。
 */
export function levelConfig(level: number): LevelConfig {
  return LEVELS[Math.min(LEVELS.length, Math.max(1, level)) - 1]!
}

/**
 * 点亮一盏灯笼所需吸收的萤火虫数（按最低电量计）。
 * @returns 最少只数。
 */
export function firefliesNeeded(): number {
  return Math.ceil(LANTERN_NEED / 0.8)
}

/** 两点距离。 */
function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by)
}

/** 把点夹在池塘内（留边距）。 */
function clampToPond(x: number, y: number, margin: number): { x: number, y: number } {
  return {
    x: Math.min(POND.x + POND.w - margin, Math.max(POND.x + margin, x)),
    y: Math.min(POND.y + POND.h - margin, Math.max(POND.y + margin, y)),
  }
}

/** 布点不足时按尝试次数逐级放宽间距约束的比例。 */
const RELAX_STEPS: ReadonlyArray<{ at: number, factor: number }> = [
  { at: 2000, factor: 0.72 },
  { at: 6000, factor: 0.6 },
  { at: 10000, factor: 0.5 },
]

/**
 * 在池塘内随机布点：互距 ≥ minDist、离边 ≥ margin、与 avoid 各点距 ≥ avoid.d。
 * @param rng - 注入随机源。
 * @param count - 点数。
 * @param minDist - 新点间距下限。
 * @param margin - 离池边下限。
 * @param avoid - 需避开的点及距离。
 * @returns 布好的点。
 */
function placePoints(
  rng: () => number,
  count: number,
  minDist: number,
  margin: number,
  avoid: ReadonlyArray<{ x: number, y: number, d: number }>,
): Array<{ x: number, y: number }> {
  const pts: Array<{ x: number, y: number }> = []
  let attempts = 0
  let factor = 1
  while (pts.length < count && attempts < 14000) {
    attempts += 1
    for (const r of RELAX_STEPS) {
      if (attempts >= r.at) factor = r.factor
    }
    const p = clampToPond(
      POND.x + margin + rng() * (POND.w - margin * 2),
      POND.y + margin + rng() * (POND.h - margin * 2),
      margin,
    )
    let ok = true
    for (const q of pts) {
      if (dist(p.x, p.y, q.x, q.y) < minDist * factor) ok = false
    }
    for (const a of avoid) {
      if (dist(p.x, p.y, a.x, a.y) < a.d * factor) ok = false
    }
    if (ok) pts.push(p)
  }
  return pts
}

/**
 * 布置当前关：灯笼、青蛙、萤火虫，并重置诱饵与计时。
 * @param state - 对局状态（原位修改）。
 */
export function setupLevel(state: FireflyState): void {
  const cfg = levelConfig(state.level)
  const lanternPts = placePoints(state.rng, cfg.lanterns, 120, 60, [])
  state.lanterns = lanternPts.map((p) => ({ x: p.x, y: p.y, fuel: 0, lit: false, flash: 0 }))
  // 青蛙远离灯笼与诱饵出生点（池塘中心）。
  const center = clampToPond(POND.x + POND.w / 2, POND.y + POND.h / 2, 10)
  const frogAvoid = lanternPts.map((p) => ({ x: p.x, y: p.y, d: 150 }))
  frogAvoid.push({ x: center.x, y: center.y, d: 130 })
  const frogPts = placePoints(state.rng, cfg.frogs, 150, 50, frogAvoid)
  // 开局前 2~3 秒青蛙不伸舌：萤火虫正从四面八方飞向诱饵，此时被吃不公平。
  state.frogs = frogPts.map((p) => ({ x: p.x, y: p.y, cool: FROG_INTERVAL + state.rng(), snap: 0 }))
  const flyPts = placePoints(state.rng, cfg.lanterns * firefliesNeeded() + cfg.spares, 22, 30, [])
  state.fireflies = flyPts.map((p) => ({
    x: p.x,
    y: p.y,
    vx: 0,
    vy: 0,
    heading: state.rng() * Math.PI * 2,
    charge: 0.8 + state.rng() * 0.2,
    blink: state.rng() * 3,
  }))
  const c = clampToPond(POND.x + POND.w / 2, POND.y + POND.h / 2, 10)
  state.lure = { x: c.x, y: c.y, px: c.x, py: c.y, speed: 0, habit: 0, stun: 0 }
  state.time = cfg.time
}

/**
 * 新建一局。
 * @param rng - 注入随机源。
 * @param level - 起始关（默认 1）。
 * @param score - 携带分数（默认 0）。
 * @returns 第 level 关的初始状态。
 */
export function createState(rng: () => number, level = 1, score = 0): FireflyState {
  const state: FireflyState = {
    fireflies: [],
    lure: { x: 0, y: 0, px: 0, py: 0, speed: 0, habit: 0, stun: 0 },
    lanterns: [],
    frogs: [],
    level,
    time: 0,
    phase: 'playing',
    over: null,
    score,
    lost: 0,
    eaten: 0,
    frame: 0,
    rng,
    paused: false,
    helpOpen: false,
  }
  setupLevel(state)
  return state
}

/**
 * 移动诱饵（鼠标位置，夹在池塘内）。速度与厌倦在 step 中结算。
 * @param state - 对局状态。
 * @param x - 目标横坐标。
 * @param y - 目标纵坐标。
 */
export function moveLure(state: FireflyState, x: number, y: number): void {
  if (state.phase !== 'playing') return
  const p = clampToPond(x, y, 6)
  state.lure.x = p.x
  state.lure.y = p.y
}

/**
 * 点灯：诱饵须在 LIGHT_RANGE 内靠近一盏未亮灯笼，吸收其 LANTERN_RADIUS 内
 * 最多 LANTERN_ABSORB 只萤火虫；燃料达到 LANTERN_NEED 即点亮。全部点亮时
 * 进入下一关或通关。
 * @param state - 对局状态（原位修改）。
 * @returns 本次吸收的萤火虫数（0 表示未生效）。
 */
export function lightLantern(state: FireflyState): number {
  if (state.phase !== 'playing' || state.lure.stun > 0) return 0
  let target: Lantern | null = null
  let best = LIGHT_RANGE
  for (const l of state.lanterns) {
    if (l.lit) continue
    const d = dist(state.lure.x, state.lure.y, l.x, l.y)
    if (d <= best) {
      best = d
      target = l
    }
  }
  if (target === null) return 0
  const near: Array<{ f: Firefly, d: number }> = []
  for (const f of state.fireflies) {
    const d = dist(f.x, f.y, target.x, target.y)
    if (d <= LANTERN_RADIUS) near.push({ f, d })
  }
  near.sort((a, b) => a.d - b.d)
  const take = near.slice(0, LANTERN_ABSORB)
  if (take.length === 0) return 0
  // 逐只吸收，燃料够了就停，不浪费多出的萤火虫。
  let absorbed = 0
  for (const t of take) {
    if (target.fuel >= LANTERN_NEED) break
    target.fuel += t.f.charge
    state.score += Math.round(100 * t.f.charge)
    const i = state.fireflies.indexOf(t.f)
    if (i >= 0) state.fireflies.splice(i, 1)
    absorbed += 1
  }
  if (!target.lit && target.fuel >= LANTERN_NEED) {
    target.lit = true
    target.flash = 0.8
    state.score += 150
  }
  if (state.lanterns.every((l) => l.lit)) advanceLevel(state)
  return absorbed
}

/**
 * 全部灯笼点亮后的推进：末关通关，否则布置下一关。
 * @param state - 对局状态（原位修改）。
 */
function advanceLevel(state: FireflyState): void {
  if (state.level >= LEVEL_COUNT) {
    state.phase = 'win'
    state.score += 500
    return
  }
  state.level += 1
  state.score += 100
  setupLevel(state)
}

/**
 * 剩余未亮灯笼还缺的燃料总量。
 * @param state - 对局状态。
 * @returns 缺口燃料。
 */
export function remainingFuel(state: FireflyState): number {
  let need = 0
  for (const l of state.lanterns) {
    if (!l.lit) need += Math.max(0, LANTERN_NEED - l.fuel)
  }
  return need
}

/**
 * 推进一帧：计时、诱饵厌倦、青蛙伸舌、萤火虫转向与移动、越界丢失、
 * 失败判定。
 * @param state - 对局状态（原位修改）。
 * @param dt - 时长（秒）。
 */
export function step(state: FireflyState, dt: number): void {
  if (state.phase !== 'playing') return
  state.frame += 1
  state.time -= dt
  if (state.time <= 0) {
    state.time = 0
    state.phase = 'over'
    state.over = 'timeout'
    return
  }
  const cfg = levelConfig(state.level)
  const lure = state.lure
  // 诱饵：按位移测速，静止累积厌倦、移动消退。
  lure.speed = dist(lure.x, lure.y, lure.px, lure.py) / Math.max(dt, 1e-6)
  lure.habit = Math.min(1, Math.max(0, lure.habit + (lure.speed < STILL_SPEED ? HABIT_RISE * cfg.habitMul : -HABIT_FALL) * dt))
  lure.px = lure.x
  lure.py = lure.y
  if (lure.stun > 0) lure.stun = Math.max(0, lure.stun - dt)
  for (const l of state.lanterns) {
    if (l.flash > 0) l.flash = Math.max(0, l.flash - dt)
  }
  // 青蛙：冷却结束且舌程内有萤火虫或诱饵时伸舌。
  for (const frog of state.frogs) {
    if (frog.snap > 0) frog.snap = Math.max(0, frog.snap - dt)
    frog.cool = Math.max(0, frog.cool - dt)
    if (frog.cool > 0) continue
    let trigger = dist(lure.x, lure.y, frog.x, frog.y) <= FROG_RADIUS
    for (const f of state.fireflies) {
      if (dist(f.x, f.y, frog.x, frog.y) <= FROG_RADIUS) {
        trigger = true
        break
      }
    }
    if (!trigger) continue
    frog.cool = FROG_INTERVAL
    frog.snap = 0.25
    // 每次伸舌最多吞吃最近的 FROG_EAT 只。
    const prey: Array<{ f: Firefly, d: number }> = []
    for (const f of state.fireflies) {
      const d = dist(f.x, f.y, frog.x, frog.y)
      if (d <= FROG_RADIUS) prey.push({ f, d })
    }
    prey.sort((a, b) => a.d - b.d)
    for (const p of prey.slice(0, FROG_EAT)) {
      const i = state.fireflies.indexOf(p.f)
      if (i >= 0) {
        state.fireflies.splice(i, 1)
        state.eaten += 1
      }
    }
    if (dist(lure.x, lure.y, frog.x, frog.y) <= FROG_RADIUS) lure.stun = LURE_STUN
  }
  // 萤火虫：闲逛转向 + 随距离衰减、随厌倦减弱的牵引 + 池边向内推力。
  const pullScale = PULL * (1 - lure.habit) * (lure.stun > 0 ? 0.3 : 1)
  for (let i = state.fireflies.length - 1; i >= 0; i -= 1) {
    const f = state.fireflies[i]!
    f.heading += (state.rng() - 0.5) * WANDER_TURN * dt
    f.blink += dt
    const dx = lure.x - f.x
    const dy = lure.y - f.y
    const d = Math.hypot(dx, dy)
    const fall = 1 / (1 + (d / PULL_RANGE) * (d / PULL_RANGE))
    const pullMag = Math.min(pullScale * fall, d * ARRIVE)
    const pull = d > 1 ? pullMag / d : 0
    let dvx = Math.cos(f.heading) * WANDER_SPEED + dx * pull
    let dvy = Math.sin(f.heading) * WANDER_SPEED + dy * pull
    if (f.x < POND.x + EDGE_MARGIN) dvx += EDGE_PUSH
    if (f.x > POND.x + POND.w - EDGE_MARGIN) dvx -= EDGE_PUSH
    if (f.y < POND.y + EDGE_MARGIN) dvy += EDGE_PUSH
    if (f.y > POND.y + POND.h - EDGE_MARGIN) dvy -= EDGE_PUSH
    const k = Math.min(1, STEER * dt)
    f.vx += (dvx - f.vx) * k
    f.vy += (dvy - f.vy) * k
    const sp = Math.hypot(f.vx, f.vy)
    if (sp > MAX_SPEED) {
      f.vx *= MAX_SPEED / sp
      f.vy *= MAX_SPEED / sp
    }
    f.x += f.vx * dt
    f.y += f.vy * dt
    if (f.x < POND.x || f.x > POND.x + POND.w || f.y < POND.y || f.y > POND.y + POND.h) {
      state.fireflies.splice(i, 1)
      state.lost += 1
    }
  }
  // 余量不足以点亮剩余灯笼即失败。
  let charge = 0
  for (const f of state.fireflies) charge += f.charge
  // 留 1e-9 容差，避免 0.8 + 0.8 + 0.8 这类浮点求和误判为不足。
  if (charge + 1e-9 < remainingFuel(state)) {
    state.phase = 'over'
    state.over = 'empty'
  }
}
