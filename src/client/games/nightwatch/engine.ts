/**
 * 夜巡手电（Nightwatch）纯逻辑：9×7 黑暗货场网格，保安（玩家）逐格移动并持有
 * 朝向前方约 4 格的手电光锥；小偷从边缘出生、摸向箱子、扛起后逃回边缘。
 * 小偷在黑暗中移动，任一部分进入光锥即定住；定住时保安走上其格子或在
 * 相邻格按抓捕将其逮捕。带箱子逃走扣 1 命，丢 3 箱失败；抓光全部小偷过关，
 * 共 5 关（小偷更多更快、耗电更猛、墙更多）。手电开着耗电、关着充电，耗尽
 * 自动熄灭并需充到 BATTERY_MIN_ON 才能再开。全部随机来自注入的 mulberry32，
 * 无 DOM；同 seed + 同操作序列结果完全一致。
 */

/** 网格列数。 */
export const COLS = 9
/** 网格行数。 */
export const ROWS = 7
/** 手电光锥长度（格）；光锥为 90° 张角，横向偏移不超过前向距离。 */
export const CONE_RANGE = 4
/** 总关卡数。 */
export const FINAL_LEVEL = 5
/** 初始生命（即可被偷走的箱子数上限）。 */
export const START_LIVES = 3
/** 电池容量。 */
export const BATTERY_MAX = 100
/** 关灯时每秒回电量。 */
export const BATTERY_RECHARGE = 34
/** 耗尽熄灭后再次开灯所需最低电量。 */
export const BATTERY_MIN_ON = 20
/** 电量低于该值视为耗尽（显示为 0%，灯丝无法维持亮度）。 */
export const BATTERY_EMPTY = 1
/** 逮捕一名小偷的得分。 */
export const ARREST_SCORE = 100
/** 过关基础得分（另加 剩余生命 × 50）。 */
export const CLEAR_SCORE = 150
/** 过关停留秒数，随后自动进入下一关。 */
export const CLEAR_S = 1.3
/** 固定模拟步长（秒）。 */
export const STEP_S = 1 / 60
/** 保安出生列。 */
export const GUARD_X = 4
/** 保安出生行。 */
export const GUARD_Y = 3
/** 箱子离场地边缘至少这么多格（箱子堆放在货场中央，小偷来回路程更长）。 */
export const LOOT_MARGIN = 2
/** 扛箱时小偷速度倍率。 */
export const CARRY_SLOW = 0.7

/** 四向朝向。 */
export type Dir = 'up' | 'right' | 'down' | 'left'
/** 阶段：进行中 / 过关停留 / 全胜 / 失败。 */
export type Phase = 'playing' | 'clear' | 'win' | 'lose'
/** 格子坐标。 */
export interface Cell { x: number, y: number }
/** 保安：格子位置、朝向、手电开关、电量。 */
export interface Guard { x: number, y: number, dir: Dir, light: boolean, battery: number }
/** 小偷：当前格、到下一格的进度（0-1）、是否扛箱、是否被定住、寻箱或逃跑、剩余路径。 */
export interface Thief {
  id: number
  x: number
  y: number
  prog: number
  carrying: boolean
  frozen: boolean
  mode: 'seek' | 'flee'
  path: Cell[]
}
/** 箱子所在格。 */
export interface Loot { x: number, y: number }
/** 单关参数：小偷数、速度（格/秒）、耗电（每秒）、墙数、箱子数。 */
export interface LevelConfig { thieves: number, speed: number, drain: number, walls: number, loots: number }
/** 整局状态；walls 以 cellKey 编码。 */
export interface NightwatchState {
  rng: () => number
  guard: Guard
  thieves: Thief[]
  loots: Loot[]
  walls: Set<number>
  level: number
  lives: number
  stolen: number
  arrested: number
  score: number
  phase: Phase
  phaseTimer: number
  /** 电量耗尽后锁定，充到 BATTERY_MIN_ON 才解锁。 */
  locked: boolean
}

