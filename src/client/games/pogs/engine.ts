/**
 * 拍洋画纯逻辑：牌堆、蓄力、砸击、翻牌、结算的确定性函数。无 DOM、无计时器——
 * index.ts 用 requestAnimationFrame 驱动，单元测试用固定 dt 与注入的 rng 驱动。
 * 所有随机量（牌数、牌堆偏移、散落噪声、阵风）都来自注入的 mulberry32。
 */

/** 逻辑画布尺寸（px）。 */
export const VIEW_W = 600
export const VIEW_H = 360
/** 桌面（侧视）表面 y 与左右边界。 */
export const TABLE_Y = 250
export const TABLE_L = 60
export const TABLE_R = 540
/** 每回合开始时牌堆中心 x（rng 会再加少量偏移）。 */
export const STACK_X = 300
/** 一张洋画的尺寸：侧视时是一张薄片。 */
export const CARD_W = 44
export const CARD_H = 7
/** 砸牌器（重型圆片）半径与悬停高度。 */
export const SLAM_R = 15
export const SLAM_HOVER = 130
/** 砸牌器离牌堆中心的最小水平距离（不能压在牌堆正上方）。 */
export const MIN_AIM_OFFSET = 18
/** 蓄力条周期（秒）：力量 0→1→0 一个来回；松手时机就是技能。 */
export const CHARGE_PERIOD = 1.4
/** 每回合可砸次数。 */
export const SLAMS_PER_ROUND = 4
/** 每赢一张牌的得分。 */
export const SCORE_PER_CARD = 100

const GRAVITY = 1000
const SLAM_DROP_V = 1500
/** 砸点离牌越远，传到牌上的力量越小（距离尺度 px）。 */
const NEAR_DIST = 120
/** 牌堆顶层与底层分到的力量比例区间。 */
const REL_LO = 0.82
const REL_HI = 1
/** 牌堆中层分到的力量比例（理想力量的瞄准基准）。 */
const REL_MID = (REL_LO + REL_HI) / 2
/** 翻转圈数模型：flips = FLIP_BASE + FLIP_GAIN * lift + 噪声；奇数圈正面朝上。 */
const FLIP_BASE = 0.35
const FLIP_GAIN = 1.2
const FLIP_NOISE = 0.24
/** 牌堆越薄，每次砸击分到每张牌的力量越多（最多提升的比例）。 */
const THIN_BOOST = 0.15
const TAU = Math.PI * 2

/** 注入的伪随机数生成器，返回 [0,1)。 */
export type Rng = () => number

/** mulberry32：32 位种子的确定性伪随机数生成器。 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 一回合的难度参数。 */
export interface RoundSpec {
  /** 基础牌数（rng 可能再加 1）。 */
  readonly cards: number
  /** 牌的重量倍率：越重需要越大的力量。 */
  readonly mass: number
  /** 正面朝上的角度容差（弧度）：越小越难。 */
  readonly tol: number
  /** 阵风加速度幅度（px/s²）；0 为无风。 */
  readonly wind: number
}

/** 5 回合难度表：牌更多、更重、容差更窄、阵风更强。 */
export const ROUNDS: readonly RoundSpec[] = [
  { cards: 6, mass: 1, tol: 0.9, wind: 0 },
  { cards: 7, mass: 1.08, tol: 0.78, wind: 150 },
  { cards: 8, mass: 1.16, tol: 0.66, wind: 250 },
  { cards: 9, mass: 1.24, tol: 0.6, wind: 350 },
  { cards: 10, mass: 1.3, tol: 0.5, wind: 400 },
]

/** 牌的生命周期：在堆里 / 飞行中 / 落地背面 / 赢得 / 飞出桌面。 */
export type CardState = 'stack' | 'air' | 'down' | 'won' | 'lost'

export interface Card {
  x: number
  y: number
  vx: number
  vy: number
  /** 累计旋转角（弧度）。 */
  rot: number
  vrot: number
  /** 落地时是否正面朝上。 */
  faceUp: boolean
  /** 在剩余牌堆中的层号（0 为底）。 */
  stackIdx: number
  state: CardState
}

export type PogsPhase = 'aim' | 'charge' | 'drop' | 'scatter'

export interface RoundResult {
  won: number
  total: number
}

export interface PogsState {
  cards: Card[]
  slammer: { x: number, y: number, power: number }
  slamsLeft: number
  round: number
  score: number
  over: boolean
  /** 5 回合全部清空为 true；机会用完为 false。 */
  win: boolean
  t: number
  phase: PogsPhase
  chargeT: number
  /** 当前回合的牌重与容差。 */
  mass: number
  tol: number
  /** 水平阵风加速度（px/s²），带符号。 */
  wind: number
  /** 每回合结算记录（赢得数 / 总数）。 */
  rounds: RoundResult[]
}

/** 读取当前阶段（避免就地修改 phase 后的字面量类型收窄问题）。 */
export function readPhase(s: PogsState): PogsPhase {
  return s.phase
}

/** 蓄力条在时刻 t 的力量 0..1（三角波）。 */
export function chargePower(t: number): number {
  const p = (t % CHARGE_PERIOD) / CHARGE_PERIOD
  return p < 0.5 ? p * 2 : (1 - p) * 2
}

