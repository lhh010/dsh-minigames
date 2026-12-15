import { describe, expect, it } from 'vitest'
import {
  FROG_INTERVAL, FROG_RADIUS, LANTERN_NEED, LANTERN_RADIUS, LEVELS, LIGHT_RANGE, POND, STILL_SPEED,
  createState, levelConfig, lightLantern, moveLure, mulberry32, readPhase, step,
  type Firefly, type FireflyState, type Lantern,
} from '../src/client/games/firefly/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 造一只萤火虫。 */
function fly(x: number, y: number, charge = 1): Firefly {
  return { x, y, vx: 0, vy: 0, heading: 0, charge, blink: 0 }
}

/** 造一盏未亮灯笼。 */
function lantern(x: number, y: number): Lantern {
  return { x, y, fuel: 0, lit: false, flash: 0 }
}

/** 把诱饵放到某处（清零速度历史与厌倦）。 */
function parkLure(s: FireflyState, x: number, y: number): void {
  s.lure = { x, y, px: x, py: y, speed: 0, habit: 0, stun: 0 }
}

/** 显式布置的空场：无青蛙、100 秒。 */
function bare(seed = 1): FireflyState {
  const s = createState(mulberry32(seed))
  s.frogs = []
  s.lanterns = []
  s.fireflies = []
  s.time = 100
  return s
}

/** 推进 n 帧。 */
function frames(s: FireflyState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 点到线段距离。 */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t))
}

/** 萤火虫朝目标方向的位移投影。 */
function towardX(f: Firefly, x0: number): number {
  return f.x - x0
}

/** 人类模拟机器人状态。 */
interface Bot {
  queue: Array<{ x: number, y: number }>
  target: Lantern | null
  phase: number
  hold: number
  nextHold: number
  press: number
  /** 在灯笼旁等待燃料的帧数。 */
  wait: number
  /** 外出引回的离群萤火虫。 */
  fetch: Firefly | null
  /** 引回已用帧数。 */
  fetchFrames: number
  /** 已决定的绕蛙路点（到达前不更改）。 */
  waypoint: { x: number, y: number } | null
  waypointFrames: number
  /** 绕蛙方向（+1 / -1），同一目标期间不变。 */
  side: number
  rng: () => number
}

/** 4 帧输入滞后。 */
const LAG = 4
/** 开局发呆帧数。 */
const START_DELAY = 30
/** 人手引领诱饵的移动速度上限（px/s）。 */
const LURE_SPEED = 110

/** 点到池塘四边的最小距离。 */
function edgeDistance(x: number, y: number): number {
  return Math.min(x - POND.x, POND.x + POND.w - x, y - POND.y, POND.y + POND.h - y)
}

/** 夹在池塘内。 */
function clamp(x: number, y: number): { x: number, y: number } {
  return {
    x: Math.min(POND.x + POND.w - 20, Math.max(POND.x + 20, x)),
    y: Math.min(POND.y + POND.h - 20, Math.max(POND.y + 20, y)),
  }
}

/** 人类模拟：目标点（灯笼或离群萤火虫）+ 小幅画圈抖动 + 绕蛙改道。 */
function botAim(s: FireflyState, bot: Bot, gx: number, gy: number): { x: number, y: number } {
  let tx = gx
  let ty = gy
  // 已定下的绕蛙路点：走到之前不再更改（人不会来回犹豫）。
  if (bot.waypoint !== null) {
    bot.waypointFrames += 1
    if (Math.hypot(s.lure.x - bot.waypoint.x, s.lure.y - bot.waypoint.y) < 30 || bot.waypointFrames > 240) {
      bot.waypoint = null
      bot.waypointFrames = 0
    } else {
      tx = bot.waypoint.x
      ty = bot.waypoint.y
    }
  }
  // 直线路径穿过青蛙舌程时，改走青蛙侧方 110px 的路点。
  for (const frog of bot.waypoint !== null ? [] : s.frogs) {
    const d = segDist(frog.x, frog.y, s.lure.x, s.lure.y, tx, ty)
    // 人会带着整个虫群（约 80px 宽）绕开青蛙。
    if (d > FROG_RADIUS + 50) continue
    const dx = tx - s.lure.x
    const dy = ty - s.lure.y
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len
    const a = clamp(frog.x + nx * 110, frog.y + ny * 110)
    const b = clamp(frog.x - nx * 110, frog.y - ny * 110)
    // 第一次随机挑一侧，之后沿同一侧绕行，不来回摇摆。
    const pick = bot.side === 0
      ? (bot.rng() < 0.5 ? a : b)
      : (bot.side > 0 ? a : b)
    if (bot.side === 0) bot.side = pick === a ? 1 : -1
    if (Math.hypot(s.lure.x - pick.x, s.lure.y - pick.y) > 60) {
      bot.waypoint = pick
      bot.waypointFrames = 0
      tx = pick.x
      ty = pick.y
    }
  }
  // 半径 10px 的画圈。
  bot.phase += (Math.PI * 2) / 60
  tx += Math.cos(bot.phase) * 10
  ty += Math.sin(bot.phase) * 10
  // ±6px 瞄准误差。
  tx += (bot.rng() - 0.5) * 12
  ty += (bot.rng() - 0.5) * 12
  return { x: tx, y: ty }
}