/** 5 关递进表。 */
export const LEVELS: ReadonlyArray<LevelConfig> = [
  { thieves: 3, speed: 0.8, drain: 10, walls: 2, loots: 4 },
  { thieves: 3, speed: 0.92, drain: 12, walls: 3, loots: 4 },
  { thieves: 4, speed: 1.04, drain: 15, walls: 4, loots: 5 },
  { thieves: 4, speed: 1.16, drain: 18, walls: 5, loots: 5 },
  { thieves: 5, speed: 1.28, drain: 21, walls: 6, loots: 5 },
]

/** 四向单位向量。 */
export const DIR_VEC: Readonly<Record<Dir, Cell>> = {
  up: { x: 0, y: -1 }, right: { x: 1, y: 0 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 },
}
/** 顺时针顺序。 */
const DIR_ORDER: ReadonlyArray<Dir> = ['up', 'right', 'down', 'left']

/** mulberry32：小型确定性 32 位 PRNG。
 * @param seed 种子（任意整数，内部取无符号 32 位）
 * @returns 返回 [0,1) 均匀随机数的函数
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 格子编码。
 * @param x 列
 * @param y 行
 * @returns 唯一整数键
 */
export function cellKey(x: number, y: number): number {
  return y * COLS + x
}
/** 是否在网格内。
 * @param x 列
 * @param y 行
 * @returns 在内返回 true
 */
export function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < COLS && y < ROWS
}
/** 是否为边缘格。
 * @param x 列
 * @param y 行
 * @returns 边缘返回 true
 */
export function isEdge(x: number, y: number): boolean {
  return x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1
}
/** 读取阶段（避免同函数内原地修改后的类型窄化误判）。
 * @param s 状态
 * @returns 当前阶段
 */
export function readPhase(s: NightwatchState): Phase {
  return s.phase
}
/** 手电当前是否发光。
 * @param s 状态
 * @returns 开灯且电量大于 0 返回 true
 */
export function lightOn(s: NightwatchState): boolean {
  return s.guard.light && s.guard.battery > 0
}
/** 某格是否处于光锥内（含墙壁遮挡）。
 * @param s 状态
 * @param x 列
 * @param y 行
 * @returns 被照到返回 true
 */
export function inCone(s: NightwatchState, x: number, y: number): boolean {
  if (!lightOn(s)) return false
  const g = s.guard
  const f = DIR_VEC[g.dir]
  const px = -f.y
  const py = f.x
  const dx = x - g.x
  const dy = y - g.y
  const d = dx * f.x + dy * f.y
  const l = dx * px + dy * py
  if (d < 1 || d > CONE_RANGE) return false
  if (Math.abs(l) > d) return false
  for (let step = 1; step < d; step += 1) {
    const side = Math.round((l * step) / d)
    if (s.walls.has(cellKey(g.x + f.x * step + px * side, g.y + f.y * step + py * side))) return false
  }
  return true
}
/** 从 from 到 to 的最短路径（不含起点）；不可达返回 null。
 * @param s 状态
 * @param from 起点
 * @param to 终点
 * @returns 路径格子序列或 null
 */
export function findPath(s: NightwatchState, from: Cell, to: Cell): Cell[] | null {
  return bfs(s, from, (c) => c.x === to.x && c.y === to.y)
}
/** BFS 到最近边缘格的路径（不含起点）。
 * @param s 状态
 * @param from 起点
 * @returns 路径格子序列或 null
 */
export function findPathToEdge(s: NightwatchState, from: Cell): Cell[] | null {
  return bfs(s, from, (c) => isEdge(c.x, c.y))
}

