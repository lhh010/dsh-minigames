/**
 * 夜巡手电纯逻辑测试：小偷黑暗中移动 / 光锥内定住、电量充放与锁定、
 * 抓捕条件、逃脱扣命、过关推进与失败，以及一个模拟真人（反应延迟 3-5 帧、
 * 每个输入 2-8 帧抖动、偶尔转反方向）的机器人必须在 3 个 seed 上以至少
 * 1 条命通关全部 5 关。
 */
import { describe, expect, it } from 'vitest'
import {
  ARREST_SCORE, BATTERY_MAX, BATTERY_MIN_ON, COLS, CONE_RANGE, FINAL_LEVEL, LEVELS, ROWS, STEP_S,
  arrest, cellKey, createState, findPath, inCone, isEdge, lightOn, moveGuard, mulberry32,
  readPhase, rotateGuard, rotateGuardBy, step, toggleLight,
  type Dir, type NightwatchState, type Thief,
} from '../src/client/games/nightwatch/engine.ts'

/** 造一个空场状态，便于手工摆位。 */
function blank(seed = 1): NightwatchState {
  const s = createState(mulberry32(seed))
  s.walls = new Set<number>()
  s.thieves = []
  s.loots = []
  return s
}

/** 加一个远处慢慢走的小偷，避免空场立即过关。 */
function withDummy(s: NightwatchState): void {
  thiefAt(s, 0, 0)
  s.loots.push({ x: COLS - 2, y: ROWS - 2 })
}

function thiefAt(s: NightwatchState, x: number, y: number, carrying = false): Thief {
  const t: Thief = { id: 99, x, y, prog: 0, carrying, frozen: false, mode: 'seek', path: [] }
  s.thieves.push(t)
  return t
}

