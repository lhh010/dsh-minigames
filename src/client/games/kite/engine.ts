/**
 * 风筝游戏引擎:纯逻辑、无 DOM/canvas 依赖,可被 vitest 直接测试。
 * 侧视物理:风沿水平方向(基风 + 注入 rng 的平滑阵风);升力垂直于
 * 风向向上、大小正比风速,风向阻力水平推动风筝;再加上重力、速度阻
 * 力与线的弹簧约束。锚点(地面基座)横向跟随目标,收放线改变线长 L。
 * 张力来自线的拉伸量,持续超上限则断线;线持续松弛且下降则失速;
 * 坠地、撞鸟、超时判负;限时收齐浮灯过关,风的阵性逐关增强。
 * 随机性全部来自注入的 mulberry32。
 */

/** 一盏待收集的浮灯。 */
export interface Lantern {
  /** 浮灯横坐标(逻辑像素)。 */
  x: number
  /** 浮灯纵坐标(逻辑像素,y 向下)。 */
  y: number
  /** 收集判定半径(像素)。 */
  r: number
  /** 是否已被收集。 */
  collected: boolean
}

/** 一只横向飞行、需要躲避的鸟。 */
export interface Bird {
  /** 鸟的横坐标。 */
  x: number
  /** 鸟的纵坐标(固定高度带)。 */
  y: number
  /** 水平速度(带方向,越界环绕)。 */
  vx: number
}

/** 失败/通关原因;null 表示仍在进行。 */
export type KiteOver = null | 'break' | 'stall' | 'crash' | 'bird' | 'timeout' | 'win'

/** 风筝游戏全部可测状态。 */
export interface KiteState {
  /** 风筝位置。 */
  kx: number
  ky: number
  /** 风筝速度。 */
  vx: number
  vy: number
  /** 航向角(速度方向,弧度)。 */
  heading: number
  /** 航向角累计(解卷绕,转满 2π 得一次特技分)。 */
  loopAcc: number
  /** 已完成的整圈数。 */
  loops: number
  /** 归一化张力 0..1(线拉伸量 / (0.35L))。 */
  tension: number
  /** 当前线长。 */
  L: number
  /** 锚点(地面基座)横坐标。 */
  anchorX: number
  /** 本关浮灯列表。 */
  lanterns: Lantern[]
  /** 本关飞鸟列表。 */
  birds: Bird[]
  /** 总分。 */
  score: number
  /** 本关剩余时间(秒)。 */
  time: number
  /** 当前关(1 起)。 */
  level: number
  /** 本关已收集浮灯数。 */
  collected: number
  /** 失速累计(毫秒)。 */
  stallMs: number
  /** 超限拉伸累计(毫秒)。 */
  stretchMs: number
  /** 失败/通关原因。 */
  over: KiteOver
  /** 暂停标记(渲染层使用,逻辑不读)。 */
  paused: boolean
  /** 帮助面板开关(渲染层使用,逻辑不读)。 */
  help: boolean
  /** 当前总风速(基风 + 阵风,渲染与策略可读)。 */
  wind: number
  /** 平滑后的阵风值。 */
  gust: number
  /** 阵风目标值。 */
  gustTarget: number
  /** 阵风更新时钟(秒)。 */
  gustClock: number
  /** 注入的随机数发生器。 */
  rng: () => number
  /** 本局种子。 */
  seed: number
}