function bfs(s: NightwatchState, from: Cell, goal: (c: Cell) => boolean): Cell[] | null {
  if (goal(from)) return []
  const prev = new Map<number, number>()
  const queue: Cell[] = [from]
  prev.set(cellKey(from.x, from.y), -1)
  let head = 0
  while (head < queue.length) {
    const cur = queue[head]!
    head += 1
    for (const d of DIR_ORDER) {
      const v = DIR_VEC[d]
      const nx = cur.x + v.x
      const ny = cur.y + v.y
      if (!inBounds(nx, ny) || s.walls.has(cellKey(nx, ny))) continue
      const key = cellKey(nx, ny)
      if (prev.has(key)) continue
      prev.set(key, cellKey(cur.x, cur.y))
      const cell = { x: nx, y: ny }
      if (goal(cell)) {
        const path: Cell[] = [cell]
        let k = cellKey(cur.x, cur.y)
        while (k !== cellKey(from.x, from.y)) {
          path.push({ x: k % COLS, y: Math.floor(k / COLS) })
          k = prev.get(k) ?? -1
        }
        return path.reverse()
      }
      queue.push(cell)
    }
  }
  return null
}

function connected(walls: Set<number>): boolean {
  const seen = new Set<number>([cellKey(GUARD_X, GUARD_Y)])
  const queue: Cell[] = [{ x: GUARD_X, y: GUARD_Y }]
  let head = 0
  while (head < queue.length) {
    const cur = queue[head]!
    head += 1
    for (const d of DIR_ORDER) {
      const v = DIR_VEC[d]
      const nx = cur.x + v.x
      const ny = cur.y + v.y
      if (!inBounds(nx, ny) || walls.has(cellKey(nx, ny))) continue
      const key = cellKey(nx, ny)
      if (seen.has(key)) continue
      seen.add(key)
      queue.push({ x: nx, y: ny })
    }
  }
  return seen.size === COLS * ROWS - walls.size
}

function placeWalls(rng: () => number, count: number): Set<number> {
  const walls = new Set<number>()
  let attempts = 0
  while (walls.size < count && attempts < 200) {
    attempts += 1
    const x = 1 + Math.floor(rng() * (COLS - 2))
    const y = 1 + Math.floor(rng() * (ROWS - 2))
    if (Math.abs(x - GUARD_X) + Math.abs(y - GUARD_Y) <= 1) continue
    walls.add(cellKey(x, y))
  }
  return walls
}

function placeLoots(rng: () => number, count: number, walls: Set<number>): Loot[] {
  const loots: Loot[] = []
  let attempts = 0
  while (loots.length < count && attempts < 300) {
    attempts += 1
    const x = LOOT_MARGIN + Math.floor(rng() * (COLS - 2 * LOOT_MARGIN))
    const y = LOOT_MARGIN + Math.floor(rng() * (ROWS - 2 * LOOT_MARGIN))
    if (walls.has(cellKey(x, y))) continue
    if (Math.abs(x - GUARD_X) + Math.abs(y - GUARD_Y) < 2) continue
    if (loots.some((l) => l.x === x && l.y === y)) continue
    loots.push({ x, y })
  }
  return loots
}

function placeThieves(rng: () => number, count: number): Cell[] {
  const spots: Cell[] = []
  let attempts = 0
  while (spots.length < count && attempts < 300) {
    attempts += 1
    const edge = Math.floor(rng() * 4)
    const x = edge === 0 ? Math.floor(rng() * COLS) : edge === 1 ? COLS - 1 : edge === 2 ? Math.floor(rng() * COLS) : 0
    const y = edge === 0 ? 0 : edge === 1 ? Math.floor(rng() * ROWS) : edge === 2 ? ROWS - 1 : Math.floor(rng() * ROWS)
    if (spots.some((c) => c.x === x && c.y === y)) continue
    spots.push({ x, y })
  }
  return spots
}

/** 创建某一关的初始状态。
 * @param rng 注入的随机源
 * @param level 关卡（1-5，超出按 5 计）
 * @param lives 剩余生命，默认 START_LIVES
 * @param score 携带得分，默认 0
 * @returns 新状态
 */