describe('nightwatch 逻辑', () => {
  it('同 seed 同盘面，墙不堵路，箱子在内部，小偷在边缘', () => {
    const a = createState(mulberry32(7))
    const b = createState(mulberry32(7))
    expect([...a.walls]).toEqual([...b.walls])
    expect(a.loots).toEqual(b.loots)
    expect(a.thieves.map((t) => [t.x, t.y])).toEqual(b.thieves.map((t) => [t.x, t.y]))
    expect(a.walls.size).toBe(2)
    expect(a.loots.length).toBe(4)
    expect(a.thieves.length).toBe(3)
    for (const t of a.thieves) expect(isEdge(t.x, t.y)).toBe(true)
    for (const l of a.loots) {
      expect(isEdge(l.x, l.y)).toBe(false)
      expect(findPath(a, { x: 0, y: 0 }, l)).not.toBeNull()
    }
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (!a.walls.has(cellKey(x, y))) expect(findPath(a, a.guard, { x, y })).not.toBeNull()
      }
    }
  })

  it('黑暗中小偷向箱子移动', () => {
    const s = blank()
    s.guard.light = false
    const t = thiefAt(s, 0, 3)
    s.loots.push({ x: 4, y: 3 })
    for (let i = 0; i < 120; i += 1) step(s, STEP_S)
    expect(t.x + t.prog).toBeGreaterThan(1.5)
    expect(t.frozen).toBe(false)
    expect(s.thieves.length).toBe(1)
  })

  it('光锥内的小偷定住不动，离开光锥后恢复移动', () => {
    const s = blank()
    s.guard.x = 1
    s.guard.y = 3
    s.guard.dir = 'right'
    const t = thiefAt(s, 3, 3)
    s.loots.push({ x: 7, y: 3 })
    for (let i = 0; i < 60; i += 1) step(s, STEP_S)
    expect(t.frozen).toBe(true)
    expect(t.x).toBe(3)
    expect(t.prog).toBe(0)
    rotateGuard(s, 'up')
    for (let i = 0; i < 60; i += 1) step(s, STEP_S)
    expect(t.frozen).toBe(false)
    expect(t.x + t.prog).toBeGreaterThan(3)
  })

  it('开灯耗电、关灯充电；耗尽自动熄灭且需充到阈值才能再开', () => {
    const s = blank()
    withDummy(s)
    for (let i = 0; i < 60; i += 1) step(s, STEP_S)
    expect(s.guard.battery).toBeLessThan(BATTERY_MAX)
    expect(s.guard.battery).toBeCloseTo(BATTERY_MAX - LEVELS[0]!.drain, 0)
    expect(toggleLight(s)).toBe(true)
    expect(s.guard.light).toBe(false)
    for (let i = 0; i < 60; i += 1) step(s, STEP_S)
    expect(s.guard.battery).toBeGreaterThan(BATTERY_MAX - LEVELS[0]!.drain)
    s.guard.battery = 0.5
    s.guard.light = true
    step(s, STEP_S)
    expect(s.guard.light).toBe(false)
    expect(s.locked).toBe(true)
    expect(toggleLight(s)).toBe(false)
    for (let i = 0; i < 20; i += 1) step(s, STEP_S)
    expect(s.guard.battery).toBeLessThan(BATTERY_MIN_ON)
    expect(toggleLight(s)).toBe(false)
    for (let i = 0; i < 40; i += 1) step(s, STEP_S)
    expect(s.locked).toBe(false)
    expect(toggleLight(s)).toBe(true)
  })

  it('只有相邻且定住的小偷才能抓捕', () => {
    const s = blank()
    s.guard.x = 2
    s.guard.y = 2
    s.guard.dir = 'right'
    const far = thiefAt(s, 6, 2)
    for (let i = 0; i < 10; i += 1) step(s, STEP_S)
    expect(far.frozen).toBe(true)
    expect(inCone(s, far.x, far.y)).toBe(true)
    expect(arrest(s)).toBe(false)
    const dark = thiefAt(s, 2, 1)
    step(s, STEP_S)
    expect(dark.frozen).toBe(false)
    expect(arrest(s)).toBe(false)
    const near = thiefAt(s, 3, 2)
    step(s, STEP_S)
    expect(near.frozen).toBe(true)
    const before = s.score
    expect(arrest(s)).toBe(true)
    expect(s.score).toBe(before + ARREST_SCORE)
    expect(s.thieves.includes(near)).toBe(false)
  })

  it('走上定住小偷的格子直接逮捕；撞墙不移动', () => {
    const s = blank()
    s.guard.x = 2
    s.guard.y = 2
    s.guard.dir = 'right'
    const t = thiefAt(s, 3, 2)
    step(s, STEP_S)
    expect(moveGuard(s, 'right')).toEqual({ moved: true, arrested: true })
    expect(s.thieves.length).toBe(0)
    s.walls.add(cellKey(2, 1))
    expect(moveGuard(s, 'up')).toEqual({ moved: false, arrested: false })
    expect([s.guard.x, s.guard.y]).toEqual([3, 2])
  })

  it('扛箱逃到边缘扣一条命，箱子消失', () => {
    const s = blank()
    s.guard.light = false
    const t = thiefAt(s, 0, 3)
    s.loots.push({ x: 1, y: 3 })
    for (let i = 0; i < 600 && s.thieves.includes(t); i += 1) step(s, STEP_S)
    expect(s.thieves.includes(t)).toBe(false)
    expect(s.lives).toBe(2)
    expect(s.stolen).toBe(1)
    expect(s.loots.length).toBe(0)
    expect(readPhase(s)).toBe('clear')
  })

  it('没扛箱子的小偷逃走不扣命', () => {
    const s = blank()
    s.guard.light = false
    const t = thiefAt(s, 0, 3)
    for (let i = 0; i < 600 && s.thieves.includes(t); i += 1) step(s, STEP_S)
    expect(s.thieves.length).toBe(0)
    expect(s.lives).toBe(3)
    expect(s.stolen).toBe(0)
  })

  it('抓光全部小偷进入过关停留，随后进入下一关', () => {
    const s = blank()
    s.guard.x = 2
    s.guard.y = 2
    s.guard.dir = 'right'
    thiefAt(s, 3, 2)
    step(s, STEP_S)
    expect(arrest(s)).toBe(true)
    expect(readPhase(s)).toBe('clear')
    expect(s.score).toBe(ARREST_SCORE + 150 + 3 * 50)
    for (let i = 0; i < 90; i += 1) step(s, STEP_S)
    expect(readPhase(s)).toBe('playing')
    expect(s.level).toBe(2)
    expect(s.thieves.length).toBe(3)
    expect(s.lives).toBe(3)
  })

  it('连丢 3 箱即失败，之后不再推进', () => {
    const s = blank()
    s.guard.light = false
    s.guard.x = 4
    s.guard.y = 0
    s.loots.push({ x: 1, y: 0 }, { x: 7, y: 6 }, { x: 1, y: 6 })
    thiefAt(s, 0, 0)
    thiefAt(s, 8, 6)
    thiefAt(s, 0, 6)
    for (let i = 0; i < 300; i += 1) step(s, STEP_S)
    expect(s.stolen).toBe(3)
    expect(readPhase(s)).toBe('lose')
    expect(moveGuard(s, 'down')).toEqual({ moved: false, arrested: false })
    expect(arrest(s)).toBe(false)
  })

  it('Q/E 旋转 90°，方向键直接面向', () => {
    const s = blank()
    rotateGuardBy(s, 'cw')
    expect(s.guard.dir).toBe('down')
    rotateGuardBy(s, 'cw')
    expect(s.guard.dir).toBe('left')
    rotateGuardBy(s, 'ccw')
    expect(s.guard.dir).toBe('down')
    rotateGuardBy(s, 'ccw')
    expect(s.guard.dir).toBe('right')
    rotateGuard(s, 'right')
    expect(s.guard.dir).toBe('right')
    expect(lightOn(s)).toBe(true)
  })
})

