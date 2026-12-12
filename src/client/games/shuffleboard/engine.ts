/**
 * 沙壶球（shuffleboard）纯逻辑：俯视长桌上双方交替滑盘。红方（玩家）
 * 与蓝方（AI）每回合各滑 4 枚圆盘，从左端滑向右端分区（1/2/3 分及
 * 4 分悬边区）；圆盘受恒定摩擦减速率减速直至静止，盘间为等质量弹性
 * 碰撞，圆心滑过右端尽头或左缘即出局记 0 分。8 枚掷完后，只有最靠右
 * 在桌圆盘所在一方计分，该方所有停在分区内的圆盘按分值累加。
 * 三局两胜击败一名 AI，连胜 5 名技能递增的对手通关。
 * 全部随机均来自注入的 mulberry32，同种子重放完全一致。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 720
/** 逻辑画布高。 */
export const VIEW_H = 420
/** 桌面左缘 x（圆心越过此线出局）。 */
export const TABLE_LEFT = 28
/** 桌面上缘 y（侧壁内缘）。 */
export const TABLE_TOP = 64
/** 桌面下缘 y（侧壁内缘）。 */
export const TABLE_BOTTOM = 346
/** 桌面右端尽头 x（圆心越过此线即跌落尽头槽出局）。 */
export const END_X = 648
/** 悬边区起点 x（圆心位于 HANG_X..END_X 时前端悬空，记 4 分）。 */
export const HANG_X = 636
/** 3 分区起点 x。 */
export const ZONE3_X = 580
/** 2 分区起点 x。 */
export const ZONE2_X = 516
/** 1 分区起点 x。 */
export const ZONE1_X = 452
/** 出手点 x。 */
export const LAUNCH_X = 76
/** 出手点 y（桌面中线）。 */
export const LAUNCH_Y = (TABLE_TOP + TABLE_BOTTOM) / 2
/** 圆盘半径。 */
export const DISC_R = 12
/** 零蓄力最小初速。 */
export const MIN_SPEED = 150
/** 满蓄力最大初速。 */
export const MAX_SPEED = 395
/** 恒定摩擦减速率（像素/秒²）。 */
export const DECEL = 120
/** 瞄准最大偏角（弧度，0 表示正向右端）。 */
export const MAX_ANGLE = 0.36
/** 低于该速度判定静止并清零。 */
export const STOP_SPEED = 2
/** 侧壁反弹恢复系数。 */
export const WALL_RESTITUTION = 0.65
/** 盘-盘弹性碰撞恢复系数（等质量动量严格守恒）。 */
export const DISC_RESTITUTION = 0.94
/** 固定物理子步长（秒，防高速穿透）。 */
export const PHYSICS_DT = 1 / 120
/** 每方每回合可滑盘数。 */
export const DISCS_PER_SIDE = 4
/** AI 对手总数（关卡数）。 */
export const MAX_LEVEL = 5
/** 每场三局两胜所需胜局数。 */
export const WINS_PER_MATCH = 2
/** AI 出手前思考秒数。 */
export const AI_THINK = 0.75
/** 回合结算展示秒数。 */
export const ROUND_END_DURATION = 1.9
/** 单场胜负展示秒数。 */
export const MATCH_END_DURATION = 2.1

/** 单关 AI 对手参数。 */
export interface AiProfile {
  readonly name: string
  /** 常规落点目标 x。 */
  readonly targetX: number
  /** 常规落点偏角抖动幅度（弧度）。 */
  readonly angleNoise: number
  /** 常规落点力度抖动幅度（0..1）。 */
  readonly powerNoise: number
  /** 面对高分区玩家盘时尝试击落的概率。 */
  readonly knockChance: number
  /** 击落瞄准偏角误差幅度（弧度）。 */
  readonly knockNoise: number
}

