/**
 * 相扑圈（sumo）纯逻辑引擎：土俵圈内两名圆盘力士的动量对抗。
 * 只含纯函数与可变状态对象，不含 DOM 与计时器；index.ts 用
 * requestAnimationFrame 驱动 step，单元测试用固定 dt 与注入的
 * mulberry32 种子驱动。
 */

/** 逻辑视口宽度（px）。 */
export const VIEW_W = 560
/** 逻辑视口高度（px）。 */
export const VIEW_H = 400
/** 土俵圈圆心 x（px）。 */
export const RING_CX = 280
/** 土俵圈圆心 y（px）。 */
export const RING_CY = 235
/** 土俵圈半径（px）：力士中心与圆心距离超过它即出局。 */
export const RING_R = 155
/** 力士圆盘半径（px）。 */
export const DISK_R = 16
/** 等级总数：连过 MAX_LEVEL 级即通关。 */
export const MAX_LEVEL = 3
/** 每个等级需要连续击败的对手数。 */
export const OPPONENTS_PER_LEVEL = 3

/** 玩家加速度（px/s^2）。 */
const ACCEL = 560
/** AI 基础加速度（px/s^2），随等级小幅上升但始终低于玩家。 */
const AI_ACCEL = 380
/** AI 每级加速度增量（px/s^2）。 */
const AI_ACCEL_PER_LEVEL = 15
/** 速度指数衰减系数（摩擦）。 */
const FRICTION = 2.6
/** 碰撞恢复系数（接近完全弹性）。 */
const RESTITUTION = 0.98
/** 主动冲撞加成上限：接触瞬间速度差带来的额外冲量倍率。 */
const CHARGE_BONUS_MAX = 0.5
/** 冲撞加成满值对应的速度差（px/s）。 */
const CHARGE_DIFF_SPEED = 300
/** 准备阶段时长（秒）。 */
const READY_TIME = 0.9
/** 回合结束展示时长（秒）。 */
const ROUND_END_TIME = 1.5
/** 单回合时限（秒）：超时后离圆心更远者判负，避免僵局。 */
const ROUND_TIME = 20

/** 力士圆盘：位置与速度。 */
export interface Disk {
  /** 中心 x（px）。 */
  x: number
  /** 中心 y（px）。 */
  y: number
  /** x 方向速度（px/s）。 */
  vx: number
  /** y 方向速度（px/s）。 */
  vy: number
}

/** 回合阶段：准备、对局、回合结束、失败终局、通关终局。 */
export type Phase = 'ready' | 'playing' | 'roundEnd' | 'over' | 'cleared'

/** AI 行为档位：鲁莽直冲 / 绕圈防守 / 沿边诱敌。 */
export type Tier = 'reckless' | 'defensive' | 'baiter'

/** 玩家输入：方向键合成的 -1/0/1 分量。 */
export interface SumoInput {
  /** x 方向指令（-1/0/1）。 */
  ax: number
  /** y 方向指令（-1/0/1）。 */
  ay: number
}

/** 最近一次碰撞的落点与冲量强度（渲染粒子用）。 */
export interface HitMark {
  /** 碰撞点 x。 */
  x: number
  /** 碰撞点 y。 */
  y: number
  /** 冲量大小（渲染粒子强度）。 */
  power: number
}

/** 一局相扑的完整状态。 */
export interface SumoState {
  /** 总流逝时间（秒，终局后冻结）。 */
  t: number
  /** 当前阶段内的时间（秒）。 */
  phaseT: number
  /** 本回合内的时间（秒）。 */
  roundT: number
  /** 玩家（蓝）力士。 */
  p: Disk
  /** AI（红）力士。 */
  e: Disk
  /** 当前阶段。 */
  phase: Phase
  /** 当前对战内的回合序号（1 起）。 */
  round: number
  /** 玩家在本对战内已赢下的回合数。 */
  wins: number
  /** AI 在本对战内已赢下的回合数。 */
  eWins: number
  /** 玩家累计赢下的回合总数（计分上报用，单调递增）。 */
  totalWins: number
  /** 本等级内当前对手序号（0 起）。 */
  opponent: number
  /** 当前等级（1 起）。 */
  level: number
  /** AI 质量（玩家质量恒为 1）。 */
  massE: number
  /** 最近一回合胜者（roundEnd 及之后有效）。 */
  lastRoundWinner: 'p' | 'e' | null
  /** 终局标记：玩家失败。 */
  over: boolean
  /** 终局标记：玩家通关。 */
  cleared: boolean
  /** 帮助面板是否打开（playing 阶段打开时冻结模拟）。 */
  helpOpen: boolean
  /** AI 绕圈方向（±1，每回合重掷）。 */
  orbitDir: number
  /** 最近一次碰撞记录（无碰撞为 null）。 */
  lastHit: HitMark | null
  /** 注入的随机源（AI 抖动等），测试注入 mulberry32。 */
  rng: () => number
}