/** 机器人观察到的快照（滞后若干帧）。 */
interface Snap {
  gx: number, gy: number, dir: Dir, light: boolean, battery: number
  thieves: Array<{ x: number, y: number, frozen: boolean, carrying: boolean }>
}
type Act = { kind: 'up' | 'right' | 'down' | 'left' | 'cw' | 'ccw' | 'arrest' | 'light', due: number }
interface Bot {
  rng: () => number
  hist: Snap[]
  queue: Act[]
  nextMove: number
  nextRotate: number
  /** 下一次允许拨动手电开关的帧（真人不会连拨开关）。 */
  nextLight: number
}

const DIRV: Record<Dir, [number, number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] }
/** 面向 dir 时顺时针 90° 的方向；l > 0 表示目标在这一侧。 */
const CW: Record<Dir, Dir> = { up: 'right', right: 'down', down: 'left', left: 'up' }
const CCW: Record<Dir, Dir> = { up: 'left', right: 'up', down: 'right', left: 'down' }

function createBot(seed: number): Bot {
  return { rng: mulberry32(seed), hist: [], queue: [], nextMove: 0, nextRotate: 0, nextLight: 0 }
}

function snap(s: NightwatchState): Snap {
  return {
    gx: s.guard.x, gy: s.guard.y, dir: s.guard.dir, light: s.guard.light, battery: s.guard.battery,
    thieves: s.thieves.map((t) => ({ x: t.x, y: t.y, frozen: t.frozen, carrying: t.carrying })),
  }
}

/** 输入抖动：每个动作延后 2-8 帧。 */
function jitter(bot: Bot, f: number): number {
  return f + 2 + Math.floor(bot.rng() * 7)
}

/** 目标格是否可走（在场内且不是墙）。 */
function walkable(s: NightwatchState, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < COLS && y < ROWS && !s.walls.has(cellKey(x, y))
}

/** 真人撞墙后会换一个能走的方向：按靠近目标的程度排序，同分随机。 */
function detour(bot: Bot, s: NightwatchState, tx: number, ty: number): Dir | null {
  const options: Array<{ dir: Dir, d: number, r: number }> = []
  for (const dir of ['up', 'right', 'down', 'left'] as Dir[]) {
    const nx = s.guard.x + DIRV[dir][0]
    const ny = s.guard.y + DIRV[dir][1]
    if (!walkable(s, nx, ny)) continue
    options.push({ dir, d: Math.abs(tx - nx) + Math.abs(ty - ny), r: bot.rng() })
  }
  options.sort((a, b) => a.d - b.d || a.r - b.r)
  return options[0]?.dir ?? null
}