/** 5 名技能递增的 AI 对手配置。 */
export const AI_PROFILES: readonly AiProfile[] = [
  { name: '木桌学徒', targetX: 495, angleNoise: 0.14, powerNoise: 0.06, knockChance: 0.05, knockNoise: 0.09 },
  { name: '酒吧熟手', targetX: 525, angleNoise: 0.11, powerNoise: 0.05, knockChance: 0.15, knockNoise: 0.075 },
  { name: '滑盘巧匠', targetX: 552, angleNoise: 0.085, powerNoise: 0.04, knockChance: 0.25, knockNoise: 0.062 },
  { name: '长台大师', targetX: 576, angleNoise: 0.062, powerNoise: 0.032, knockChance: 0.36, knockNoise: 0.052 },
  { name: '悬边宗师', targetX: 594, angleNoise: 0.046, powerNoise: 0.025, knockChance: 0.45, knockNoise: 0.044 },
]

/** 出手方：P 玩家（红），A AI（蓝）。 */
export type Side = 'P' | 'A'
/** 阶段：瞄准 / 滑行中 / 回合结算 / 单场结束 / 终局。 */
export type Phase = 'aim' | 'sliding' | 'roundEnd' | 'matchEnd' | 'over'
/** 双方成对数值：[玩家, AI]。 */
export type Pair = [number, number]

/** 一枚圆盘：位置、速度、归属及出局标记。 */
export interface Disc {
  x: number
  y: number
  vx: number
  vy: number
  owner: Side
  off: boolean
}

/** 一次出手的输入：偏角（弧度）与力度（0..1）。 */
export interface SlideInput {
  angle: number
  power: number
}

/** 一回合双方的分区得分。 */
export interface RoundPoints {
  p: number
  a: number
}

/** 整局状态：圆盘、出手方、阶段、回合、局分、关卡与终局状态。 */
export interface ShuffleboardState {
  discs: Disc[]
  turn: Side
  phase: Phase
  round: number
  /** 当前场次三局两胜局分：[玩家胜局, AI 胜局]。 */
  scores: Pair
  /** 整场累计分区得分：[玩家, AI]。 */
  points: Pair
  /** 最近一回合的分区得分。 */
  lastPoints: RoundPoints
  roundWinner: Side | null
  matchWinner: Side | null
  /** 当前对手关卡（1..5）。 */
  level: number
  over: boolean
  win: boolean
  /** 双方本回合剩余盘数：[玩家, AI]。 */
  left: Pair
  /** 当前阶段已持续秒数。 */
  phaseT: number
  /** 累计模拟秒数。 */
  time: number
  /** 最近一次碰撞坐标与强度（供渲染火花，纯读）。 */
  lastHit: { x: number, y: number, impulse: number, t: number } | null
  /** 注入的确定性随机源。 */
  rng: () => number
}

/**
 * mulberry32 伪随机数生成器：同种子产生完全一致的 [0, 1) 序列。
 * @param seed - 32 位整数种子。
 * @returns 返回 [0, 1) 浮点的随机函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 创建第 1 关开局状态。
 * @param rng - 注入的随机源（默认 mulberry32(1)）。
 * @returns 处于瞄准阶段、玩家先手的新状态。
 */
export function createState(rng: () => number = mulberry32(1)): ShuffleboardState {
  return {
    discs: [],
    turn: 'P',
    phase: 'aim',
    round: 1,
    scores: [0, 0],
    points: [0, 0],
    lastPoints: { p: 0, a: 0 },
    roundWinner: null,
    matchWinner: null,
    level: 1,
    over: false,
    win: false,
    left: [DISCS_PER_SIDE, DISCS_PER_SIDE],
    phaseT: 0,
    time: 0,
    lastHit: null,
    rng,
  }
}

/**
 * 力度（0..1）换算初速。
 * @param power - 力度，自动钳制到 0..1。
 * @returns 初速（像素/秒）。
 */
export function speedOf(power: number): number {
  const p = Math.max(0, Math.min(1, power))
  return MIN_SPEED + p * (MAX_SPEED - MIN_SPEED)
}

/**
 * 力度换算无碰撞时的理论滑行距离。
 * @param power - 力度 0..1。
 * @returns 到静止的总行程（像素）。
 */
export function travelOf(power: number): number {
  const v = speedOf(power)
  return (v * v) / (2 * DECEL)
}

