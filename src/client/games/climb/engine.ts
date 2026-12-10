/**
 * Climb 纯逻辑引擎：程序化岩壁生成、双手交替抓点、体力消耗与登顶判定。
 * 不依赖 DOM / canvas；所有随机性来自注入的 mulberry32，保证测试可复现。
 */

/** 岩点类型：大把手（省力）、浅袋（微回复）、指点（高消耗）。 */
export type HoldType = 'jug' | 'pocket' | 'crimp'

/** 一个岩点：世界坐标（y 向上，起点约 70）加类型与是否顶点。 */
export interface Hold {
  id: number
  x: number
  y: number
  type: HoldType
  /** 是否为该面墙的登顶岩点。 */
  summit: boolean
}

/** 一面墙：高度与全部岩点（纯数据表）。 */
export interface Wall {
  id: number
  level: number
  height: number
  holds: Hold[]
}

/** 游戏阶段：攀爬 / 登顶坚持 / 胜利 / 坠落。 */
export type Phase = 'climb' | 'summit' | 'win' | 'fall'

/** 完整游戏状态；wallId 与 walls[level-1].id 一致。 */
export interface ClimbState {
  /** 三面墙（创建时一次性生成，换墙无需再注入随机源）。 */
  walls: Wall[]
  wallId: number
  level: number
  phase: Phase
  /** 双手当前所在岩点 id（下标 0/1 为左右手）。 */
  hands: [number, number]
  /** 体力 0..100，耗尽即坠落。 */
  stamina: number
  /** 登顶坚持已经过的毫秒数。 */
  summitMs: number
  over: boolean
  score: number
  /** 本面墙达到的最高 y。 */
  maxY: number
  /** 已完成墙壁折算的分值基数（保证分数单调不减）。 */
  baseY: number
  /** 相机高度（渲染用，纯函数推导）。 */
  camY: number
}

/** 逻辑画布尺寸（渲染与命中测试共用）。 */
export const VIEW_W = 480
export const VIEW_H = 600

/** 岩点横向分布范围。 */
export const WALL_X0 = 130
export const WALL_X1 = 410

/** 单手可达半径：换手目标与松手前岩点的距离上限。 */
export const REACH = 118

/** 体力上限。 */
export const STAMINA_MAX = 100

/** 登顶坚持时长（毫秒）。 */
export const SUMMIT_MS = 2000

/** 每只手挂在各类型岩点上的每秒体力消耗。 */
export const HAND_COST: Record<HoldType, number> = { jug: 2.2, pocket: 1.2, crimp: 7 }

/** 双手并到同一个大把手/浅袋上时（脚踩稳）的每秒恢复量。 */
export const REST_RATE = 6

/** 登顶坚持阶段的每秒消耗。 */
export const SUMMIT_DRAIN = 5

/** 每次换抓的动作体力成本(无论目标类型):无脑速点会在数秒内烧干体力坠落,*/
/** 换手节奏与好把手休息因此成为真实权衡。 */
export const SWAP_COST = 4

/** 每关参数：墙更高、岩点更稀。 */
interface LevelCfg {
  height: number
  stepMin: number
  stepMax: number
  bandHolds: number
}

/** 三关配置（只读导出，测试检查难度曲线）。 */
export const LEVELS: readonly LevelCfg[] = [
  { height: 900, stepMin: 44, stepMax: 60, bandHolds: 2 },
  { height: 1200, stepMin: 50, stepMax: 68, bandHolds: 2 },
  { height: 1500, stepMin: 56, stepMax: 74, bandHolds: 1 },
]

/** 生成一个新墙时为上一排保留的可达余量。 */
const REACH_MARGIN = 8

/**
 * mulberry32 伪随机数生成器（注入式，测试可复现）。
 * @param seed - 32 位种子。
 * @returns 返回 [0, 1) 随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 两个岩点的欧氏距离。
 * @param a - 岩点甲。
 * @param b - 岩点乙。
 * @returns 距离（世界单位）。
 */
export function holdDist(a: Hold, b: Hold): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * 取当前墙。
 * @param state - 游戏状态。
 * @returns 当前关卡对应的墙。
 */
export function currentWall(state: ClimbState): Wall {
  return state.walls[levelIndex(state)]!
}

/**
 * 按 id 查岩点。
 * @param wall - 所查的墙。
 * @param id - 岩点 id。
 * @returns 岩点或 undefined。
 */
export function holdById(wall: Wall, id: number): Hold | undefined {
  return wall.holds.find((h) => h.id === id)
}

/**
 * 某只手当前所在的岩点。
 * @param state - 游戏状态。
 * @param hand - 手下标 0/1。
 * @returns 该手所在岩点。
 */