function decide(bot: Bot, obs: Snap, s: NightwatchState, f: number): void {
  const g = obs
  if (f >= bot.nextLight && !g.light && g.battery >= 45) {
    bot.queue.push({ kind: 'light', due: jitter(bot, f) })
    bot.nextLight = f + 15
    return
  }
  if (f >= bot.nextLight && g.light && g.battery <= 12) {
    bot.queue.push({ kind: 'light', due: jitter(bot, f) })
    bot.nextLight = f + 15
    return
  }
  if (obs.thieves.length === 0) return
  let target = obs.thieves[0]!
  let bestV = Infinity
  for (const t of obs.thieves) {
    const v = Math.abs(t.x - g.gx) + Math.abs(t.y - g.gy) - (t.frozen ? 100 : 0) - (t.carrying ? 20 : 0)
    if (v < bestV) { bestV = v; target = t }
  }
  const dx = target.x - g.gx
  const dy = target.y - g.gy
  const dist = Math.abs(dx) + Math.abs(dy)
  const [fx, fy] = DIRV[g.dir]
  const perp: Dir = CW[g.dir]
  const antiPerp: Dir = CCW[g.dir]
  const alongX = fx !== 0
  // 光锥坐标系：d 沿朝向，l 横向偏移
  const d = dx * fx + dy * fy
  const l = dx * -fy + dy * fx
  if (target.frozen) {
    if (dist <= 1) { bot.queue.push({ kind: 'arrest', due: jitter(bot, f) }); return }
    if (f < bot.nextMove) return
    let dir: Dir
    if (l !== 0) dir = l > 0 ? perp : antiPerp
    else if (d > 0) dir = g.dir
    else return
    const nx = s.guard.x + DIRV[dir][0]
    const ny = s.guard.y + DIRV[dir][1]
    const fixed = walkable(s, nx, ny) ? dir : detour(bot, s, target.x, target.y)
    if (fixed === null) return
    bot.queue.push({ kind: fixed, due: jitter(bot, f) })
    bot.nextMove = f + 9 + Math.floor(bot.rng() * 5)
    return
  }
  const desired: Dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')
  if (g.dir !== desired) {
    if (f < bot.nextRotate) return
    const order: Dir[] = ['up', 'right', 'down', 'left']
    const diff = (order.indexOf(desired) - order.indexOf(g.dir) + 4) % 4
    let way: 'cw' | 'ccw' = diff <= 2 ? 'cw' : 'ccw'
    // 真人偶尔转反一次，下一拍再纠正
    if (bot.rng() < 0.2) way = way === 'cw' ? 'ccw' : 'cw'
    bot.queue.push({ kind: way, due: jitter(bot, f) })
    bot.nextRotate = f + 8 + Math.floor(bot.rng() * 5)
    return
  }
  if (inCone(s, target.x, target.y)) return
  if (f < bot.nextMove) return
  let dir: Dir
  if (Math.abs(l) * 2 > d && d > 0) dir = l > 0 ? perp : antiPerp
  else dir = g.dir
  if (alongX && dx === 0 && dy !== 0) return
  const nx = s.guard.x + DIRV[dir][0]
  const ny = s.guard.y + DIRV[dir][1]
  const fixed = walkable(s, nx, ny) ? dir : detour(bot, s, target.x, target.y)
  if (fixed === null) return
  bot.queue.push({ kind: fixed, due: jitter(bot, f) })
  bot.nextMove = f + 9 + Math.floor(bot.rng() * 5)
}

function botStep(bot: Bot, s: NightwatchState, f: number): void {
  const now = snap(s)
  bot.hist.push(now)
  if (bot.hist.length > 8) bot.hist.shift()
  const due = bot.queue.filter((a) => a.due <= f)
  bot.queue = bot.queue.filter((a) => a.due > f)
  for (const a of due) {
    if (a.kind === 'arrest') arrest(s)
    else if (a.kind === 'light') toggleLight(s)
    else if (a.kind === 'cw' || a.kind === 'ccw') rotateGuardBy(s, a.kind)
    else moveGuard(s, a.kind)
  }
  if (readPhase(s) !== 'playing' || bot.queue.length > 0) return
  if (bot.rng() < 0.08) return
  // 反应滞后 3-5 帧：基于旧观察决策
  const lag = 3 + Math.floor(bot.rng() * 3)
  const obs = bot.hist[bot.hist.length - 1 - lag] ?? now
  decide(bot, obs, s, f)
}

interface RunStats { seed: number, phase: string, lives: number, score: number, frames: number, levelFrames: number[] }

function runBot(seed: number): RunStats {
  const s = createState(mulberry32(seed))
  const bot = createBot(seed * 7 + 1)
  const levelFrames: number[] = []
  let levelStart = 0
  let f = 0
  for (; f < 60 * 60 * 8; f += 1) {
    botStep(bot, s, f)
    const before = s.level
    step(s, STEP_S)
    if (s.level !== before) {
      levelFrames.push(f - levelStart)
      levelStart = f
      // 新关卡盘面全换，旧观察作废
      bot.hist = []
      bot.queue = []
    }
    if (readPhase(s) === 'win' || readPhase(s) === 'lose') break
  }
  if (readPhase(s) === 'win') levelFrames.push(f - levelStart)
  return { seed, phase: readPhase(s), lives: s.lives, score: s.score, frames: f, levelFrames }
}

describe('夜巡手电 真人机器人可通关性', () => {
  it('3 个 seed 上以至少 1 条命通关全部 5 关', () => {
    const runs = [1, 42, 2024].map(runBot)
    for (const r of runs) {
      expect(r.phase).toBe('win')
      expect(r.lives).toBeGreaterThanOrEqual(1)
      expect(r.levelFrames.length).toBe(FINAL_LEVEL)
    }
  })
})