/**
 * 期望滑行距离反算所需力度。
 * @param travel - 期望行程（像素）。
 * @returns 力度（可能略超 0..1，调用方按需钳制）。
 */
export function powerForTravel(travel: number): number {
  const v = Math.sqrt(Math.max(0, 2 * travel * DECEL))
  return (v - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)
}

/**
 * 预测无碰撞时的静止位置（渲染落点提示用）。
 * @param angle - 偏角（弧度）。
 * @param power - 力度 0..1。
 * @returns 静止坐标。
 */
export function predictStop(angle: number, power: number): { x: number, y: number } {
  const d = travelOf(power)
  return { x: LAUNCH_X + d * Math.cos(angle), y: LAUNCH_Y + d * Math.sin(angle) }
}

/**
 * 单个圆心坐标对应的分区分值；越过右端尽头或左缘一律 0 分。
 * @param x - 圆盘圆心 x。
 * @returns 0、1、2、3 或 4（悬边）。
 */
export function zoneValue(x: number): number {
  if (x > END_X || x < TABLE_LEFT) return 0
  if (x >= HANG_X) return 4
  if (x >= ZONE3_X) return 3
  if (x >= ZONE2_X) return 2
  if (x >= ZONE1_X) return 1
  return 0
}

/** 判定圆盘是否仍在有效桌面上。 */
function isOnTable(d: Disc): boolean {
  return !d.off && d.x <= END_X && d.x >= TABLE_LEFT
}

/**
 * 回合计分：仅最靠右在桌圆盘所属一方得分，累加该方所有在桌分区盘；
 * 若双方最远盘并列则双方均不得分。
 * @param state - 当前状态（只读）。
 * @returns 双方本回合得分。
 */
export function roundPoints(state: ShuffleboardState): RoundPoints {
  let maxP = -Infinity
  let maxA = -Infinity
  for (const d of state.discs) {
    if (!isOnTable(d)) continue
    if (d.owner === 'P') {
      if (d.x > maxP) maxP = d.x
    } else if (d.x > maxA) {
      maxA = d.x
    }
  }
  if (maxP === -Infinity && maxA === -Infinity) return { p: 0, a: 0 }
  if (Math.abs(maxP - maxA) < 1e-6) return { p: 0, a: 0 }
  const winner: Side = maxP > maxA ? 'P' : 'A'
  let pts = 0
  for (const d of state.discs) {
    if (isOnTable(d) && d.owner === winner) pts += zoneValue(d.x)
  }
  return winner === 'P' ? { p: pts, a: 0 } : { p: 0, a: pts }
}

/**
 * 当前出手方滑出一枚圆盘（仅瞄准阶段且仍有剩余盘时生效）。
 * @param state - 可变状态。
 * @param angle - 偏角（弧度），钳制到 ±MAX_ANGLE。
 * @param power - 力度，钳制到 0..1。
 */
export function slide(state: ShuffleboardState, angle: number, power: number): void {
  if (state.phase !== 'aim') return
  const idx = state.turn === 'P' ? 0 : 1
  if (state.left[idx] <= 0) return
  const a = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, angle))
  const v = speedOf(power)
  state.discs.push({
    x: LAUNCH_X,
    y: LAUNCH_Y,
    vx: v * Math.cos(a),
    vy: v * Math.sin(a),
    owner: state.turn,
    off: false,
  })
  state.left[idx] -= 1
  state.phase = 'sliding'
  state.phaseT = 0
}

/**
 * 读取指定关卡的 AI 参数。
 * @param level - 关卡号 1..5。
 * @returns 对应的 AI 配置。
 */
export function aiProfileOf(level: number): AiProfile {
  const idx = Math.max(0, Math.min(AI_PROFILES.length - 1, level - 1))
  return AI_PROFILES[idx]!
}

/**
 * AI 出手决策：按当前关卡参数选择稳健落点或重击击落对方高分盘，
 * 偏角与力度噪声均来自 state.rng。
 * @param state - 当前状态（消耗随机源）。
 * @returns 偏角与力度。
 */