export function handHold(state: ClimbState, hand: 0 | 1): Hold {
  const hold = holdById(currentWall(state), state.hands[hand])
  if (hold === undefined) throw new Error('climb: hand references a missing hold')
  return hold
}

function levelIndex(state: ClimbState): number {
  return Math.min(2, Math.max(0, state.level - 1))
}

/**
 * 生成一面墙：逐排推进，保证相邻两排的任意岩点对距离不超过 REACH-余量，
 * 且每 4 排内必有大把手（休息点），最后放置登顶岩点。
 * @param level - 关卡（1..3）。
 * @param rng - 注入的随机源。
 * @returns 生成的墙（纯数据）。
 */
export function createWall(level: number, rng: () => number): Wall {
  const cfg = LEVELS[Math.min(2, Math.max(0, level - 1))]!
  const holds: Hold[] = []
  let nextId = 0
  const mid = (WALL_X0 + WALL_X1) / 2
  holds.push({ id: nextId++, x: mid - 26, y: 70, type: 'jug', summit: false })
  holds.push({ id: nextId++, x: mid + 26, y: 70, type: 'jug', summit: false })
  let prevBand: Hold[] = [holds[0]!, holds[1]!]
  let y = 70
  let center = mid
  let bandsSinceJug = 0

  const pickType = (): HoldType => {
    const r = rng()
    if (r < 0.34) return 'jug'
    if (r < 0.6) return 'pocket'
    return 'crimp'
  }

  // 放置一个岩点并向上一排收拢，保证与上一排每个岩点距离都不超可达半径。
  const place = (x: number, type: HoldType, atY: number): Hold => {
    let fx = Math.min(WALL_X1 - 8, Math.max(WALL_X0 + 8, x))
    const maxDist = REACH - REACH_MARGIN
    for (const p of prevBand) {
      const dy = atY - p.y
      const budget = Math.sqrt(Math.max(0, maxDist * maxDist - dy * dy))
      fx = Math.min(p.x + budget, Math.max(p.x - budget, fx))
    }
    return { id: nextId++, x: fx, y: atY, type, summit: false }
  }

  while (y < cfg.height - 90) {
    const step = cfg.stepMin + rng() * (cfg.stepMax - cfg.stepMin)
    y += step
    if (y >= cfg.height - 90) break
    center = Math.min(WALL_X1 - 34, Math.max(WALL_X0 + 34, center + (rng() * 2 - 1) * 40))
    const band: Hold[] = []
    for (let i = 0; i < cfg.bandHolds; i += 1) {
      const offset = (rng() * 2 - 1) * 26
      const main = i === 0 && bandsSinceJug >= 3
      band.push(place(center + offset, main ? 'jug' : pickType(), y))
    }
    bandsSinceJug = band.some((h) => h.type === 'jug') ? 0 : bandsSinceJug + 1
    holds.push(...band)
    prevBand = band
  }

  // 收尾排 + 登顶岩点：收尾排与上一排、顶点与收尾排都在可达半径内。
  const gap = 46 + rng() * 20
  const finalY = cfg.height - gap
  const finalHold = place(center, bandsSinceJug >= 3 ? 'jug' : pickType(), finalY)
  holds.push(finalHold)
  const summitX = Math.min(WALL_X1 - 8, Math.max(WALL_X0 + 8, finalHold.x + (rng() * 2 - 1) * 30))
  holds.push({ id: nextId++, x: summitX, y: cfg.height, type: 'jug', summit: true })
  return { id: level, level, height: cfg.height, holds }
}

/**
 * 创建初始状态：生成三面墙，双手放在第一面墙的起始大把手上。
 * @param rng - 注入的随机源。
 * @returns 初始游戏状态。
 */
export function createState(rng: () => number): ClimbState {
  const walls = [createWall(1, rng), createWall(2, rng), createWall(3, rng)]
  const first = walls[0]!
  return {
    walls,
    wallId: first.id,
    level: 1,
    phase: 'climb',
    hands: [first.holds[0]!.id, first.holds[1]!.id],
    stamina: STAMINA_MAX,
    summitMs: 0,
    over: false,
    score: 70,
    maxY: 70,
    baseY: 0,
    camY: 0,
  }
}

/**
 * 判定一次换手是否可行：阶段为攀爬、目标存在、且与松手前岩点距离不超过可达半径。
 * @param state - 游戏状态。
 * @param hand - 移动的手下标 0/1。
 * @param targetId - 目标岩点 id。
 * @returns 是否合法。
 */
export function canGrab(state: ClimbState, hand: 0 | 1, targetId: number): boolean {
  if (state.over || state.phase !== 'climb') return false
  const wall = currentWall(state)
  const target = holdById(wall, targetId)
  if (target === undefined) return false
  return holdDist(handHold(state, hand), target) <= REACH
}

