/**
 * 抽陀螺纯逻辑：俯视圆形竞技场，玩家与 AI 各一枚陀螺，角速度 ω（rpm）
 * 随时间衰减，滑入外圈粗糙带衰减更快。空格 / 点击抽鞭：节奏窗口内
 * 命中给满加成，窗口外只有弱加成并消耗体力。两陀螺相碰时 ω 高者把
 * 低者撞开（冲量 ∝ ω 差）并夺走其部分 ω；ω 降到 0 的陀螺倒下输掉本
 * 回合。共 5 回合，AI 逐回合更快更重、场地光滑区更小。所有随机来自
 * 注入的 rng（mulberry32），同 seed 下逐步重放完全确定。时间单位秒。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 400
/** 竞技场中心 x。 */
export const CX = 320
/** 竞技场中心 y。 */
export const CY = 214
/** 第 1 回合竞技场半径。 */
export const BASE_RING_R = 170
/** 陀螺碰撞半径。 */
export const TOP_R = 14
/** 光滑区占半径比例，之外为粗糙带（衰减倍率 ROUGH_MULT）。 */
export const SMOOTH_RATIO = 0.78
/** 粗糙带衰减倍率。 */
export const ROUGH_MULT = 3.2
/** 开局 ω（rpm）。 */
export const START_OMEGA = 1250
/** ω 上限。 */
export const MAX_OMEGA = 1600
/** 基础线性衰减（rpm/s）。 */
export const BASE_DECAY = 30
/** 与 ω 成比例的衰减系数（1/s）。 */
export const REL_DECAY = 0.035
/** 窗口内抽鞭加成。 */
export const FULL_BOOST = 180
/** 窗口外抽鞭弱加成。 */
export const WEAK_BOOST = 50
/** 体力上限（可抽 3 鞭）。 */
export const MAX_STAMINA = 3
/** 体力回复速度（点/秒）。 */
export const STAMINA_REGEN = 0.4
/** 节奏周期秒数。 */
export const PULSE_PERIOD = 1.2
/** 节奏窗口起点（周期内秒数）。 */
export const WINDOW_START = 0.66
/** 节奏窗口终点（周期内秒数）。 */
export const WINDOW_END = 0.84
/** 操控加速度（px/s²）。 */
export const STEER_ACC = 520
/** 速度阻尼（1/s）。 */
export const DRAG = 2.6
/** 碰撞后的冷却秒数。 */
export const HIT_CD = 0.3
/** 倒下动画秒数。 */
export const FALL_SECONDS = 0.9
/** 总回合数。 */
export const ROUND_COUNT = 5
/** 总命数。 */
export const MAX_LIVES = 2
/** AI 满加成抽鞭的加成量（低于玩家，让节奏时机真正有价值）。 */
export const AI_FULL_BOOST = 150
/** AI 弱加成抽鞭的加成量。 */
export const AI_WEAK_BOOST = 40

/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win'
/** 哪一方。 */
export type Side = 'player' | 'ai'
/** 抽鞭结果：满加成 / 弱加成 / 无（体力不足）。 */
export type WhipResult = 'full' | 'weak' | 'none'

/** 一枚陀螺。 */
export interface Top {
  /** 位置。 */
  x: number
  y: number
  /** 速度（px/s）。 */
  vx: number
  vy: number
  /** 角速度 rpm，≤0 即倒下。 */
  omega: number
  /** 体力 0..MAX_STAMINA。 */
  stamina: number
}

/** 回合难度参数。 */
export interface LevelSpec {
  /** 竞技场半径。 */
  ringR: number
  /** AI 开局 ω。 */
  aiOmega: number
  /** AI 操控加速度。 */
  aiAcc: number
  /** AI 质量（撞开它的冲量按质量折减）。 */
  aiMass: number
  /** AI 抽鞭平均间隔秒。 */
  aiInterval: number
  /** AI 抽鞭命中满加成的概率。 */
  aiSkill: number
}