/** 逻辑画布宽。 */
export const VIEW_W = 800
/** 逻辑画布高。 */
export const VIEW_H = 500
/** 地面(风筝坠到此处判负)。 */
export const GROUND_Y = 474
/** 锚点(放线基座)的纵坐标。 */
export const ANCHOR_Y = 486
/** 锚点跟随目标的最大速度(px/s)。 */
export const ANCHOR_SPEED = 340
/** 重力加速度(px/s^2)。 */
export const GRAVITY = 140
/** 升力系数(垂直向上的升力 = 系数 × 风速)。 */
export const LIFT_K = 3.5
/** 风向推力系数(沿风向的水平推力 = 系数 × 风速)。 */
export const WIND_PUSH_K = 1.0
/** 速度阻力系数(1/s)。 */
export const DRAG = 1.0
/** 线弹簧刚度(加速度/拉伸像素)。 */
export const LINE_K = 12
/** 线径向阻尼系数(仅绷紧时作用)。 */
export const LINE_DAMP = 2.4
/** 收放线速度(px/s,输入 dL ∈ [-1,1])。 */
export const REEL_SPEED = 110
/** 线长下限。 */
export const MIN_L = 60
/** 线长上限。 */
export const MAX_L = 420
/** 距离低于 L - 该值视为松弛。 */
export const SLACK_PX = 30
/** 失速判定时长(毫秒)。 */
export const STALL_MS = 1500
/** 判定失速的最小下降速度。 */
export const STALL_VY = 25
/** 拉伸超过 L × 该值开始累计断线。 */
export const BREAK_RATIO = 0.55
/** 超限拉伸累计到该时长断线(毫秒)。 */
export const BREAK_MS = 260
/** 收集一盏浮灯的得分。 */
export const LANTERN_SCORE = 100
/** 转满一圈的特技分。 */
export const LOOP_SCORE = 150
/** 通关奖励分。 */
export const WIN_BONUS = 500
/** 基础风速。 */
export const BASE_WIND = 95
/** 阵风目标值更新周期(秒)。 */
const GUST_PERIOD = 0.22
/** 风速下限(阵风再大也不反向)。 */
const MIN_WIND = 5

/** 关卡配置:浮灯数、限时(秒)、阵风幅度系数。 */
export const LEVELS: ReadonlyArray<{ lanterns: number, time: number, gust: number }> = [
  { lanterns: 5, time: 50, gust: 0.55 },
  { lanterns: 6, time: 55, gust: 0.95 },
  { lanterns: 7, time: 60, gust: 1.35 },
]

/**
 * 确定性伪随机数发生器(mulberry32)。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  let t = 0
  return (): number => {
    a = (a + 0x6d2b79f5) | 0
    t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 生成一盏浮灯;与已放置的灯保持最小间距。
 * @param rng - 注入随机源。
 * @param i - 分层序号(决定高度带)。
 * @param n - 本关浮灯总数。
 * @param placed - 已放置的浮灯。
 * @returns 新浮灯。
 */
function makeLantern(rng: () => number, i: number, n: number, placed: Lantern[]): Lantern {
  const band = 240 / n
  const y = 170 + (i + 0.5 + (rng() - 0.5) * 0.6) * band
  let x = 90 + rng() * (VIEW_W - 180)
  for (let retry = 0; retry < 12; retry += 1) {
    let ok = true
    for (const p of placed) {
      if (Math.hypot(p.x - x, p.y - y) < 60) {
        ok = false
        break
      }
    }
    if (ok) break
    x = 90 + rng() * (VIEW_W - 180)
  }
  return { x, y, r: 9, collected: false }
}

/**
 * 生成一关的飞鸟:数量随关卡增加,飞行在高空带(高处浮灯的旁边)。
 * @param rng - 注入随机源。
 * @param level - 关卡号(1 起)。
 * @returns 飞鸟列表。
 */
function makeBirds(rng: () => number, level: number): Bird[] {
  const count = level
  const birds: Bird[] = []
  for (let i = 0; i < count; i += 1) {
    const y = 136 + Math.floor(rng() * 2) * 28
    const dir = rng() < 0.5 ? -1 : 1
    birds.push({ x: 40 + rng() * (VIEW_W - 80), y, vx: dir * (55 + rng() * 35 + level * 8) })
  }
  return birds
}

/**
 * 创建初始状态:风筝从锚点上风侧放起,线长 150。
 * @param seed - 种子(决定浮灯/飞鸟/阵风序列)。
 * @param level - 起始关(1 起,默认 1)。
 * @returns 新状态。
 */