/**
 * mulberry32 确定性随机数生成器。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 随机数的函数，同种子序列完全一致。
 */
export function mulberry32(seed: number): () => number {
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
 * 由等级推得 AI 质量：等级越高体重差越大。
 * @param level - 等级（1 起）。
 * @returns AI 质量（玩家质量恒为 1）。
 */
export function massOfLevel(level: number): number {
  return 1 + 0.15 * (level - 1)
}

/**
 * 由对手序号推得 AI 档位：鲁莽 / 防守 / 诱敌轮转。
 * @param opponent - 对手序号（0 起）。
 * @returns 该对手的行为档位。
 */
export function tierOf(opponent: number): Tier {
  const order: Tier[] = ['reckless', 'defensive', 'baiter']
  return order[opponent % 3]!
}

/**
 * 开新局：等级 1 对手 0，双方在圈内静止对峙。
 * @param seed - rng 种子（默认 1，测试注入不同种子）。
 * @returns 初始状态。
 */
export function createState(seed = 1): SumoState {
  const state: SumoState = {
    t: 0,
    phaseT: 0,
    roundT: 0,
    p: { x: RING_CX, y: RING_CY + 58, vx: 0, vy: 0 },
    e: { x: RING_CX, y: RING_CY - 58, vx: 0, vy: 0 },
    phase: 'ready',
    round: 1,
    wins: 0,
    eWins: 0,
    totalWins: 0,
    opponent: 0,
    level: 1,
    massE: massOfLevel(1),
    lastRoundWinner: null,
    over: false,
    cleared: false,
    helpOpen: false,
    orbitDir: 1,
    lastHit: null,
    rng: mulberry32(seed),
  }
  resetRound(state)
  return state
}

/**
 * 推进一帧（dt 秒）：按阶段驱动准备倒计时、对局物理、回合结算。
 * @param state - 局状态（原地修改）。
 * @param dt - 步长（秒，上游已钳制）。
 * @param input - 本帧玩家方向输入。
 */
export function step(state: SumoState, dt: number, input: SumoInput): void {
  if (state.over || state.cleared) return
  state.t += dt
  state.phaseT += dt
  if (state.phase === 'ready') {
    if (state.phaseT >= READY_TIME) {
      state.phase = 'playing'
      state.phaseT = 0
      state.roundT = 0
    }
    return
  }
  if (state.phase === 'roundEnd') {
    // 回合结束后力士继续滑行减速，仅作视觉过渡，不再判定出局。
    applyFriction(state, dt)
    integrate(state, dt)
    if (state.phaseT >= ROUND_END_TIME) advanceMatch(state)
    return
  }
  if (state.phase !== 'playing' || state.helpOpen) return
  state.roundT += dt
  movePlayer(state, dt, input)
  moveAI(state, dt)
  applyFriction(state, dt)
  integrate(state, dt)
  collide(state)
  checkOut(state)
  checkStall(state)
}

/**
 * 处理一次两盘碰撞：位置分离 + 沿法线的冲量交换。
 * 冲量按质量反向均摊，总动量严格守恒；接触瞬间速度差给主动
 * 冲撞方一侧更大的冲量倍率（加成同时作用于双方，不破坏守恒）。
 * @param state - 局状态（原地修改两盘的位置与速度）。
 */
export function collide(state: SumoState): void {
  const dx = state.e.x - state.p.x
  const dy = state.e.y - state.p.y
  const d = Math.hypot(dx, dy)
  if (d >= DISK_R * 2) return
  const nx = d > 1e-9 ? dx / d : 0
  const ny = d > 1e-9 ? dy / d : -1
  // 等份分离重叠位置。
  const overlap = DISK_R * 2 - d
  state.p.x -= nx * overlap / 2
  state.p.y -= ny * overlap / 2
  state.e.x += nx * overlap / 2
  state.e.y += ny * overlap / 2
  const vn = (state.p.vx - state.e.vx) * nx + (state.p.vy - state.e.vy) * ny
  if (vn <= 0) return
  const m1 = 1
  const m2 = state.massE
  const sp = Math.hypot(state.p.vx, state.p.vy)
  const se = Math.hypot(state.e.vx, state.e.vy)
  const diff = Math.abs(sp - se) / CHARGE_DIFF_SPEED
  const bonus = 1 + CHARGE_BONUS_MAX * Math.min(1, diff)
  const j = (1 + RESTITUTION) * vn * bonus / (1 / m1 + 1 / m2)
  state.p.vx -= (j / m1) * nx
  state.p.vy -= (j / m1) * ny
  state.e.vx += (j / m2) * nx
  state.e.vy += (j / m2) * ny
  state.lastHit = { x: (state.p.x + state.e.x) / 2, y: (state.p.y + state.e.y) / 2, power: j }
}

/** 把 -1..1 的输入分量量化为 -1/0/1。 */
function clampInput(v: number): number {
  return v < 0 ? -1 : v > 0 ? 1 : 0
}

/** 玩家推力：斜向输入做 45° 归一化，避免斜走更快。 */
function movePlayer(state: SumoState, dt: number, input: SumoInput): void {
  let ax = clampInput(input.ax)
  let ay = clampInput(input.ay)
  if (ax !== 0 && ay !== 0) {
    ax *= Math.SQRT1_2
    ay *= Math.SQRT1_2
  }
  state.p.vx += ACCEL * ax * dt
  state.p.vy += ACCEL * ay * dt
}

/** AI 推力：按档位朝目标点加速，加速度随等级小幅上升。 */
function moveAI(state: SumoState, dt: number): void {
  const dir = aiDir(state)
  const a = AI_ACCEL + AI_ACCEL_PER_LEVEL * (state.level - 1)
  state.e.vx += a * dir.x * dt
  state.e.vy += a * dir.y * dt
}

/** 求二维向量单位化（零向量返回 (0,-1)，竖直开局用）。 */
function norm(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y)
  if (len < 1e-9) return { x: 0, y: -1 }
  return { x: x / len, y: y / len }
}