/** 剩余牌堆（stack/down）的中心 x；没有剩余牌时回到 STACK_X。 */
export function stackCenter(s: PogsState): number {
  let sum = 0
  let n = 0
  for (const c of s.cards) {
    if (c.state === 'stack' || c.state === 'down') { sum += c.x; n += 1 }
  }
  return n === 0 ? STACK_X : sum / n
}

/** 砸点距牌堆 MIN_AIM_OFFSET 时传到牌上的力量比例（理想瞄准的参考值）。 */
const NEAR_REF = 1 / (1 + MIN_AIM_OFFSET / NEAR_DIST)

/**
 * 牌堆中层的牌正好翻一圈（正面朝上）的理想力量；用于蓄力条提示与机器人瞄准。
 * @param round - 回合序号 1..5
 * @returns 力量 0..1
 */
export function sweetPower(round: number): number {
  const spec = ROUNDS[round - 1] ?? ROUNDS[0]!
  return ((1 - FLIP_BASE) / FLIP_GAIN) * spec.mass / (REL_MID * NEAR_REF)
}

/**
 * 牌堆中层正面朝上的力量区间 [lo, hi]（未计噪声），用于蓄力条甜区标记。
 * @param round - 回合序号 1..5
 * @returns [lo, hi]
 */
export function sweetBand(round: number): [number, number] {
  const spec = ROUNDS[round - 1] ?? ROUNDS[0]!
  const ftol = spec.tol / Math.PI
  const lo = ((1 - ftol - FLIP_BASE) / FLIP_GAIN) * spec.mass / (REL_MID * NEAR_REF)
  const hi = ((1 + ftol - FLIP_BASE) / FLIP_GAIN) * spec.mass / (REL_MID * NEAR_REF)
  return [Math.max(0, lo), Math.min(1, hi)]
}

/** 用当前回合参数重新摆牌（由 createState 与回合推进调用）。 */
function startRound(s: PogsState, rng: Rng): void {
  const spec = ROUNDS[s.round - 1] ?? ROUNDS[0]!
  const count = spec.cards + (rng() < 0.5 ? 0 : 1)
  const cx = STACK_X + (rng() - 0.5) * 40
  s.mass = spec.mass
  s.tol = spec.tol
  s.wind = spec.wind === 0 ? 0 : spec.wind * (0.6 + 0.8 * rng()) * (rng() < 0.5 ? -1 : 1)
  s.cards = []
  for (let i = 0; i < count; i += 1) {
    s.cards.push({
      x: cx + (rng() - 0.5) * 6,
      y: TABLE_Y - CARD_H / 2 - i * CARD_H,
      vx: 0, vy: 0, rot: 0, vrot: 0,
      faceUp: false, stackIdx: i, state: 'stack',
    })
  }
  s.slamsLeft = SLAMS_PER_ROUND
  s.phase = 'aim'
  s.chargeT = 0
  s.slammer.power = 0
  s.slammer.y = TABLE_Y - SLAM_HOVER
  s.slammer.x = cx + MIN_AIM_OFFSET + 6
}

/**
 * 创建一局新游戏（第 1 回合已摆好牌）。
 * @param rng - 注入的伪随机数生成器
 * @returns 初始状态
 */
export function createState(rng: Rng): PogsState {
  const s: PogsState = {
    cards: [],
    slammer: { x: STACK_X + MIN_AIM_OFFSET, y: TABLE_Y - SLAM_HOVER, power: 0 },
    slamsLeft: SLAMS_PER_ROUND,
    round: 1,
    score: 0,
    over: false,
    win: false,
    t: 0,
    phase: 'aim',
    chargeT: 0,
    mass: 1,
    tol: 0.9,
    wind: 0,
    rounds: [],
  }
  startRound(s, rng)
  return s
}

/**
 * 设置砸点：夹在桌面内，并与牌堆中心至少保持 MIN_AIM_OFFSET。
 * 只在 aim/charge 阶段生效。
 * @param s - 状态
 * @param x - 期望的水平位置
 */
export function setAim(s: PogsState, x: number): void {
  const phase = readPhase(s)
  if (s.over || (phase !== 'aim' && phase !== 'charge')) return
  const c = stackCenter(s)
  let ax = Math.max(TABLE_L + SLAM_R, Math.min(TABLE_R - SLAM_R, x))
  if (Math.abs(ax - c) < MIN_AIM_OFFSET) ax = c + (ax < c ? -MIN_AIM_OFFSET : MIN_AIM_OFFSET)
  ax = Math.max(TABLE_L + SLAM_R, Math.min(TABLE_R - SLAM_R, ax))
  s.slammer.x = ax
}

/** 开始蓄力（力量条从 0 开始来回摆动）。 */
export function startCharge(s: PogsState): void {
  if (s.over || readPhase(s) !== 'aim') return
  s.phase = 'charge'
  s.chargeT = 0
  s.slammer.power = 0
}

/**
 * 松手：砸牌器从悬停处落下，落地时按当前力量砸击。
 * @returns 是否成功触发（仅在 charge 阶段为 true）
 */