/** 灯笼吸收半径内的萤火虫电量总和。 */
function fuelNear(s: FireflyState, l: Lantern): number {
  let sum = 0
  for (const f of s.fireflies) {
    if (Math.hypot(f.x - l.x, f.y - l.y) <= LANTERN_RADIUS) sum += f.charge
  }
  return sum
}

/** 人类模拟推进一帧。 */
function botStep(s: FireflyState, bot: Bot): void {
  if (s.frame < START_DELAY) {
    step(s, FRAME)
    return
  }
  if (bot.target === null || bot.target.lit || !s.lanterns.includes(bot.target)) {
    let best = Infinity
    bot.target = null
    for (const l of s.lanterns) {
      if (l.lit) continue
      const d = Math.hypot(l.x - s.lure.x, l.y - s.lure.y)
      if (d < best) {
        best = d
        bot.target = l
      }
    }
    bot.press = 3 + Math.floor(bot.rng() * 6)
    bot.side = 0
    bot.waypoint = null
  }
  if (bot.hold > 0) {
    bot.hold -= 1
    bot.queue.push({ x: s.lure.x, y: s.lure.y })
  } else {
    bot.nextHold -= 1
    if (bot.nextHold <= 0) {
      bot.hold = 20
      bot.nextHold = 70 + Math.floor(bot.rng() * 40)
    }
    bot.queue.push(bot.fetch === null ? botAim(s, bot, bot.target!.x, bot.target!.y) : botAim(s, bot, bot.fetch.x, bot.fetch.y))
  }
  const cmd = bot.queue.length > LAG ? bot.queue[bot.queue.length - LAG - 1]! : bot.queue[0]!
  // 人手以有限速度移动鼠标：每帧最多前进 LURE_SPEED × FRAME。
  const lx = cmd.x - s.lure.x
  const ly = cmd.y - s.lure.y
  const ld = Math.hypot(lx, ly)
  const stepLen = Math.min(ld, LURE_SPEED * FRAME)
  moveLure(s, s.lure.x + (ld > 0 ? (lx / ld) * stepLen : 0), s.lure.y + (ld > 0 ? (ly / ld) * stepLen : 0))
  step(s, FRAME)
  const t = bot.target
  if (t === null || t.lit) {
    bot.wait = 0
    bot.fetch = null
    return
  }
  // 灯笼旁燃料不足且久等不来：去把最近的离群萤火虫引回来（人会这么做）。
  const need = Math.max(LANTERN_NEED - t.fuel, 0)
  if (bot.fetch !== null) {
    bot.fetchFrames += 1
    if (!s.fireflies.includes(bot.fetch) || bot.fetchFrames > 300 || Math.hypot(s.lure.x - bot.fetch.x, s.lure.y - bot.fetch.y) < 40) {
      bot.fetch = null
      bot.wait = 0
    }
    return
  }
  const atLantern = Math.hypot(s.lure.x - t.x, s.lure.y - t.y) <= LIGHT_RANGE - 8
  if (!atLantern) {
    bot.wait = 0
    bot.press = 3 + Math.floor(bot.rng() * 6)
    return
  }
  if (fuelNear(s, t) < need) {
    bot.wait += 1
    bot.press = 3 + Math.floor(bot.rng() * 6)
    if (bot.wait > 75) {
      let best = Infinity
      bot.fetch = null
      for (const f of s.fireflies) {
        const d = Math.hypot(f.x - t.x, f.y - t.y)
        if (d < best && d > LANTERN_RADIUS) {
          best = d
          bot.fetch = f
        }
      }
      bot.fetchFrames = 0
    }
    return
  }
  bot.wait = 0
  bot.press -= 1
  if (bot.press <= 0) {
    lightLantern(s)
    bot.press = 3 + Math.floor(bot.rng() * 6)
  }
}