/** 游戏状态。 */
export interface SpinningTopState {
  /** 注入的伪随机源。 */
  rng: () => number
  /** 玩家陀螺。 */
  player: Top
  /** AI 陀螺。 */
  ai: Top
  /** 当前回合（0 基）。 */
  round: number
  /** 竞技场半径。 */
  ringR: number
  /** 当前回合难度。 */
  level: LevelSpec
  /** 剩余命数。 */
  lives: number
  /** 得分。 */
  score: number
  /** 阶段。 */
  phase: Phase
  /** 是否已结束（over 或 win）。 */
  over: boolean
  /** 正在倒下的一方。 */
  falling: Side | null
  /** 倒下动画剩余秒数。 */
  fallTimer: number
  /** 碰撞冷却剩余秒数。 */
  hitCd: number
  /** 节奏相位（0..PULSE_PERIOD）。 */
  pulseT: number
  /** AI 下次抽鞭倒计时。 */
  aiWhipTimer: number
  /** 玩家上次抽鞭结果提示剩余秒数。 */
  whipFlash: number
  /** 上次抽鞭结果（渲染读取）。 */
  lastWhip: WhipResult
  /** 玩家撞赢次数。 */
  collisionsWon: number
  /** 横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
  paused: boolean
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

/** 第 round 回合（0 基）的难度参数：AI 更快更重，场地更小。 */
export function levelFor(round: number): LevelSpec {
  const r = Math.min(round, ROUND_COUNT - 1)
  return {
    ringR: BASE_RING_R - r * 9,
    aiOmega: 1150 + r * 40,
    aiAcc: 300 + r * 32,
    aiMass: 1 + r * 0.14,
    aiInterval: Math.max(0.9, 1.25 - r * 0.05),
    aiSkill: 0.2 + r * 0.06,
  }
}

/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export function readPhase(s: SpinningTopState): Phase {
  return s.phase
}

/** 取某一方的陀螺。 */
export function topOf(s: SpinningTopState, side: Side): Top {
  return side === 'player' ? s.player : s.ai
}

/** 建一枚陀螺。 */
function makeTop(x: number, y: number, omega: number): Top {
  return { x, y, vx: 0, vy: 0, omega, stamina: MAX_STAMINA }
}

/** 新建一局（第 1 回合，注入 rng）。 */
export function createState(rng: () => number): SpinningTopState {
  const level = levelFor(0)
  return {
    rng,
    player: makeTop(CX - 70, CY, START_OMEGA),
    ai: makeTop(CX + 70, CY, level.aiOmega),
    round: 0,
    ringR: level.ringR,
    level,
    lives: MAX_LIVES,
    score: 0,
    phase: 'playing',
    over: false,
    falling: null,
    fallTimer: 0,
    hitCd: 0,
    pulseT: 0,
    aiWhipTimer: 0.9,
    whipFlash: 0,
    lastWhip: 'none',
    collisionsWon: 0,
    banner: '第 1 回合',
    bannerTimer: 2,
    helpOpen: false,
    paused: false,
    time: 0,
  }
}

/** 节奏窗口是否开启（窗口宽 0.18 秒 ≈ 11 帧）。 */
export function windowOpen(s: SpinningTopState): boolean {
  return s.pulseT >= WINDOW_START && s.pulseT < WINDOW_END
}

/** 陀螺是否处于粗糙外圈。 */
export function onRough(s: SpinningTopState, t: Top): boolean {
  return Math.hypot(t.x - CX, t.y - CY) > s.ringR * SMOOTH_RATIO
}

/**
 * 玩家抽鞭：窗口内 +FULL_BOOST 且不耗体力；窗口外 +WEAK_BOOST 并耗 1 体力，
 * 体力不足则不产生任何加成。ω 封顶 MAX_OMEGA。非进行中或正在倒下时不做事。
 * @param s - 游戏状态（就地修改）。
 * @returns 抽鞭结果。
 */
export function whip(s: SpinningTopState): WhipResult {
  if (s.phase !== 'playing' || s.falling !== null) return 'none'
  const p = s.player
  let result: WhipResult
  if (windowOpen(s)) {
    p.omega += FULL_BOOST
    result = 'full'
  } else if (p.stamina >= 1) {
    p.stamina -= 1
    p.omega += WEAK_BOOST
    result = 'weak'
  } else {
    result = 'none'
  }
  p.omega = Math.min(MAX_OMEGA, p.omega)
  s.lastWhip = result
  s.whipFlash = 0.4
  return result
}

/**
 * 玩家操控：每帧按方向施加一帧加速度（向量不要求归一化）。
 * @param s - 游戏状态（就地修改）。
 * @param dx - 方向 x。
 * @param dy - 方向 y。
 */
export function steer(s: SpinningTopState, dx: number, dy: number): void {
  if (s.phase !== 'playing' || s.falling === 'player') return
  const len = Math.hypot(dx, dy)
  if (len < 1e-6) return
  s.player.vx += (dx / len) * STEER_ACC / 60
  s.player.vy += (dy / len) * STEER_ACC / 60
}

/**
 * 推进一枚陀螺的位置、阻尼、边界反弹与 ω 衰减。
 * @param s - 游戏状态。
 * @param t - 目标陀螺（就地修改）。
 * @param dt - 步长秒数。
 */
function moveTop(s: SpinningTopState, t: Top, dt: number): void {
  t.vx -= t.vx * DRAG * dt
  t.vy -= t.vy * DRAG * dt
  t.x += t.vx * dt
  t.y += t.vy * dt
  const d = Math.hypot(t.x - CX, t.y - CY)
  const limit = s.ringR - TOP_R
  if (d > limit && d > 0) {
    const nx = (t.x - CX) / d
    const ny = (t.y - CY) / d
    t.x = CX + nx * limit
    t.y = CY + ny * limit
    const vn = t.vx * nx + t.vy * ny
    if (vn > 0) {
      t.vx -= vn * nx * 1.45
      t.vy -= vn * ny * 1.45
    }
  }
  if (t.omega <= 0) return
  const mult = onRough(s, t) ? ROUGH_MULT : 1
  t.omega -= (BASE_DECAY + t.omega * REL_DECAY) * mult * dt
  if (t.omega < 0) t.omega = 0
}

/** 两陀螺圆-圆碰撞：ω 高者把低者撞开并夺走 ω。 */
function collide(s: SpinningTopState): void {
  const a = s.player
  const b = s.ai
  const dx = b.x - a.x
  const dy = b.y - a.y
  const d = Math.hypot(dx, dy)
  if (d >= TOP_R * 2 || s.hitCd > 0 || s.falling !== null) return
  s.hitCd = HIT_CD
  const nx = d > 1e-6 ? dx / d : 1
  const ny = d > 1e-6 ? dy / d : 0
  const diff = a.omega - b.omega
  const playerWins = diff >= 0
  const winner = playerWins ? a : b
  const loser = playerWins ? b : a
  const loserMass = playerWins ? s.level.aiMass : 1
  const mag = Math.abs(diff)
  const dir = playerWins ? 1 : -1
  loser.vx += nx * dir * (70 + mag * 0.4) / loserMass
  loser.vy += ny * dir * (70 + mag * 0.4) / loserMass
  winner.vx -= nx * dir * (18 + mag * 0.1)
  winner.vy -= ny * dir * (18 + mag * 0.1)
  const steal = 10 + mag * 0.08
  loser.omega = Math.max(0, loser.omega - steal)
  winner.omega = Math.min(MAX_OMEGA, winner.omega + steal * 0.5)
  // 把两者沿碰撞法线分开，避免下一帧仍重叠。
  const overlap = TOP_R * 2 - d
  a.x -= nx * overlap * 0.5
  a.y -= ny * overlap * 0.5
  b.x += nx * overlap * 0.5
  b.y += ny * overlap * 0.5
  if (playerWins) {
    s.collisionsWon += 1
    s.score += 5
  }
}

/** 测试用：当前两陀螺是否接触（供断言碰撞几何可达）。 */
export function collideForTest(s: SpinningTopState): boolean {
  return Math.hypot(s.ai.x - s.player.x, s.ai.y - s.player.y) < TOP_R * 2
}

/** AI 抽鞭：按概率命中满加成，否则按当前节奏窗口裁决（AI 弱加成不耗体力）。 */
function aiWhip(s: SpinningTopState): void {
  const b = s.ai
  if (s.rng() < s.level.aiSkill || windowOpen(s)) {
    b.omega = Math.min(MAX_OMEGA, b.omega + AI_FULL_BOOST)
  } else {
    b.omega = Math.min(MAX_OMEGA, b.omega + AI_WEAK_BOOST)
  }
}

/** 回合结束：一方倒下；胜则推进回合，败则扣命。 */
function resolveRound(s: SpinningTopState): void {
  const won = s.falling === 'ai'
  s.falling = null
  s.fallTimer = 0
  if (!won) {
    s.lives -= 1
    if (s.lives <= 0) {
      s.lives = 0
      s.phase = 'over'
      s.over = true
      return
    }
    s.banner = '再战一次（剩 ' + s.lives + ' 命）'
  } else {
    s.score += 100
    s.round += 1
    if (s.round >= ROUND_COUNT) {
      s.phase = 'win'
      s.over = true
      return
    }
    s.banner = '第 ' + (s.round + 1) + ' 回合'
  }
  s.bannerTimer = 2
  // 重摆双方陀螺，应用新回合场地与难度。
  const level = levelFor(s.round)
  s.level = level
  s.ringR = level.ringR
  s.player = makeTop(CX - 70, CY, START_OMEGA)
  s.ai = makeTop(CX + 70, CY, level.aiOmega)
  s.hitCd = 0
  s.aiWhipTimer = 0.9
}

/**
 * 推进模拟：节奏相位、AI 操控与抽鞭、双方移动与衰减、碰撞、倒下判定。
 * 非进行中阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 */
export function step(s: SpinningTopState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  s.pulseT += dt
  if (s.pulseT >= PULSE_PERIOD) s.pulseT -= PULSE_PERIOD
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.whipFlash > 0) s.whipFlash = Math.max(0, s.whipFlash - dt)
  if (s.hitCd > 0) s.hitCd = Math.max(0, s.hitCd - dt)
  s.player.stamina = Math.min(MAX_STAMINA, s.player.stamina + STAMINA_REGEN * dt)