export function releaseSlam(s: PogsState): boolean {
  if (s.over || readPhase(s) !== 'charge') return false
  s.phase = 'drop'
  return true
}

/** 砸牌器落地：按力量、砸点距离、牌层位置给每张牌速度与角速度。 */
function impact(s: PogsState, rng: Rng): void {
  s.slamsLeft -= 1
  const energy = s.slammer.power
  const sx = s.slammer.x
  const dir = sx <= stackCenter(s) ? 1 : -1
  const stack = s.cards.filter((c) => c.state === 'stack' || c.state === 'down')
  const n = stack.length
  const thin = 1 + THIN_BOOST * (1 - n / Math.max(1, s.cards.length))
  stack.forEach((card, i) => {
    const rel = n > 1 ? REL_LO + (REL_HI - REL_LO) * (i / (n - 1)) : 1
    const near = 1 / (1 + Math.abs(sx - card.x) / NEAR_DIST)
    const lift = (energy / s.mass) * rel * near * thin
    const speed = 220 + 380 * lift
    card.vy = -speed * (0.9 + 0.2 * rng())
    const flight = (2 * -card.vy) / GRAVITY
    const flips = FLIP_BASE + FLIP_GAIN * lift + (rng() - 0.5) * FLIP_NOISE
    card.vrot = (dir * flips * Math.PI) / flight
    card.vx = dir * (30 + 160 * lift * lift) * (0.8 + 0.4 * rng())
    card.state = 'air'
  })
}

/** 一张牌落地：出界丢失，否则按旋转角容差判定正反面。 */
function land(s: PogsState, card: Card): void {
  card.y = TABLE_Y - CARD_H / 2
  card.vx = 0
  card.vy = 0
  card.vrot = 0
  if (card.x - CARD_H < TABLE_L || card.x + CARD_H > TABLE_R) {
    card.state = 'lost'
    return
  }
  const a = ((card.rot % TAU) + TAU) % TAU
  card.faceUp = Math.abs(a - Math.PI) <= s.tol
  card.state = card.faceUp ? 'won' : 'down'
  if (card.faceUp) s.score += SCORE_PER_CARD
}

/** 原地洗牌（Fisher-Yates）。 */
function shuffle<T>(list: T[], rng: Rng): T[] {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = list[i]!
    list[i] = list[j]!
    list[j] = tmp
  }
  return list
}

/** 所有牌落定后：重整牌堆，或推进回合 / 结束。 */
function settle(s: PogsState, rng: Rng): void {
  // 收牌时顺序会被打乱：同一张牌下次不一定还在底层。
  const remaining = shuffle(
    s.cards.filter((c) => c.state === 'stack' || c.state === 'down'), rng)
  const won = s.cards.filter((c) => c.state === 'won').length
  if (remaining.length === 0) {
    s.rounds.push({ won, total: s.cards.length })
    if (s.round >= ROUNDS.length) {
      s.over = true
      s.win = true
      s.phase = 'aim'
      return
    }
    s.round += 1
    startRound(s, rng)
    return
  }
  if (s.slamsLeft <= 0) {
    s.rounds.push({ won, total: s.cards.length })
    s.over = true
    s.win = false
    s.phase = 'aim'
    return
  }
  // 把背面牌收拢成一小叠（仍记为 down），下一次砸击再翻。
  const cx = remaining.reduce((sum, c) => sum + c.x, 0) / remaining.length
  remaining.forEach((c, k) => {
    c.stackIdx = k
    c.faceUp = false
    c.x = cx + (k - (remaining.length - 1) / 2) * 3
    c.y = TABLE_Y - CARD_H / 2 - k * CARD_H
    c.rot = 0
  })
  s.phase = 'aim'
  s.chargeT = 0
  s.slammer.power = 0
  s.slammer.y = TABLE_Y - SLAM_HOVER
}

/**
 * 推进一帧：蓄力摆动、砸牌器下落、牌的飞行/翻转/落地与结算。
 * @param s - 状态
 * @param dt - 步长（秒）
 * @param rng - 注入的伪随机数生成器
 */
export function step(s: PogsState, dt: number, rng: Rng): void {
  if (s.over) return
  s.t += dt
  const phase = readPhase(s)
  if (phase === 'charge') {
    s.chargeT += dt
    s.slammer.power = chargePower(s.chargeT)
    return
  }
  if (phase === 'drop') {
    s.slammer.y += SLAM_DROP_V * dt
    if (s.slammer.y >= TABLE_Y - SLAM_R) {
      s.slammer.y = TABLE_Y - SLAM_R
      impact(s, rng)
      s.phase = 'scatter'
    }
    return
  }
  if (phase !== 'scatter') return
  let flying = false
  for (const c of s.cards) {
    if (c.state !== 'air') continue
    c.vy += GRAVITY * dt
    c.vx += s.wind * dt
    c.x += c.vx * dt
    c.y += c.vy * dt
    c.rot += c.vrot * dt
    if (c.vy > 0 && c.y >= TABLE_Y - CARD_H / 2) land(s, c)
    else flying = true
  }
  if (!flying) settle(s, rng)
}