export function aiSlide(state: ShuffleboardState): SlideInput {
  const prof = aiProfileOf(state.level)
  const noise = (amp: number): number => (state.rng() - 0.5) * 2 * amp
  const clampAngle = (a: number): number => Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, a))
  const clampPower = (p: number): number => Math.max(0, Math.min(1, p))
  let threat: Disc | null = null
  for (const d of state.discs) {
    if (!isOnTable(d) || d.owner !== 'P' || d.x < ZONE2_X) continue
    if (threat === null || d.x > threat.x) threat = d
  }
  if (threat !== null && state.rng() < prof.knockChance) {
    const dx = threat.x - LAUNCH_X
    const dy = threat.y - LAUNCH_Y
    // 重击击球：命中则把对方送出尽头，打偏则自身滑出（真实风险收益）。
    return {
      angle: clampAngle(Math.atan2(dy, dx) + noise(prof.knockNoise)),
      power: Math.max(0.92, Math.min(1, 0.96 + noise(0.03))),
    }
  }
  const laneBias = (state.rng() - 0.5) * 0.08
  return {
    angle: clampAngle(laneBias + noise(prof.angleNoise)),
    power: clampPower(powerForTravel(prof.targetX - LAUNCH_X) + noise(prof.powerNoise)),
  }
}

/**
 * 开始新回合：清盘、各补 4 枚，奇偶回合交替先手（第 1 回合玩家先）。
 * @param state - 可变状态。
 */
export function startRound(state: ShuffleboardState): void {
  state.discs = []
  state.left = [DISCS_PER_SIDE, DISCS_PER_SIDE]
  state.turn = state.round % 2 === 1 ? 'P' : 'A'
  state.phase = 'aim'
  state.phaseT = 0
  state.roundWinner = null
}

/**
 * 开始新一场（同关卡对手）：回合与局分归零。
 * @param state - 可变状态。
 */
export function startMatch(state: ShuffleboardState): void {
  state.round = 1
  state.scores = [0, 0]
  state.matchWinner = null
  startRound(state)
}

/**
 * 盘-盘等质量弹性碰撞：法向冲量交换与位置分离，动量严格守恒。
 * @param discs - 圆盘列表（原地修改）。
 * @returns 本步最大碰撞冲量及碰撞点，无碰撞返回 null。
 */
export function resolveCollisions(discs: Disc[]): { x: number, y: number, impulse: number } | null {
  let strongest: { x: number, y: number, impulse: number } | null = null
  const minDist = DISC_R * 2
  for (let i = 0; i < discs.length; i += 1) {
    const a = discs[i]!
    if (a.off) continue
    for (let j = i + 1; j < discs.length; j += 1) {
      const b = discs[j]!
      if (b.off) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.hypot(dx, dy)
      if (dist >= minDist) continue
      const nx = dist > 1e-6 ? dx / dist : 1
      const ny = dist > 1e-6 ? dy / dist : 0
      const push = (minDist - dist) / 2
      a.x -= nx * push
      a.y -= ny * push
      b.x += nx * push
      b.y += ny * push
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
      if (rel >= 0) continue
      const imp = ((1 + DISC_RESTITUTION) / 2) * rel
      a.vx += imp * nx
      a.vy += imp * ny
      b.vx -= imp * nx
      b.vy -= imp * ny
      const mag = Math.abs(imp)
      if (strongest === null || mag > strongest.impulse) {
        strongest = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, impulse: mag }
      }
    }
  }
  return strongest
}

/**
 * 推进一个物理子步：位移、恒定摩擦、侧壁反弹、尽头出局、盘间碰撞。
 * @param state - 可变状态。
 * @param h - 子步时长（秒）。
 */