/** 跑完整局，返回每关剩余时间。 */
function runBot(seed: number): { phase: string, levelTimes: number[], score: number, flies: number, lost: number, eaten: number } {
  const rng = mulberry32(seed ^ 0x5bd1e995)
  const s = createState(mulberry32(seed))
  const bot: Bot = { queue: [], target: null, phase: 0, hold: 0, nextHold: 50, press: 6, wait: 0, fetch: null, fetchFrames: 0, waypoint: null, waypointFrames: 0, side: 0, rng }
  const levelTimes: number[] = []
  let level = s.level
  for (let i = 0; i < 30000; i += 1) {
    const left = s.time
    botStep(s, bot)
    if (s.level !== level || s.phase !== 'playing') {
      levelTimes.push(Math.round(left * 10) / 10)
      level = s.level
    }
    if (s.phase !== 'playing') break
  }
  return { phase: readPhase(s), levelTimes, score: s.score, flies: s.fireflies.length, lost: s.lost, eaten: s.eaten }
}

describe('firefly 逻辑', () => {
  it('萤火虫朝诱饵转向靠近', () => {
    const s = bare(3)
    parkLure(s, 400, 250)
    s.fireflies = [fly(200, 250)]
    frames(s, 30)
    const f = s.fireflies[0]!
    expect(towardX(f, 200)).toBeGreaterThan(8)
    expect(Math.hypot(f.x - 400, f.y - 250)).toBeLessThan(200)
  })

  it('牵引随距离减弱', () => {
    const s = bare(5)
    parkLure(s, 600, 250)
    const near = fly(500, 250)
    const far = fly(200, 250)
    s.fireflies = [near, far]
    frames(s, 40)
    const nearDx = near.x - 500
    const farDx = far.x - 200
    expect(nearDx).toBeGreaterThan(farDx + 10)
  })

  it('诱饵静止时厌倦上升，移动时下降', () => {
    const s = bare()
    parkLure(s, 300, 200)
    frames(s, 120)
    expect(s.lure.habit).toBeGreaterThan(0.6)
    for (let i = 0; i < 90; i += 1) {
      moveLure(s, 300 + (i % 2 === 0 ? 4 : -4), 200)
      step(s, FRAME)
    }
    expect(s.lure.speed).toBeGreaterThan(STILL_SPEED)
    expect(s.lure.habit).toBe(0)
  })

  it('点灯只吸收半径内的萤火虫，燃料不足不点亮', () => {
    const s = bare()
    s.lanterns = [lantern(360, 250)]
    parkLure(s, 360, 262)
    s.fireflies = [fly(370, 250, 1), fly(400, 280, 0.5), fly(430, 250, 1), fly(290, 250, 1)]
    expect(lightLantern(s)).toBe(2)
    expect(s.fireflies.length).toBe(2)
    expect(s.lanterns[0]!.fuel).toBeCloseTo(1.5)
    expect(s.lanterns[0]!.lit).toBe(false)
    expect(s.score).toBe(150)
    // 再送两只到半径内：补足燃料即停，只多吸收一只（不浪费）。
    s.fireflies.push(fly(380, 250, 1), fly(390, 260, 1))
    expect(lightLantern(s)).toBe(1)
    // 点亮后全部灯笼亮起，立即进入第 2 关。
    expect(s.level).toBe(2)
  })

  it('诱饵离灯笼太远不能点灯，眩晕时也不能', () => {
    const s = bare()
    s.lanterns = [lantern(360, 250)]
    parkLure(s, 360, 250 + LIGHT_RANGE + 5)
    s.fireflies = [fly(360, 250)]
    expect(lightLantern(s)).toBe(0)
    parkLure(s, 360, 250)
    s.lure.stun = 0.5
    expect(lightLantern(s)).toBe(0)
    s.lure.stun = 0
    expect(lightLantern(s)).toBe(1)
  })

  it('青蛙吞吃舌程内的萤火虫并震晕诱饵', () => {
    const s = bare()
    parkLure(s, 210, 200)
    s.frogs = [{ x: 200, y: 200, cool: 0, snap: 0 }]
    s.fireflies = [fly(210, 200), fly(230, 200), fly(300, 200)]
    step(s, FRAME)
    expect(s.fireflies.length).toBe(1)
    expect(s.eaten).toBe(2)
    expect(s.lure.stun).toBeGreaterThan(0)
    expect(s.frogs[0]!.cool).toBe(FROG_INTERVAL)
    // 冷却中不伸舌。
    s.fireflies.push(fly(200, 200))
    step(s, FRAME)
    expect(s.fireflies.length).toBe(2)
  })

  it('飞出池塘的萤火虫丢失', () => {
    const s = bare()
    parkLure(s, 360, 250)
    const f = fly(POND.x + 2, 100)
    f.vx = -300
    s.fireflies = [f, fly(360, 260)]
    s.lanterns = [lantern(500, 300)]
    step(s, FRAME)
    expect(s.fireflies.length).toBe(1)
    expect(s.lost).toBe(1)
  })

  it('全部灯笼点亮进入下一关，末关通关', () => {
    const s = bare()
    s.lanterns = [lantern(200, 200), lantern(360, 250)]
    s.lanterns[0]!.lit = true
    parkLure(s, 360, 250)
    s.fireflies = [fly(360, 240), fly(370, 250), fly(350, 250)]
    expect(lightLantern(s)).toBe(3)
    expect(s.level).toBe(2)
    expect(readPhase(s)).toBe('playing')
    expect(s.lanterns.length).toBe(LEVELS[1]!.lanterns)
    expect(s.lanterns.every((l) => !l.lit)).toBe(true)
    expect(s.fireflies.length).toBe(LEVELS[1]!.lanterns * 3 + LEVELS[1]!.spares)
    // 末关：只剩一盏未亮，点亮即通关。
    const w = createState(mulberry32(9), 5, s.score)
    for (const l of w.lanterns) l.lit = true
    const last = w.lanterns[0]!
    last.lit = false
    parkLure(w, last.x, last.y + 10)
    w.frogs = []
    w.fireflies = [fly(last.x, last.y), fly(last.x + 5, last.y), fly(last.x, last.y + 5)]
    expect(lightLantern(w)).toBe(3)
    expect(readPhase(w)).toBe('win')
  })

  it('超时失败', () => {
    const s = bare()
    s.lanterns = [lantern(360, 250)]
    s.time = 0.001
    step(s, FRAME)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe('timeout')
  })

  it('萤火虫余量不足以点亮剩余灯笼即失败', () => {
    const s = bare()
    s.lanterns = [lantern(360, 250)]
    parkLure(s, 100, 100)
    s.fireflies = [fly(300, 300, 1), fly(320, 300, 1)]
    step(s, FRAME)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe('empty')
    const t = bare()
    t.lanterns = [lantern(360, 250)]
    t.fireflies = []
    step(t, FRAME)
    expect(t.over).toBe('empty')
  })

  it('每关参数：灯笼、青蛙递增，余量递减', () => {
    expect(levelConfig(1).lanterns).toBeLessThan(levelConfig(5).lanterns)
    expect(levelConfig(1).frogs).toBeLessThan(levelConfig(5).frogs)
    expect(levelConfig(1).habitMul).toBeLessThan(levelConfig(5).habitMul)
    expect(levelConfig(1).spares).toBeGreaterThan(levelConfig(5).spares)
  })

  it('人类模拟机器人（4 帧滞后、±6px 误差、眨眼停顿、≥3 帧按键抖动）在 3 个种子上通关且每关剩 ≥15 秒', () => {
    for (const seed of [7, 1234, 99999]) {
      const r = runBot(seed)
      expect(r.phase, 'seed ' + seed + ' times ' + r.levelTimes.join(',')).toBe('win')
      expect(r.levelTimes.length).toBe(5)
      for (const t of r.levelTimes) expect(t, 'seed ' + seed).toBeGreaterThanOrEqual(15)
    }
  })
})