export function createState(seed: number, level = 1): KiteState {
  const rng = mulberry32(seed)
  const lv = Math.min(LEVELS.length, Math.max(1, level))
  const cfg = LEVELS[lv - 1]!
  const state: KiteState = {
    kx: VIEW_W / 2 + 90,
    ky: ANCHOR_Y - 120,
    vx: 0,
    vy: 0,
    heading: -Math.PI / 2,
    loopAcc: 0,
    loops: 0,
    tension: 0,
    L: 150,
    anchorX: VIEW_W / 2,
    lanterns: [],
    birds: [],
    score: 0,
    time: cfg.time,
    level: lv,
    collected: 0,
    stallMs: 0,
    stretchMs: 0,
    over: null,
    paused: false,
    help: false,
    wind: BASE_WIND,
    gust: 0,
    gustTarget: 0,
    gustClock: 0,
    rng,
    seed,
  }
  populate(state)
  return state
}

/**
 * 按当前关重铺浮灯与飞鸟并重置倒计时(过关与建局共用)。
 * @param state - 状态。
 */
function populate(state: KiteState): void {
  const cfg = LEVELS[state.level - 1]!
  const lanterns: Lantern[] = []
  for (let i = 0; i < cfg.lanterns; i += 1) {
    lanterns.push(makeLantern(state.rng, i, cfg.lanterns, lanterns))
  }
  state.lanterns = lanterns
  state.birds = makeBirds(state.rng, state.level)
  state.collected = 0
  state.time = cfg.time
}

/** 把风筝放回锚点下风上方的起飞姿势(过关换场时)。 */
function resetPose(state: KiteState): void {
  state.kx = state.anchorX + 90
  state.ky = ANCHOR_Y - 120
  state.vx = 0
  state.vy = 0
  state.L = 150
  state.tension = 0
  state.stallMs = 0
  state.stretchMs = 0
  state.loopAcc = 0
}

/**
 * 累计航向角变化;整圈(2π)触发一次特技分。
 * @param state - 状态。
 * @param heading - 新航向角(弧度)。
 */
export function updateHeading(state: KiteState, heading: number): void {
  let delta = heading - state.heading
  while (delta > Math.PI) delta -= Math.PI * 2
  while (delta < -Math.PI) delta += Math.PI * 2
  state.heading = heading
  state.loopAcc += delta
  if (Math.abs(state.loopAcc) >= Math.PI * 2) {
    state.loops += 1
    state.score += LOOP_SCORE
    state.loopAcc -= Math.sign(state.loopAcc) * Math.PI * 2
  }
}