export function createState(rng: () => number, level = 1, lives = START_LIVES, score = 0): NightwatchState {
  const lv = Math.min(Math.max(1, level), FINAL_LEVEL)
  const cfg = LEVELS[lv - 1]!
  let walls = placeWalls(rng, cfg.walls)
  let tries = 0
  while (!connected(walls) && tries < 60) {
    tries += 1
    walls = placeWalls(rng, cfg.walls)
  }
  if (!connected(walls)) walls = new Set<number>()
  const loots = placeLoots(rng, cfg.loots, walls)
  const spots = placeThieves(rng, cfg.thieves)
  return {
    rng,
    guard: { x: GUARD_X, y: GUARD_Y, dir: 'right', light: true, battery: BATTERY_MAX },
    thieves: spots.map((c, i) => ({ id: i + 1, x: c.x, y: c.y, prog: 0, carrying: false, frozen: false, mode: 'seek', path: [] })),
    loots,
    walls,
    level: lv,
    lives,
    stolen: 0,
    arrested: 0,
    score,
    phase: 'playing',
    phaseTimer: 0,
    locked: false,
  }
}

function thiefAt(s: NightwatchState, x: number, y: number): Thief | null {
  for (const t of s.thieves) if (t.x === x && t.y === y) return t
  return null
}

function pickupLoot(s: NightwatchState, t: Thief): boolean {
  const i = s.loots.findIndex((l) => l.x === t.x && l.y === t.y)
  if (i < 0) return false
  s.loots.splice(i, 1)
  t.carrying = true
  return true
}

function assignPath(s: NightwatchState, t: Thief): void {
  t.path = []
  t.prog = 0
  const from = { x: t.x, y: t.y }
  if (t.mode === 'seek') {
    const path = bfs(s, from, (c) => s.loots.some((l) => l.x === c.x && l.y === c.y))
    if (path !== null && path.length > 0) {
      t.path = path
      return
    }
    t.mode = 'flee'
  }
  const flee = findPathToEdge(s, from)
  t.path = flee ?? []
}

function checkClear(s: NightwatchState): void {
  if (s.thieves.length === 0 && readPhase(s) === 'playing') {
    s.score += CLEAR_SCORE + s.lives * 50
    s.phase = 'clear'
    s.phaseTimer = CLEAR_S
  }
}

function arrestThief(s: NightwatchState, t: Thief): void {
  const i = s.thieves.indexOf(t)
  if (i >= 0) s.thieves.splice(i, 1)
  if (t.carrying) s.loots.push({ x: t.x, y: t.y })
  s.arrested += 1
  s.score += ARREST_SCORE
  checkClear(s)
}

/** 保安向 dir 走一格（不改变朝向）；目标格有定住的小偷则顺手逮捕。
 * @param s 状态
 * @param dir 移动方向
 * @returns moved 是否移动，arrested 是否逮捕
 */
export function moveGuard(s: NightwatchState, dir: Dir): { moved: boolean, arrested: boolean } {
  if (readPhase(s) !== 'playing') return { moved: false, arrested: false }
  const v = DIR_VEC[dir]
  const nx = s.guard.x + v.x
  const ny = s.guard.y + v.y
  if (!inBounds(nx, ny) || s.walls.has(cellKey(nx, ny))) return { moved: false, arrested: false }
  s.guard.x = nx
  s.guard.y = ny
  const t = thiefAt(s, nx, ny)
  if (t !== null && t.frozen) {
    arrestThief(s, t)
    return { moved: true, arrested: true }
  }
  return { moved: true, arrested: false }
}

/** 让保安面向 dir。
 * @param s 状态
 * @param dir 目标朝向
 */
export function rotateGuard(s: NightwatchState, dir: Dir): void {
  s.guard.dir = dir
}

/** 顺时针或逆时针转 90°。
 * @param s 状态
 * @param way 'cw' 或 'ccw'
 */
export function rotateGuardBy(s: NightwatchState, way: 'cw' | 'ccw'): void {
  const i = DIR_ORDER.indexOf(s.guard.dir)
  s.guard.dir = DIR_ORDER[(i + (way === 'cw' ? 1 : DIR_ORDER.length - 1)) % DIR_ORDER.length]!
}