/**
 * 执行一次换手：合法则更新手位、最高点与分数；抓到登顶岩点进入登顶阶段。
 * @param state - 游戏状态。
 * @param hand - 移动的手下标 0/1。
 * @param targetId - 目标岩点 id。
 * @returns 是否成功。
 */
export function grab(state: ClimbState, hand: 0 | 1, targetId: number): boolean {
  if (!canGrab(state, hand, targetId)) return false
  state.hands[hand] = targetId
  // 换手动作本身耗费体力:防止疯狂点 1/2 无损速攀。
  state.stamina = Math.max(0, state.stamina - SWAP_COST)
  const target = holdById(currentWall(state), targetId)!
  if (target.summit) {
    state.phase = 'summit'
    state.summitMs = 0
  }
  state.maxY = Math.max(state.maxY, target.y)
  updateScore(state)
  syncCam(state)
  return true
}

/**
 * 推进一帧：结算体力（挂点消耗/并手休息/登顶消耗），推进登顶计时、换墙或判负。
 * @param state - 游戏状态。
 * @param dt - 帧时长（秒）。
 */
export function step(state: ClimbState, dt: number): void {
  if (state.over) return
  if (state.phase === 'climb') {
    const a = handHold(state, 0)
    const b = handHold(state, 1)
    if (a.id === b.id && (a.type === 'jug' || a.type === 'pocket')) {
      state.stamina = Math.min(STAMINA_MAX, state.stamina + REST_RATE * dt)
    } else {
      state.stamina -= (HAND_COST[a.type] + HAND_COST[b.type]) * dt
    }
  } else if (state.phase === 'summit') {
    state.stamina -= SUMMIT_DRAIN * dt
    state.summitMs += dt * 1000
    if (state.summitMs >= SUMMIT_MS) advance(state)
  }
  if (state.stamina <= 0) {
    state.stamina = 0
    state.phase = 'fall'
    state.over = true
    updateScore(state)
  }
  syncCam(state)
}

/** 换墙或通关：恢复体力、重置双手到下一面墙起点。 */
function advance(state: ClimbState): void {
  const wall = currentWall(state)
  if (state.level >= state.walls.length) {
    state.phase = 'win'
    state.over = true
    state.baseY += wall.height + 700
    updateScore(state)
    return
  }
  state.baseY += wall.height + 400
  state.level += 1
  const next = currentWall(state)
  state.wallId = next.id
  state.hands = [next.holds[0]!.id, next.holds[1]!.id]
  state.stamina = STAMINA_MAX
  state.phase = 'climb'
  state.summitMs = 0
  state.maxY = 70
  state.camY = 0
  updateScore(state)
}

function updateScore(state: ClimbState): void {
  state.score = state.baseY + Math.floor(state.maxY)
}

function syncCam(state: ClimbState): void {
  state.camY = Math.max(0, state.maxY - 300)
}

/** 机器人的一步建议。 */
export interface BotMove {
  hand: 0 | 1
  targetId: number
}

/**
 * 贪心机器人：体力不足且顶手在好点上时并手休息；否则低手抓上方可达、
 * 代价最低的岩点；无上方可达点时退而抓任意可达的上行/并手点。
 * @param state - 游戏状态。
 * @returns 建议的换手，或 null（登顶坚持/无可行动）。
 */
export function botMove(state: ClimbState): BotMove | null {
  if (state.over) return null
  if (state.phase === 'summit') return null
  const wall = currentWall(state)
  const h0 = handHold(state, 0)
  const h1 = handHold(state, 1)
  const topHand: 0 | 1 = h0.y >= h1.y ? 0 : 1
  const lowHand: 0 | 1 = topHand === 0 ? 1 : 0
  const top = topHand === 0 ? h0 : h1
  const low = topHand === 0 ? h1 : h0
  if (top.id === low.id) {
    // 已并手：好点上继续休息到 85 再出发，否则照常向上。
    if (state.stamina < 85 && (top.type === 'jug' || top.type === 'pocket')) return null
  } else if (state.stamina < 40 && (top.type === 'jug' || top.type === 'pocket')) {
    return { hand: lowHand, targetId: top.id }
  }
  let best: Hold | null = null
  let bestScore = Infinity
  for (const h of wall.holds) {
    if (h.id === low.id) continue
    if (holdDist(low, h) > REACH) continue
    if (h.y <= top.y + 1) continue
    const s = HAND_COST[h.type] * 25 + holdDist(low, h)
    if (s < bestScore) {
      bestScore = s
      best = h
    }
  }
  if (best !== null) return { hand: lowHand, targetId: best.id }
  // 上方无可达点：并到顶手点重新起步（距离必然在双手同排范围内）。
  if (top.id !== low.id) return { hand: lowHand, targetId: top.id }
  return null
}