/** 单个物理子步(≤8ms):受力积分、线约束与所有碰撞判定。 */
function physicsSubstep(state: KiteState, h: number): void {
  // 阵风:周期性重设目标值并平滑逼近,随机只取自注入 rng。
  state.gustClock += h
  const amp = LEVELS[state.level - 1]!.gust * 60
  while (state.gustClock >= GUST_PERIOD) {
    state.gustClock -= GUST_PERIOD
    state.gustTarget = (state.rng() * 2 - 1) * amp
  }
  state.gust += (state.gustTarget - state.gust) * Math.min(1, h * 2.5)
  const wind = Math.max(MIN_WIND, BASE_WIND + state.gust)
  state.wind = wind

  let fx = WIND_PUSH_K * wind - DRAG * state.vx
  let fy = GRAVITY - LIFT_K * wind - DRAG * state.vy

  let dx = state.kx - state.anchorX
  let dy = state.ky - ANCHOR_Y
  let d = Math.hypot(dx, dy)
  if (d > state.L && d > 1e-6) {
    const ux = dx / d
    const uy = dy / d
    const stretch = d - state.L
    const spring = LINE_K * stretch
    fx -= spring * ux
    fy -= spring * uy
    const vr = state.vx * ux + state.vy * uy
    if (vr > 0) {
      fx -= LINE_DAMP * vr * ux
      fy -= LINE_DAMP * vr * uy
    }
  }

  state.vx += fx * h
  state.vy += fy * h
  state.kx += state.vx * h
  state.ky += state.vy * h

  // 约束后处理:绷紧时把位置少量拉回,保证拉伸有界。
  dx = state.kx - state.anchorX
  dy = state.ky - ANCHOR_Y
  d = Math.hypot(dx, dy)
  if (d > state.L && d > 1e-6) {
    const excess = d - state.L
    state.kx -= (dx / d) * excess * 0.06
    state.ky -= (dy / d) * excess * 0.06
    d -= excess * 0.06
  }
  const stretch = Math.max(0, d - state.L)
  state.tension = Math.min(1, stretch / (state.L * 0.35))
  if (stretch > state.L * BREAK_RATIO) state.stretchMs += h * 1000
  else state.stretchMs = 0
  if (state.stretchMs > BREAK_MS) {
    state.over = 'break'
    return
  }

  if (state.ky > GROUND_Y - 8) {
    state.over = 'crash'
    return
  }

  if (d < state.L - SLACK_PX && state.vy > STALL_VY) state.stallMs += h * 1000
  else state.stallMs = Math.max(0, state.stallMs - h * 2000)
  if (state.stallMs > STALL_MS) {
    state.over = 'stall'
    return
  }

  for (const b of state.birds) {
    b.x += b.vx * h
    if (b.x < -30) b.x = VIEW_W + 30
    else if (b.x > VIEW_W + 30) b.x = -30
    if (Math.hypot(b.x - state.kx, b.y - state.ky) < 16) {
      state.over = 'bird'
      return
    }
  }

  const speed = Math.hypot(state.vx, state.vy)
  if (speed > 30) updateHeading(state, Math.atan2(state.vy, state.vx))
}

/** 收集判定:风筝进入浮灯半径 + 12px 即得。 */
function collectLanterns(state: KiteState): void {
  for (const l of state.lanterns) {
    if (l.collected) continue
    if (Math.hypot(l.x - state.kx, l.y - state.ky) < l.r + 12) {
      l.collected = true
      state.collected += 1
      state.score += LANTERN_SCORE
    }
  }
}

/** 收齐本关浮灯:进入下一关或通关。 */
function checkLevelClear(state: KiteState): void {
  if (state.collected < LEVELS[state.level - 1]!.lanterns) return
  state.score += Math.floor(state.time) * 2
  if (state.level >= LEVELS.length) {
    state.score += WIN_BONUS
    state.over = 'win'
    return
  }
  state.level += 1
  resetPose(state)
  populate(state)
}

/**
 * 推进一帧:锚点朝 anchorX 限速移动,dL ∈ [-1,1] 收放线。
 * @param state - 状态。
 * @param dtMs - 帧时长(毫秒,钳制到 50)。
 * @param anchorX - 锚点目标横坐标。
 * @param dL - 收放线输入(-1 收线,+1 放线)。
 */
export function step(state: KiteState, dtMs: number, anchorX: number, dL: number): void {
  if (state.over !== null) return
  const dt = Math.min(50, Math.max(0, dtMs)) / 1000
  const target = Math.min(VIEW_W - 24, Math.max(24, anchorX))
  const move = Math.min(ANCHOR_SPEED * dt, Math.abs(target - state.anchorX))
  if (move > 0) state.anchorX += move * Math.sign(target - state.anchorX)
  state.L = Math.min(MAX_L, Math.max(MIN_L, state.L + dL * REEL_SPEED * dt))
  const sub = Math.max(1, Math.ceil(dt / 0.008))
  const h = dt / sub
  for (let i = 0; i < sub; i += 1) {
    physicsSubstep(state, h)
    if (state.over !== null) return
  }
  state.time -= dt
  if (state.time <= 0) {
    state.time = 0
    state.over = 'timeout'
    return
  }
  collectLanterns(state)
  if (state.over !== null) return
  checkLevelClear(state)
}