/** 开 / 关手电；关灯后只有在未锁定（或电量 ≥ BATTERY_MIN_ON）时才能再开。
 * @param s 状态
 * @returns 开灯成功返回 true
 */
export function toggleLight(s: NightwatchState): boolean {
  if (s.guard.light) {
    s.guard.light = false
    return true
  }
  if (s.locked && s.guard.battery < BATTERY_MIN_ON) return false
  if (s.guard.battery < BATTERY_EMPTY) return false
  s.guard.light = true
  return true
}

/** 逮捕相邻（含同格）且被定住的小偷。
 * @param s 状态
 * @returns 逮捕成功返回 true
 */
export function arrest(s: NightwatchState): boolean {
  if (readPhase(s) !== 'playing') return false
  let best: Thief | null = null
  let bestD = Infinity
  for (const t of s.thieves) {
    if (!t.frozen) continue
    const d = Math.abs(t.x - s.guard.x) + Math.abs(t.y - s.guard.y)
    if (d <= 1 && d < bestD) {
      best = t
      bestD = d
    }
  }
  if (best === null) return false
  arrestThief(s, best)
  return true
}

function advanceLevel(s: NightwatchState): void {
  if (s.level >= FINAL_LEVEL) {
    s.phase = 'win'
    return
  }
  const next = createState(s.rng, s.level + 1, s.lives, s.score)
  Object.assign(s, next)
}

/** 推进模拟：电量充放、小偷定住判定与移动、拾箱 / 逃脱、过关停留计时。
 * @param s 状态
 * @param dt 步长（秒）
 */
export function step(s: NightwatchState, dt: number): void {
  const phase = readPhase(s)
  if (phase === 'clear') {
    s.phaseTimer -= dt
    if (s.phaseTimer <= 0) advanceLevel(s)
    return
  }
  if (phase !== 'playing') return
  const cfg = LEVELS[s.level - 1]!
  const g = s.guard
  if (g.light) {
    g.battery -= cfg.drain * dt
    if (g.battery < BATTERY_EMPTY) {
      g.battery = 0
      g.light = false
      s.locked = true
    }
  } else {
    g.battery = Math.min(BATTERY_MAX, g.battery + BATTERY_RECHARGE * dt)
    if (s.locked && g.battery >= BATTERY_MIN_ON) s.locked = false
  }
  const lit = lightOn(s)
  for (const t of s.thieves) {
    const next = t.path[0]
    t.frozen = lit && (inCone(s, t.x, t.y) || (t.prog > 0 && next !== undefined && inCone(s, next.x, next.y)))
  }
  const escaped: Thief[] = []
  for (const t of s.thieves) {
    if (t.frozen) continue
    if (t.path.length === 0) {
      if (t.mode === 'flee' && isEdge(t.x, t.y)) {
        escaped.push(t)
        continue
      }
      assignPath(s, t)
      if (t.path.length === 0) continue
    }
    let budget = cfg.speed * (t.carrying ? CARRY_SLOW : 1) * dt
    while (budget > 0 && t.path.length > 0) {
      const need = 1 - t.prog
      if (budget < need) {
        t.prog += budget
        budget = 0
        break
      }
      budget -= need
      t.prog = 0
      const next = t.path.shift()!
      t.x = next.x
      t.y = next.y
      if (t.mode === 'seek' && pickupLoot(s, t)) {
        t.mode = 'flee'
        t.path = []
        budget = 0
        break
      }
      if (t.mode === 'flee' && isEdge(t.x, t.y)) {
        escaped.push(t)
        budget = 0
        break
      }
    }
  }
  for (const t of escaped) {
    const i = s.thieves.indexOf(t)
    if (i >= 0) s.thieves.splice(i, 1)
    if (t.carrying) {
      s.lives -= 1
      s.stolen += 1
    }
  }
  if (s.lives <= 0) {
    s.phase = 'lose'
    return
  }
  checkClear(s)
}