  if (s.falling !== null) {
    moveTop(s, s.player, dt)
    moveTop(s, s.ai, dt)
    s.fallTimer -= dt
    if (s.fallTimer <= 0) resolveRound(s)
    return
  }

  // AI 操控：朝玩家加速；ω 明显吃亏时退向中心回避。
  const b = s.ai
  const tx = s.player.x - b.x
  const ty = s.player.y - b.y
  const tl = Math.hypot(tx, ty)
  const cautious = b.omega < s.player.omega - 150
  const ax = cautious ? CX - b.x : tx
  const ay = cautious ? CY - b.y : ty
  const al = Math.hypot(ax, ay)
  if (al > 1e-6 && (cautious || tl > TOP_R * 2 + 4)) {
    b.vx += (ax / al) * s.level.aiAcc * dt
    b.vy += (ay / al) * s.level.aiAcc * dt
  }
  s.aiWhipTimer -= dt
  if (s.aiWhipTimer <= 0) {
    aiWhip(s)
    s.aiWhipTimer = s.level.aiInterval * (0.8 + s.rng() * 0.4)
  }

  moveTop(s, s.player, dt)
  moveTop(s, s.ai, dt)
  collide(s)
  if (s.player.omega <= 0) {
    s.falling = 'player'
    s.fallTimer = FALL_SECONDS
  } else if (s.ai.omega <= 0) {
    s.falling = 'ai'
    s.fallTimer = FALL_SECONDS
  }
}