export function physicsStep(state: ShuffleboardState, h: number): void {
  for (const d of state.discs) {
    if (d.off) continue
    d.x += d.vx * h
    d.y += d.vy * h
    const speed = Math.hypot(d.vx, d.vy)
    if (speed > 0) {
      const next = Math.max(0, speed - DECEL * h)
      if (next < STOP_SPEED) {
        d.vx = 0
        d.vy = 0
      } else {
        const k = next / speed
        d.vx *= k
        d.vy *= k
      }
    }
    if (d.y - DISC_R < TABLE_TOP) {
      d.y = TABLE_TOP + DISC_R
      d.vy = -d.vy * WALL_RESTITUTION
    } else if (d.y + DISC_R > TABLE_BOTTOM) {
      d.y = TABLE_BOTTOM - DISC_R
      d.vy = -d.vy * WALL_RESTITUTION
    }
    if (d.x > END_X || d.x < TABLE_LEFT) {
      d.off = true
      d.vx = 0
      d.vy = 0
      if (d.x > END_X) d.x = END_X + DISC_R + 10
    }
  }
  const hit = resolveCollisions(state.discs)
  if (hit !== null) {
    state.lastHit = { x: hit.x, y: hit.y, impulse: hit.impulse, t: state.time }
  }
}

/** 是否所有圆盘都已静止或出局。 */
function allSettled(state: ShuffleboardState): boolean {
  return state.discs.every((d) => d.off || (d.vx === 0 && d.vy === 0))
}

/** 一次滑行结束：仍有剩余盘则交替换手，否则结算回合。 */
function endThrow(state: ShuffleboardState): void {
  if (state.left[0] + state.left[1] > 0) {
    const nextTurn: Side = state.turn === 'P' ? 'A' : 'P'
    const nextIdx = nextTurn === 'P' ? 0 : 1
    state.turn = state.left[nextIdx] > 0 ? nextTurn : state.turn
    state.phase = 'aim'
    state.phaseT = 0
    return
  }
  const rp = roundPoints(state)
  state.lastPoints = rp
  state.points = [state.points[0] + rp.p, state.points[1] + rp.a]
  state.roundWinner = rp.p > rp.a ? 'P' : rp.a > rp.p ? 'A' : null
  if (state.roundWinner !== null) {
    state.scores[state.roundWinner === 'P' ? 0 : 1] += 1
  }
  state.phase = 'roundEnd'
  state.phaseT = 0
}

/** 回合结算结束：先达 2 胜局者赢得本场，否则进入下一回合。 */
function beginNextRound(state: ShuffleboardState): void {
  if (state.scores[0] >= WINS_PER_MATCH || state.scores[1] >= WINS_PER_MATCH) {
    state.matchWinner = state.scores[0] >= WINS_PER_MATCH ? 'P' : 'A'
    state.phase = 'matchEnd'
    state.phaseT = 0
    return
  }
  state.round += 1
  startRound(state)
}

/** 单场结束：玩家获胜升关（第 5 关通关），失利则游戏结束。 */
function resolveMatchEnd(state: ShuffleboardState): void {
  if (state.matchWinner !== 'P') {
    state.over = true
    state.win = false
    state.phase = 'over'
    return
  }
  if (state.level < MAX_LEVEL) {
    state.level += 1
    startMatch(state)
    return
  }
  state.over = true
  state.win = true
  state.phase = 'over'
}

/**
 * 推进一帧模拟：AI 思考后自动出手，滑行期执行物理子步，结算期定时流转。
 * @param state - 可变状态。
 * @param dt - 帧时长（秒）。
 */
export function step(state: ShuffleboardState, dt: number): void {
  if (dt <= 0) return
  state.time += dt
  switch (state.phase) {
    case 'aim':
      state.phaseT += dt
      if (state.turn === 'A' && state.phaseT >= AI_THINK) {
        const input = aiSlide(state)
        slide(state, input.angle, input.power)
      }
      return
    case 'sliding': {
      let remaining = dt
      while (remaining > 0) {
        const h = Math.min(PHYSICS_DT, remaining)
        physicsStep(state, h)
        remaining -= h
      }
      if (allSettled(state)) endThrow(state)
      return
    }
    case 'roundEnd':
      state.phaseT += dt
      if (state.phaseT >= ROUND_END_DURATION) beginNextRound(state)
      return
    case 'matchEnd':
      state.phaseT += dt
      if (state.phaseT >= MATCH_END_DURATION) resolveMatchEnd(state)
      return
    case 'over':
      return
  }
}