/** AI 档位目标点：鲁莽直冲玩家；防守绕圈伺机反冲；诱敌沿边等待玩家越界后反冲。 */
function aiDir(state: SumoState): { x: number; y: number } {
  const tier = tierOf(state.opponent)
  const p = state.p
  const e = state.e
  // 鲁莽档追踪玩家上一时刻的位置（滞后瞄准）：直线突进容易冲过头，
  // 玩家侧移即可让其扑空冲向边缘——可被反击的经典力士突进。
  let tx = p.x - p.vx * 0.45
  let ty = p.y - p.vy * 0.45
  if (tier === 'defensive') {
    const ang = Math.atan2(e.y - RING_CY, e.x - RING_CX) + state.orbitDir * 0.5
    const rr = RING_R * 0.55
    tx = RING_CX + Math.cos(ang) * rr
    ty = RING_CY + Math.sin(ang) * rr
    // 玩家靠近且速度低时抓住机会反冲。
    if (Math.hypot(p.x - e.x, p.y - e.y) < 80 && Math.hypot(p.vx, p.vy) < 90) {
      tx = p.x
      ty = p.y
    }
  } else if (tier === 'baiter') {
    const away = norm(e.x - p.x, e.y - p.y)
    const rr = RING_R * 0.8
    tx = RING_CX + away.x * rr
    ty = RING_CY + away.y * rr
    // 玩家冲出安全半径且带速度时反冲其侧面。
    const pd = Math.hypot(p.x - RING_CX, p.y - RING_CY)
    if (pd > RING_R * 0.72 && Math.hypot(p.vx, p.vy) > 120) {
      tx = p.x
      ty = p.y
    }
  }
  let dx = tx - e.x
  let dy = ty - e.y
  // 轻微随机抖动，避免 AI 轨迹完全确定。
  const wob = (state.rng() - 0.5) * 0.4
  const cos = Math.cos(wob)
  const sin = Math.sin(wob)
  return norm(dx * cos - dy * sin, dx * sin + dy * cos)
}

/** 摩擦：两盘速度同乘指数衰减因子。 */
function applyFriction(state: SumoState, dt: number): void {
  const f = Math.exp(-FRICTION * dt)
  state.p.vx *= f
  state.p.vy *= f
  state.e.vx *= f
  state.e.vy *= f
}

/** 位置积分，并把圆盘夹在视口内（回合外的滑行仅作视觉）。 */
function integrate(state: SumoState, dt: number): void {
  state.p.x += state.p.vx * dt
  state.p.y += state.p.vy * dt
  state.e.x += state.e.vx * dt
  state.e.y += state.e.vy * dt
  for (const d of [state.p, state.e]) {
    if (d.x < DISK_R) { d.x = DISK_R; if (d.vx < 0) d.vx = 0 }
    if (d.x > VIEW_W - DISK_R) { d.x = VIEW_W - DISK_R; if (d.vx > 0) d.vx = 0 }
    if (d.y < DISK_R) { d.y = DISK_R; if (d.vy < 0) d.vy = 0 }
    if (d.y > VIEW_H - DISK_R) { d.y = VIEW_H - DISK_R; if (d.vy > 0) d.vy = 0 }
  }
}

/** 出局判定：任一力士中心出圈即结束本回合，双方同出时更远者负。 */
function checkOut(state: SumoState): void {
  const pd = Math.hypot(state.p.x - RING_CX, state.p.y - RING_CY)
  const ed = Math.hypot(state.e.x - RING_CX, state.e.y - RING_CY)
  if (pd <= RING_R && ed <= RING_R) return
  let winner: 'p' | 'e' | null
  if (pd > RING_R && ed <= RING_R) winner = 'e'
  else if (ed > RING_R && pd <= RING_R) winner = 'p'
  else winner = pd > ed ? 'e' : 'p'
  endRound(state, winner)
}

/** 僵局判定：回合超时后离圆心更远者判负，逼双方主动进攻。 */
function checkStall(state: SumoState): void {
  if (state.roundT <= ROUND_TIME) return
  const pd = Math.hypot(state.p.x - RING_CX, state.p.y - RING_CY)
  const ed = Math.hypot(state.e.x - RING_CX, state.e.y - RING_CY)
  endRound(state, pd >= ed ? 'e' : 'p')
}

/** 结束本回合：记录胜者并进入展示阶段。 */
function endRound(state: SumoState, winner: 'p' | 'e'): void {
  state.lastRoundWinner = winner
  if (winner === 'p') {
    state.wins += 1
    state.totalWins += 1
  } else {
    state.eWins += 1
  }
  state.phase = 'roundEnd'
  state.phaseT = 0
}

/** 回合结束后推进赛程：先赢 2 回合赢下对战，连过 3 对手升级，失败即终局。 */
function advanceMatch(state: SumoState): void {
  if (state.wins >= 2) {
    state.opponent += 1
    if (state.opponent >= OPPONENTS_PER_LEVEL) {
      state.opponent = 0
      state.level += 1
      if (state.level > MAX_LEVEL) {
        // 通关:等级停在最后一关,over 保持 false(它只标记玩家失败)。
        state.level = MAX_LEVEL
        state.cleared = true
        state.phase = 'cleared'
        return
      }
      state.massE = massOfLevel(state.level)
    }
    state.wins = 0
    state.eWins = 0
    state.round = 1
  } else if (state.eWins >= 2) {
    state.over = true
    state.phase = 'over'
    return
  } else {
    state.round += 1
  }
  resetRound(state)
}

/** 重置双方到开局对峙位并回到准备阶段（重掷绕圈方向）。 */
function resetRound(state: SumoState): void {
  state.p.x = RING_CX
  state.p.y = RING_CY + 58
  state.p.vx = 0
  state.p.vy = 0
  state.e.x = RING_CX
  state.e.y = RING_CY - 58
  state.e.vx = 0
  state.e.vy = 0
  state.phase = 'ready'
  state.phaseT = 0
  state.roundT = 0
  state.lastRoundWinner = null
  state.lastHit = null
  state.orbitDir = state.rng() < 0.5 ? -1 : 1
}

/**
 * 力士当前速率（px/s）。
 * @param d - 力士圆盘。
 * @returns 速度矢量模长。
 */
export function diskSpeed(d: Disk): number {
  return Math.hypot(d.vx, d.vy)
}
